import type { ExplainQuery, PlanNode } from "./plan"
import { formatFactor, formatPercent, formatRows } from "./format"

/**
 * Derived values for the plan viewer: compact labels and the picks it
 * highlights (slowest node, worst estimate), all read from a parsed plan.
 */

/** Short durations for tight cells: `27.1 ms`, `0.42 ms`, `1,204 ms`; formatMs keeps the full precision. */
export function formatDuration(ms: number): string {
  if (ms > 0 && ms < 0.01) return "<0.01 ms"
  const digits = ms >= 100 ? 0 : ms >= 1 ? 1 : 2
  return `${ms.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ms`
}

/** A share of the run with a decimal only where it matters: `71%`, `0.3%`. */
export function formatShare(fraction: number): string {
  const percent = fraction * 100
  if (percent >= 10) return `${Math.round(percent)}%`
  return formatPercent(fraction)
}

/** `Seq Scan on public.orders o` → name `Seq Scan`, target `on public.orders o`. */
export function splitTitle(title: string): { name: string; target: string } {
  const match = / (on|using) /.exec(title)
  if (!match) return { name: title, target: "" }
  return { name: title.slice(0, match.index), target: title.slice(match.index + 1) }
}

/** The tree line in front of a node: none for the root, `└` for a last child, `├` otherwise. */
export function branchGlyph(node: PlanNode): string {
  if (!node.parent) return ""
  const siblings = node.parent.children
  return siblings[siblings.length - 1] === node ? "└" : "├"
}

const byMax = <T>(items: T[], score: (item: T) => number | null): T | null =>
  items.reduce<T | null>((best, item) => {
    const value = score(item)
    if (value === null) return best
    return best === null || value > (score(best) ?? -Infinity) ? item : best
  }, null)

/** The node with the most exclusive time, null without timing. */
export function slowestNode(query: ExplainQuery): PlanNode | null {
  return byMax(query.nodes, (node) => node.exclusiveTime)
}

/** The node whose row estimate was furthest off, null when none was off at all. */
export function worstMisestimate(query: ExplainQuery): PlanNode | null {
  return byMax(
    query.nodes.filter((node) => node.misestimate?.direction),
    (node) => node.misestimate!.factor,
  )
}

/** The node a plan opens with selected: the slowest, else the worst estimate, else the root. */
export function defaultNode(query: ExplainQuery): PlanNode {
  return slowestNode(query) ?? worstMisestimate(query) ?? query.root
}

// Below this an estimate is close enough not to be worth a flag
const FLAG_FACTOR = 2

/** `6.5× under`: rows the planner got wrong by at least twice, null otherwise. */
export function misestimateFlag(node: PlanNode): string | null {
  const misestimate = node.misestimate
  if (!misestimate?.direction || misestimate.factor < FLAG_FACTOR) return null
  return `${formatTimes(misestimate.factor)}× ${misestimate.direction}`
}

const formatTimes = (factor: number) => factor.toLocaleString("en-US", { maximumFractionDigits: factor < 100 ? 1 : 0 })

/** The warning under a node with a flagged estimate, in words. */
export function misestimateWarning(node: PlanNode): string | null {
  if (!node.actual || !misestimateFlag(node)) return null
  const { factor, direction } = node.misestimate!
  const perLoop = node.actual.loops > 1 ? " per loop" : ""
  const way = direction === "under" ? "low" : "high"
  return `The planner expected ${formatRows(node.estimate.rows)} rows${perLoop} and got ${formatRows(node.actual.rows)}: an estimate ${formatFactor(factor)}× too ${way}.`
}

// Shown on their own in the side panel, and first in a row's one-line summary
const CONDITION_KEYS = [
  "Filter",
  "Index Cond",
  "Recheck Cond",
  "Hash Cond",
  "Merge Cond",
  "Join Filter",
  "One-Time Filter",
  "TID Cond",
  "Order By",
  "Sort Key",
  "Group Key",
]

// Verbose noise in a one-line summary; the side panel still lists them
const SUMMARY_SKIP = new Set(["Output"])

export function conditions(node: PlanNode) {
  return CONDITION_KEYS.flatMap((key) => node.details.filter((detail) => detail.label === key))
}

