import type { QueryResult } from "../../types"

/**
 * Reads the output of `EXPLAIN (FORMAT JSON)` into a tree annotated with what
 * the plan viewer shows for each node: its exclusive time, how far the row
 * estimate was off and the buffers it touched itself.
 */

/** A plan node as EXPLAIN emits it: keys are the labels of the text format. */
export type RawPlanNode = Record<string, unknown> & { "Node Type": string }

export interface Buffers {
  sharedHit: number
  sharedRead: number
  sharedDirtied: number
  sharedWritten: number
  localHit: number
  localRead: number
  localDirtied: number
  localWritten: number
  tempRead: number
  tempWritten: number
}

const BUFFER_KEYS: Record<keyof Buffers, string> = {
  sharedHit: "Shared Hit Blocks",
  sharedRead: "Shared Read Blocks",
  sharedDirtied: "Shared Dirtied Blocks",
  sharedWritten: "Shared Written Blocks",
  localHit: "Local Hit Blocks",
  localRead: "Local Read Blocks",
  localDirtied: "Local Dirtied Blocks",
  localWritten: "Local Written Blocks",
  tempRead: "Temp Read Blocks",
  tempWritten: "Temp Written Blocks",
}

const BUFFER_FIELDS = Object.keys(BUFFER_KEYS) as (keyof Buffers)[]

export interface Misestimate {
  /** How many times off the estimate was, always >= 1. */
  factor: number
  /** under: more rows came out than the planner expected; over: fewer. Null when exact. */
  direction: "under" | "over" | null
}

export interface PlanNode {
  /** Position in a depth-first walk, from 1: the `#` column. */
  id: number
  depth: number
  nodeType: string
  /** The node's line in the text format, e.g. `Parallel Seq Scan on public.orders o`. */
  title: string
  /** How the node feeds its parent: Outer, Inner, InitPlan, SubPlan, Member, Subquery. */
  relationship: string | null
  /** `CTE recent`, `InitPlan 1`, `SubPlan 2`... for nodes that are a subplan's root. */
  subplanName: string | null
  estimate: { startupCost: number; totalCost: number; rows: number; width: number }
  /** Null without ANALYZE. Times are null with `TIMING OFF`; every figure is a per-loop average. */
  actual: { startupTime: number | null; totalTime: number | null; rows: number; loops: number } | null
  neverExecuted: boolean
  /** Rows produced over every loop, as Actual Rows is a per-loop average. */
  totalRows: number | null
  /** Milliseconds spent in the node and everything below it. */
  inclusiveTime: number | null
  /** Milliseconds spent in the node itself. */
  exclusiveTime: number | null
  /** exclusiveTime as a fraction of the query's totalTime. */
  share: number | null
  misestimate: Misestimate | null
  /** Null without BUFFERS. Counts cover every loop and, like inclusiveTime, the node's subtree. */
  buffers: Buffers | null
  exclusiveBuffers: Buffers | null
  /** Every other property (conditions, sort keys, memory...), in EXPLAIN's order. */
  details: { label: string; value: string }[]
  children: PlanNode[]
  parent: PlanNode | null
  raw: RawPlanNode
}

export interface TriggerTime {
  name: string
  relation: string | null
  time: number | null
  calls: number | null
}

export interface ExplainQuery {
  root: PlanNode
  /** Every node depth-first, so nodes[i].id === i + 1. */
  nodes: PlanNode[]
  analyzed: boolean
  /** False with `TIMING OFF`, or without ANALYZE: no node has a time. */
  timed: boolean
  planningTime: number | null
  executionTime: number | null
  /** What each node's share is a fraction of: Execution Time, else the root's inclusive time. */
  totalTime: number | null
  planningBuffers: Buffers | null
  triggers: TriggerTime[]
  /** Planner settings that differ from the default, with `SETTINGS`. */
  settings: Record<string, string>
  jit: Record<string, unknown> | null
}

