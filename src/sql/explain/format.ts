import type { Buffers } from "./plan"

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

/** A share of the run with a decimal only where it matters: `71%`, `0.3%`. */
export function formatShare(fraction: number): string {
  const percent = fraction * 100
  if (percent >= 10) return `${Math.round(percent)}%`
  return formatPercent(fraction)
}

/** Short durations for tight cells: `27.1 ms`, `0.42 ms`, `1,204 ms`; formatMs keeps the full precision. */
export function formatDuration(ms: number): string {
  if (ms > 0 && ms < 0.01) return "<0.01 ms"
  const digits = ms >= 100 ? 0 : ms >= 1 ? 1 : 2
  return `${ms.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ms`
}

/**
 * How many times off an estimate was. `full`: two decimals below 10, one above; `short`, for flags: one decimal
 * below 100, none above.
 */
export function formatFactor(factor: number, precision: "full" | "short" = "full"): string {
  const [limit, below, above] = precision === "full" ? [10, 2, 1] : [100, 1, 0]
  return factor.toLocaleString("en-US", { maximumFractionDigits: factor < limit ? below : above })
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
