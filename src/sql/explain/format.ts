import type { Buffers, Misestimate } from "./plan"

/** Milliseconds as EXPLAIN prints them, to the microsecond, with thousands grouped. */
export function formatMs(ms: number): string {
  return `${ms.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} ms`
}

/** Row counts: whole numbers grouped; per-loop averages (PostgreSQL 18) keep two decimals. */
export function formatRows(rows: number): string {
  return rows.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

export function formatPercent(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`
}

/** How many times off an estimate was: two decimals below 10, one above. */
export function formatFactor(factor: number): string {
  return factor.toLocaleString("en-US", { maximumFractionDigits: factor < 10 ? 2 : 1 })
}

/** `↓ 1,333.4`: an arrow for which way the estimate was off, and how many times. */
export function formatMisestimate({ factor, direction }: Misestimate): string {
  const times = formatFactor(factor)
  if (direction === "under") return `↑ ${times}`
  if (direction === "over") return `↓ ${times}`
  return times
}

/** Compact block counts for a narrow column: 950, 2.8k, 1.2M. */
export function formatBlocks(blocks: number): string {
  if (blocks < 1000) return String(blocks)
  if (blocks < 1_000_000) return `${(blocks / 1000).toFixed(1)}k`
  return `${(blocks / 1_000_000).toFixed(1)}M`
}

/** Buffers the way the text format prints them: `shared hit=2817 read=7, temp written=12`. */
export function formatBuffers(buffers: Buffers): string {
  const group = (name: string, counts: [string, number][]) => {
    const nonZero = counts.filter(([, count]) => count > 0)
    return nonZero.length ? `${name} ${nonZero.map(([label, count]) => `${label}=${count}`).join(" ")}` : null
  }
  const parts = [
    group("shared", [
      ["hit", buffers.sharedHit],
      ["read", buffers.sharedRead],
      ["dirtied", buffers.sharedDirtied],
      ["written", buffers.sharedWritten],
    ]),
    group("local", [
      ["hit", buffers.localHit],
      ["read", buffers.localRead],
      ["dirtied", buffers.localDirtied],
      ["written", buffers.localWritten],
    ]),
    group("temp", [
      ["read", buffers.tempRead],
      ["written", buffers.tempWritten],
    ]),
  ].filter(Boolean)
  return parts.length ? parts.join(", ") : "none"
}

export type Severity = "none" | "low" | "medium" | "high"

/** How hot a node's own time is, by its share of the run: over 10%, 50% and 90%. */
export function timeSeverity(share: number | null): Severity {
  if (share === null || share <= 0.1) return "none"
  if (share <= 0.5) return "low"
  if (share <= 0.9) return "medium"
  return "high"
}

/** How bad a row misestimate is: off by over 10, 100 and 1000 times. */
export function misestimateSeverity(misestimate: Misestimate | null): Severity {
  if (!misestimate || misestimate.factor <= 10) return "none"
  if (misestimate.factor <= 100) return "low"
  if (misestimate.factor <= 1000) return "medium"
  return "high"
}