// Keys that end up in a node's fields or title rather than in its details
const STRUCTURAL_KEYS = new Set([
  "Node Type",
  "Plans",
  "Parent Relationship",
  "Subplan Name",
  "Parallel Aware",
  "Async Capable",
  "Startup Cost",
  "Total Cost",
  "Plan Rows",
  "Plan Width",
  "Actual Startup Time",
  "Actual Total Time",
  "Actual Rows",
  "Actual Loops",
  "Relation Name",
  "Schema",
  "Alias",
  "Index Name",
  "Function Name",
  "CTE Name",
  "Tuplestore Name",
  "Table Function Name",
  "Join Type",
  "Strategy",
  "Partial Mode",
  "Scan Direction",
  ...Object.values(BUFFER_KEYS),
])

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isPlanNode = (value: unknown): value is RawPlanNode =>
  isObject(value) && typeof value["Node Type"] === "string"

const num = (value: unknown): number | null => (typeof value === "number" ? value : null)

const str = (value: unknown): string | null => (typeof value === "string" ? value : null)

/**
 * The plans in an `EXPLAIN (FORMAT JSON)` result cell, or null when the value
 * isn't one. Accepts the JSON text too. Usually one plan; a statement that rules
 * rewrite into several gets one per resulting statement.
 */
export function parseExplain(value: unknown): ExplainQuery[] | null {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!Array.isArray(value) || value.length === 0) return null
  if (!value.every((entry) => isObject(entry) && isPlanNode(entry.Plan))) return null
  return value.map((entry) => parseQuery(entry as Record<string, unknown> & { Plan: RawPlanNode }))
}

/** The plans when a result is what `EXPLAIN (FORMAT JSON)` returns: one json cell named QUERY PLAN. */
export function planFromResult(result: QueryResult): ExplainQuery[] | null {
  const [column] = result.column_meta
  if (result.column_meta.length !== 1 || result.rows.length !== 1) return null
  if (column.name !== "QUERY PLAN" || (column.type_name !== "json" && column.type_name !== "jsonb")) return null
  return parseExplain(result.rows[0][0])
}

function parseQuery(entry: Record<string, unknown> & { Plan: RawPlanNode }): ExplainQuery {
  const nodes: PlanNode[] = []
  const root = buildNode(entry.Plan, null, 0, 1, nodes)

  const executionTime = num(entry["Execution Time"])
  const totalTime = executionTime ?? root.inclusiveTime
  computeExclusives(nodes)
  for (const node of nodes) {
    node.share = node.exclusiveTime !== null && totalTime ? node.exclusiveTime / totalTime : null
  }

  const settings: Record<string, string> = {}
  if (isObject(entry.Settings)) {
    for (const [name, setting] of Object.entries(entry.Settings)) settings[name] = String(setting)
  }

  return {
    root,
    nodes,
    analyzed: root.actual !== null,
    timed: nodes.some((node) => node.inclusiveTime !== null),
    planningTime: num(entry["Planning Time"]),
    executionTime,
    totalTime,
    planningBuffers: isObject(entry.Planning) ? readBuffers(entry.Planning) : null,
    triggers: Array.isArray(entry.Triggers) ? entry.Triggers.filter(isObject).map(readTrigger) : [],
    settings,
    jit: isObject(entry.JIT) ? entry.JIT : null,
  }
}

/**
 * processes: how many processes ran the node. Below a Gather every worker and
 * the leader run the subtree at once, and their instrumentation is summed: the
 * loops add up and Actual Total Time is the average over all of them.
 */
