import { connectionLabel } from "./connectionHelpers"
import type { Connection, HistoryQuery } from "../types"

const DAY_MS = 86_400_000

const startOfDay = (timestamp: number) => new Date(timestamp).setHours(0, 0, 0, 0)

/** Calendar days from one timestamp to a later one, whatever their times of day. */
export const daysBetween = (from: number, to: number) => Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS)

export function dayLabel(timestamp: number, now = Date.now()) {
  const days = daysBetween(timestamp, now)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  return new Date(timestamp).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
}

/** Consecutive entries of the same calendar day, in the order given. */
export function groupByDay(queries: HistoryQuery[], now = Date.now()) {
  return queries.reduce<{ label: string; queries: HistoryQuery[] }[]>((groups, query) => {
    const label = dayLabel(query.timestamp, now)
    const last = groups[groups.length - 1]
    if (last?.label === label) last.queries.push(query)
    else groups.push({ label, queries: [query] })
    return groups
  }, [])
}

/** The statement's leading keyword, skipping comments: SELECT, UPDATE, WITH... */
export function leadingKeyword(sql: string) {
  const code = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, " ").trim()
  return code.match(/^[a-z]+/i)?.[0].toUpperCase() ?? "SQL"
}

/** Hours and minutes on a 24-hour clock, as History lists entries. */
export const clockTime = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })

/** The SQL on a single line without its leading comments, for rows that truncate it. */
export const oneLine = (sql: string) =>
  sql
    .replace(/^(\s*(--[^\n]*|\/\*[\s\S]*?\*\/))+/, "")
    .trim()
    .replace(/\s+/g, " ")

/** A saved query's `YYYY-MM-DD` date as "Dec 21", or "Dec 21, 2026" with the year. */
export function savedDate(date: string, withYear = false) {
  const [year, month, day] = date.split("-").map(Number)
  if (!year || !month || !day) return date
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
  })
}

/**
 * The connection an entry recorded by label (or by bare name, in older entries), matched the way the
 * console matches it when opening the entry: only when exactly one connection fits.
 */
export function connectionByLabel(connections: Connection[], label: string): Connection | undefined {
  for (const key of [connectionLabel, (conn: Connection) => conn.name]) {
    const matches = connections.filter((conn) => key(conn) === label)
    if (matches.length) return matches.length === 1 ? matches[0] : undefined
  }
  return undefined
}

/** A connection's bare name, unless another connection shares it and only the full label tells them apart. */
export const shortName = (connections: Connection[], conn: Connection) =>
  connections.filter((other) => other.name === conn.name).length > 1 ? connectionLabel(conn) : conn.name

/** The connection labels the entries use, in the saved connections' order, then unknown ones by first use. */
export function usedConnectionLabels(entries: { connectionName: string }[], connections: Connection[]) {
  const used = [...new Set(entries.map((entry) => entry.connectionName))]
  const rank = (label: string) => {
    const conn = connectionByLabel(connections, label)
    return conn ? connections.indexOf(conn) : connections.length
  }
  return used
    .map((label, order) => ({ label, order, rank: rank(label) }))
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(({ label }) => label)
}