export function otherDetails(node: PlanNode) {
  return node.details.filter((detail) => !CONDITION_KEYS.includes(detail.label))
}

/** A node's details on one line, conditions first; the planner's estimate when it has none. */
export function summaryLine(node: PlanNode): string {
  const details = [...conditions(node), ...otherDetails(node)].filter((detail) => !SUMMARY_SKIP.has(detail.label))
  if (!details.length) return `rows=${node.estimate.rows} width=${node.estimate.width}`
  return details.map((detail) => `${detail.label}: ${detail.value}`).join(" · ")
}

const REMOVED_KEYS: [string, string][] = [
  ["Rows Removed by Filter", "Removed by filter"],
  ["Rows Removed by Join Filter", "Removed by join filter"],
  ["Rows Removed by Index Recheck", "Removed by recheck"],
]

/** Rows a node read and threw away, by what discarded them. */
export function removedRows(node: PlanNode): { label: string; rows: number }[] {
  return REMOVED_KEYS.flatMap(([key, label]) => {
    const rows = node.raw[key]
    return typeof rows === "number" ? [{ label, rows }] : []
  })
}

export interface StatCell {
  label: string
  value: string
  note: string
}

/** The figures across the top of a plan; which ones depends on what the EXPLAIN options measured. */
export function statCells(query: ExplainQuery): StatCell[] {
  return query.analyzed ? analyzedCells(query) : estimateCells(query)
}

function analyzedCells(query: ExplainQuery): StatCell[] {
  const { root } = query
  const time = query.executionTime ?? root.inclusiveTime
  const cells: (StatCell | null)[] = [
    {
      label: query.executionTime === null ? "ROOT NODE TIME" : "EXECUTION",
      value: time === null ? "not timed" : formatDuration(time),
      note: query.planningTime === null ? "" : `planning ${formatDuration(query.planningTime)}`,
    },
    {
      label: "ROWS RETURNED",
      value: formatRows(root.totalRows ?? 0),
      note: `est. ${formatRows(root.estimate.rows)}`,
    },
    root.buffers
      ? {
          label: "SHARED BUFFERS",
          value: `${formatRows(root.buffers.sharedHit)} hit`,
          note: `${formatRows(root.buffers.sharedRead)} read from disk`,
        }
      : { label: "TOTAL COST", value: root.estimate.totalCost.toFixed(2), note: "planner estimate" },
    query.timed ? slowestCell(query) : estimateCell(query),
  ]
  return cells.filter((cell): cell is StatCell => cell !== null)
}

function slowestCell(query: ExplainQuery): StatCell | null {
  const node = slowestNode(query)
  if (!node) return null
  const { name, target } = splitTitle(node.title)
  const share = node.share === null ? "" : `${formatShare(node.share)} of time`
  return { label: "SLOWEST NODE", value: name, note: [target, share].filter(Boolean).join(", ") }
}

function estimateCell(query: ExplainQuery): StatCell {
  const node = worstMisestimate(query)
  if (!node) return { label: "ROW ESTIMATES", value: "exact", note: "every node" }
  const { name, target } = splitTitle(node.title)
  const { factor, direction } = node.misestimate!
  return {
    label: "WORST ESTIMATE",
    value: name,
    note: [target, `${formatTimes(factor)}× ${direction}`].filter(Boolean).join(", "),
  }
}

function estimateCells(query: ExplainQuery): StatCell[] {
  const { root } = query
  const depth = Math.max(...query.nodes.map((node) => node.depth)) + 1
  const cells: (StatCell | null)[] = [
    {
      label: "TOTAL COST",
      value: root.estimate.totalCost.toFixed(2),
      note: `startup ${root.estimate.startupCost.toFixed(2)}`,
    },
    { label: "EST. ROWS", value: formatRows(root.estimate.rows), note: `${root.estimate.width} bytes wide` },
    query.planningTime === null
      ? null
      : { label: "PLANNING", value: formatDuration(query.planningTime), note: "not executed" },
    { label: "NODES", value: String(query.nodes.length), note: `${depth} ${depth === 1 ? "level" : "levels"} deep` },
  ]
  return cells.filter((cell): cell is StatCell => cell !== null)
}