function buildNode(
  raw: RawPlanNode,
  parent: PlanNode | null,
  depth: number,
  processes: number,
  nodes: PlanNode[],
): PlanNode {
  const loops = num(raw["Actual Loops"])
  const actual =
    loops === null
      ? null
      : {
          startupTime: num(raw["Actual Startup Time"]),
          totalTime: num(raw["Actual Total Time"]),
          rows: num(raw["Actual Rows"]) ?? 0,
          loops,
        }
  const neverExecuted = loops === 0
  const estimate = {
    startupCost: num(raw["Startup Cost"]) ?? 0,
    totalCost: num(raw["Total Cost"]) ?? 0,
    rows: num(raw["Plan Rows"]) ?? 0,
    width: num(raw["Plan Width"]) ?? 0,
  }

  const node: PlanNode = {
    id: nodes.length + 1,
    depth,
    nodeType: raw["Node Type"],
    title: nodeTitle(raw),
    relationship: str(raw["Parent Relationship"]),
    subplanName: str(raw["Subplan Name"]),
    estimate,
    actual,
    neverExecuted,
    totalRows: actual && actual.rows * actual.loops,
    inclusiveTime:
      actual?.totalTime == null ? null : (actual.totalTime * actual.loops) / processes,
    exclusiveTime: null,
    share: null,
    misestimate: actual && !neverExecuted ? misestimate(estimate.rows, actual.rows) : null,
    buffers: readBuffers(raw),
    exclusiveBuffers: null,
    details: readDetails(raw),
    children: [],
    parent,
    raw,
  }
  nodes.push(node)

  const isGather = node.nodeType === "Gather" || node.nodeType === "Gather Merge"
  // The leader takes part too unless parallel_leader_participation is off, which the plan doesn't say
  const childProcesses = isGather ? (num(raw["Workers Launched"]) ?? 0) + 1 : processes
  const children = Array.isArray(raw.Plans) ? raw.Plans.filter(isPlanNode) : []
  node.children = children.map((child) => buildNode(child, node, depth + 1, childProcesses, nodes))
  return node
}

function misestimate(planned: number, actual: number): Misestimate {
  // Actual Rows is a per-loop average, so it can be a fraction or 0 where the planner never says below 1
  const p = Math.max(planned, 1)
  const a = Math.max(actual, 1)
  if (p === a) return { factor: 1, direction: null }
  return a > p ? { factor: a / p, direction: "under" } : { factor: p / a, direction: "over" }
}

const isCte = (node: PlanNode) => node.relationship === "InitPlan" && node.subplanName?.startsWith("CTE ") === true

/**
 * A node's own share is what's left after taking out its children, with one
 * exception: a CTE hangs off the node that declares it, but runs whenever a CTE
 * Scan pulls rows from it, so its time and buffers are already inside those
 * scans. They're taken out of the scans instead of the node it hangs off.
 */
function computeExclusives(nodes: PlanNode[]) {
  const cteTime = new Map<number, number>()
  const cteBuffers = new Map<number, Buffers>()
  allocateCtes(nodes, cteTime, cteBuffers)

  for (const node of nodes) {
    const children = node.children.filter((child) => !isCte(child))

    if (node.inclusiveTime !== null) {
      const below = children.reduce((sum, child) => sum + (child.inclusiveTime ?? 0), 0)
      node.exclusiveTime = Math.max(0, node.inclusiveTime - below - (cteTime.get(node.id) ?? 0))
    }

    if (node.buffers) {
      const own = { ...node.buffers }
      const fromCte = cteBuffers.get(node.id)
      for (const field of BUFFER_FIELDS) {
        const below = children.reduce((sum, child) => sum + (child.buffers?.[field] ?? 0), 0)
        own[field] = Math.max(0, own[field] - below - (fromCte?.[field] ?? 0))
      }
      node.exclusiveBuffers = own
    }
  }
}

/**
 * Splits each CTE's time and buffers among the scans that read it. The plan
 * doesn't record which scan ran it, so the busiest scans absorb it first, each
 * up to its own total: the scan that fills the CTE is normally the slowest one.
 */
function allocateCtes(nodes: PlanNode[], time: Map<number, number>, buffers: Map<number, Buffers>) {
  for (const cte of nodes.filter(isCte)) {
    const name = cte.subplanName!.slice("CTE ".length)
    const scans = nodes.filter((node) => node.nodeType === "CTE Scan" && node.raw["CTE Name"] === name)

    let remaining = cte.inclusiveTime ?? 0
    for (const scan of [...scans].sort((a, b) => (b.inclusiveTime ?? 0) - (a.inclusiveTime ?? 0))) {
      const taken = Math.min(remaining, scan.inclusiveTime ?? 0)
      time.set(scan.id, (time.get(scan.id) ?? 0) + taken)
      remaining -= taken
    }

    if (!cte.buffers) continue
    for (const field of BUFFER_FIELDS) {
      let left = cte.buffers[field]
      for (const scan of [...scans].sort((a, b) => (b.buffers?.[field] ?? 0) - (a.buffers?.[field] ?? 0))) {
        const taken = Math.min(left, scan.buffers?.[field] ?? 0)
        const share = buffers.get(scan.id) ?? emptyBuffers()
        share[field] += taken
        buffers.set(scan.id, share)
        left -= taken
      }
    }
  }
}

