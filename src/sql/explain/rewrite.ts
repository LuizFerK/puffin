import { isWord, tokenize, type Token } from "../completion/tokenizer"

/**
 * Builds the EXPLAIN that Puffin sends: FORMAT JSON so the result shows as a
 * plan, plus the options the user turned on in the settings. What the user wrote
 * always wins over those defaults, and ANALYZE is only ever added on request,
 * since it runs the statement.
 */

/** Options added to every EXPLAIN that doesn't set them itself. */
export interface ExplainDefaults {
  /** Only alongside ANALYZE: before PostgreSQL 13 BUFFERS without ANALYZE is an error. */
  buffers: boolean
  verbose: boolean
  /** PostgreSQL 12 and later. */
  settings: boolean
}

interface ExplainOption {
  /** Upper-cased, with ANALYSE spelled ANALYZE. */
  name: string
  /** The value as written, or null for a bare option, which means true. */
  value: string | null
}

interface ParsedExplain {
  options: ExplainOption[]
  /** Offset to insert new options at, or the range to replace with a parenthesized list. */
  insertAt: number | null
  replace: { start: number; end: number; prefix: string } | null
  /** Where the explained statement starts. */
  bodyStart: number
}

const FALSE_VALUES = new Set(["FALSE", "OFF", "0", "NO"])

const normalizeName = (name: string) => (name === "ANALYSE" ? "ANALYZE" : name)

/**
 * The options of an EXPLAIN, in either syntax: `EXPLAIN (ANALYZE, FORMAT TEXT) …`
 * or the older `EXPLAIN ANALYZE VERBOSE …`. Null when `sql` isn't an EXPLAIN, or
 * its option list isn't closed.
 */
function parseExplain(sql: string): ParsedExplain | null {
  const tokens = tokenize(sql).filter((token) => token.type !== "comment")
  const [explain, next] = tokens
  if (!isWord(explain, "EXPLAIN")) return null

  if (next?.type === "open") {
    const options: ExplainOption[] = []
    let current: Token[] = []
    let depth = 0
    for (const token of tokens.slice(2)) {
      if (token.type === "open") depth++
      if (token.type === "close" && depth-- === 0) {
        if (current.length) options.push(readOption(sql, current))
        // Into an empty list the options go as they are, into a non-empty one after a comma
        return { options, insertAt: token.start, replace: null, bodyStart: token.end }
      }
      if (token.type === "comma" && depth === 0) {
        if (current.length) options.push(readOption(sql, current))
        current = []
      } else {
        current.push(token)
      }
    }
    return null
  }

  // The older syntax allows ANALYZE, then VERBOSE, before the statement
  const legacy: Token[] = []
  for (const token of tokens.slice(1)) {
    if (!isWord(token, "ANALYZE", "ANALYSE", "VERBOSE")) break
    legacy.push(token)
  }
  const options = legacy.map((token) => ({ name: normalizeName(token.upper), value: null }))
  const start = legacy.length ? legacy[0].start : explain.end
  const end = legacy.length ? legacy[legacy.length - 1].end : explain.end
  return { options, insertAt: null, replace: { start, end, prefix: legacy.length ? "" : " " }, bodyStart: end }
}

function readOption(sql: string, tokens: Token[]): ExplainOption {
  const [name, ...value] = tokens
  return {
    name: normalizeName(name.upper || name.value.toUpperCase()),
    value: value.length ? sql.slice(value[0].start, value[value.length - 1].end) : null,
  }
}

const findOption = (parsed: ParsedExplain, name: string) => parsed.options.find((option) => option.name === name)

const isOn = (option: ExplainOption | undefined) =>
  option !== undefined && (option.value === null || !FALSE_VALUES.has(option.value.replace(/'/g, "").toUpperCase()))

/** The options to add: the ones asked for that the statement doesn't set either way, FORMAT JSON last. */
function missingOptions(parsed: ParsedExplain | null, defaults: ExplainDefaults, analyze: boolean): string[] {
  const has = (name: string) => parsed !== null && findOption(parsed, name) !== undefined
  const analyzing = analyze || (parsed !== null && isOn(findOption(parsed, "ANALYZE")))
  const wanted: [string, boolean][] = [
    ["ANALYZE", analyze],
    ["BUFFERS", defaults.buffers && analyzing],
    ["VERBOSE", defaults.verbose],
    ["SETTINGS", defaults.settings],
  ]
  const added = wanted.filter(([name, on]) => on && !has(name)).map(([name]) => name)
  return has("FORMAT") ? added : [...added, "FORMAT JSON"]
}

function addOptions(sql: string, parsed: ParsedExplain, added: string[]): string {
  if (!added.length) return sql
  if (parsed.insertAt !== null) {
    const separator = parsed.options.length ? ", " : ""
    return `${sql.slice(0, parsed.insertAt)}${separator}${added.join(", ")}${sql.slice(parsed.insertAt)}`
  }
  const { start, end, prefix } = parsed.replace!
  const list = [...parsed.options.map((option) => option.name), ...added].join(", ")
  return `${sql.slice(0, start)}${prefix}(${list})${sql.slice(end)}`
}

/**
 * A typed EXPLAIN with FORMAT JSON and the default options added, or null to
 * send `sql` unchanged: it isn't an EXPLAIN, or it picks its own FORMAT.
 */
export function rewriteExplain(sql: string, defaults: ExplainDefaults): string | null {
  const parsed = parseExplain(sql)
  if (!parsed || findOption(parsed, "FORMAT")) return null
  return addOptions(sql, parsed, missingOptions(parsed, defaults, false))
}

/**
 * The statement an EXPLAIN ANALYZE runs, or null when `sql` isn't one: a plain
 * EXPLAIN only plans its statement, so it changes nothing.
 */
export function analyzedStatement(sql: string): string | null {
  const parsed = parseExplain(sql)
  return parsed && isOn(findOption(parsed, "ANALYZE")) ? sql.slice(parsed.bodyStart) : null
}

export interface ExplainRun {
  sql: string
  /** Whether the statement will run: the caller rolls it back. */
  analyze: boolean
}

// What EXPLAIN accepts: SELECT, INSERT, UPDATE, DELETE, MERGE, VALUES, EXECUTE,
// DECLARE, CREATE TABLE AS and CREATE MATERIALIZED VIEW, besides WITH and TABLE
const EXPLAINABLE = [
  "SELECT",
  "WITH",
  "VALUES",
  "TABLE",
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
  "EXECUTE",
  "DECLARE",
  "CREATE",
]

/**
 * The EXPLAIN for the Explain and Analyze actions: wraps `sql`, or adds to it
 * when it already is an EXPLAIN. Null when EXPLAIN doesn't take the statement.
 */
export function explainStatement(sql: string, defaults: ExplainDefaults, analyze: boolean): ExplainRun | null {
  const parsed = parseExplain(sql)
  if (parsed) {
    const rewritten = addOptions(sql, parsed, missingOptions(parsed, defaults, analyze))
    return { sql: rewritten, analyze: isOn(findOption(parseExplain(rewritten)!, "ANALYZE")) }
  }
  const first = tokenize(sql).find((token) => token.type !== "comment")
  if (!isWord(first, ...EXPLAINABLE)) return null
  return { sql: `EXPLAIN (${missingOptions(null, defaults, analyze).join(", ")}) ${sql}`, analyze }
}