const emptyBuffers = (): Buffers =>
  Object.fromEntries(BUFFER_FIELDS.map((field) => [field, 0])) as unknown as Buffers

function readBuffers(raw: Record<string, unknown>): Buffers | null {
  if (!BUFFER_FIELDS.some((field) => BUFFER_KEYS[field] in raw)) return null
  const buffers = emptyBuffers()
  for (const field of BUFFER_FIELDS) buffers[field] = num(raw[BUFFER_KEYS[field]]) ?? 0
  return buffers
}

function readTrigger(raw: Record<string, unknown>): TriggerTime {
  return {
    name: str(raw["Trigger Name"]) ?? str(raw["Constraint Name"]) ?? "",
    relation: str(raw.Relation),
    time: num(raw.Time),
    calls: num(raw.Calls),
  }
}

function formatDetail(value: unknown): string | null {
  if (typeof value === "string") return value
  if (typeof value === "number") return String(value)
  // false is the default for every flag EXPLAIN prints (Inner Unique, Disabled...): noise
  if (value === true) return "true"
  // An empty list says nothing, e.g. the Workers of a parallel node no worker reported on
  if (Array.isArray(value) && value.length && value.every((item) => typeof item === "string")) return value.join(", ")
  return null
}

function readDetails(raw: RawPlanNode) {
  const details: { label: string; value: string }[] = []
  for (const [label, value] of Object.entries(raw)) {
    if (STRUCTURAL_KEYS.has(label)) continue
    // A ModifyTable's operation is its title: `Update on users`
    if (label === "Operation" && raw["Node Type"] === "ModifyTable") continue
    const text = formatDetail(value)
    if (text !== null) details.push({ label, value: text })
  }
  return details
}

const AGGREGATE_NAMES: Record<string, string> = {
  Plain: "Aggregate",
  Sorted: "GroupAggregate",
  Hashed: "HashAggregate",
  Mixed: "MixedAggregate",
}

/** The name EXPLAIN's text format gives the node, without what it scans. */
function nodeName(raw: RawPlanNode): string {
  const type = raw["Node Type"]
  let name = type

  if (type === "Aggregate") {
    name = AGGREGATE_NAMES[str(raw.Strategy) ?? "Plain"] ?? type
    const mode = str(raw["Partial Mode"])
    if (mode === "Partial" || mode === "Finalize") name = `${mode} ${name}`
  } else if (type === "SetOp") {
    if (raw.Strategy === "Hashed") name = "HashSetOp"
  } else if (type === "ModifyTable") {
    name = str(raw.Operation) ?? type
  }

  const joinType = str(raw["Join Type"])
  if (joinType && joinType !== "Inner") name = `${name.replace(/ Join$/, "")} ${joinType} Join`

  if (raw["Async Capable"] === true) name = `Async ${name}`
  if (raw["Parallel Aware"] === true) name = `Parallel ${name}`
  return name
}

const quoteIdent = (name: string) => (/^[a-z_][a-z0-9_$]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`)

/** The node's line in EXPLAIN's text format, without costs or timing. */
export function nodeTitle(raw: RawPlanNode): string {
  let title = nodeName(raw)

  const index = str(raw["Index Name"])
  if (index) {
    if (raw["Node Type"] === "Bitmap Index Scan") return `${title} on ${quoteIdent(index)}`
    if (raw["Scan Direction"] === "Backward") title += " Backward"
    title += ` using ${quoteIdent(index)}`
  }

  const object =
    str(raw["Relation Name"]) ??
    str(raw["Function Name"]) ??
    str(raw["CTE Name"]) ??
    str(raw["Tuplestore Name"]) ??
    str(raw["Table Function Name"])
  const alias = str(raw.Alias)
  if (object === null && alias === null) return title

  const schema = str(raw.Schema)
  const target = [
    object && (schema ? `${quoteIdent(schema)}.${quoteIdent(object)}` : quoteIdent(object)),
    alias !== null && alias !== object ? quoteIdent(alias) : null,
  ].filter(Boolean)
  return `${title} on ${target.join(" ")}`
}
