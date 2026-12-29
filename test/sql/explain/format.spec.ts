import { describe, expect, it } from "vitest"
import {
  formatBuffers,
  formatDuration,
  formatFactor,
  formatMs,
  formatPercent,
  formatRows,
  formatShare,
  timeSeverity,
} from "../../../src/sql/explain/format"
import type { Buffers } from "../../../src/sql/explain/plan"

const NO_BUFFERS: Buffers = {
  sharedHit: 0,
  sharedRead: 0,
  sharedDirtied: 0,
  sharedWritten: 0,
  localHit: 0,
  localRead: 0,
  localDirtied: 0,
  localWritten: 0,
  tempRead: 0,
  tempWritten: 0,
}

describe("formatMs", () => {
  it("keeps microseconds and groups thousands", () => {
    expect(formatMs(0.011)).toBe("0.011 ms")
    expect(formatMs(0)).toBe("0.000 ms")
    expect(formatMs(12345.6789)).toBe("12,345.679 ms")
  })
})

describe("formatRows", () => {
  it("groups whole counts and keeps per-loop fractions", () => {
    expect(formatRows(279200)).toBe("279,200")
    expect(formatRows(0.5)).toBe("0.5")
    expect(formatRows(1.333)).toBe("1.33")
  })
})

describe("formatPercent", () => {
  it("has one decimal", () => {
    expect(formatPercent(0.48155)).toBe("48.2%")
  })
})

describe("formatDuration", () => {
  it("keeps fewer decimals as durations grow", () => {
    expect(formatDuration(0)).toBe("0.00 ms")
    expect(formatDuration(0.004)).toBe("<0.01 ms")
    expect(formatDuration(0.421)).toBe("0.42 ms")
    expect(formatDuration(27.104)).toBe("27.1 ms")
    expect(formatDuration(1204.6)).toBe("1,205 ms")
  })
})

describe("formatShare", () => {
  it("drops the decimal from 10% up", () => {
    expect(formatShare(0.003)).toBe("0.3%")
    expect(formatShare(0.711)).toBe("71%")
  })
})

describe("formatFactor", () => {
  it("keeps two decimals below 10 and one above", () => {
    expect(formatFactor(6.4567)).toBe("6.46")
    expect(formatFactor(12.34)).toBe("12.3")
    expect(formatFactor(1234.56)).toBe("1,234.6")
  })

  it("keeps one decimal below 100 and none above when short", () => {
    expect(formatFactor(6.4567, "short")).toBe("6.5")
    expect(formatFactor(99.94, "short")).toBe("99.9")
    expect(formatFactor(1234.56, "short")).toBe("1,235")
  })
})

describe("formatBuffers", () => {
  it("prints the non-zero counts like the text format", () => {
    expect(formatBuffers({ ...NO_BUFFERS, sharedHit: 2817, sharedRead: 7, tempWritten: 12 })).toBe(
      "shared hit=2817 read=7, temp written=12",
    )
    expect(formatBuffers(NO_BUFFERS)).toBe("none")
  })
})

describe("severity", () => {
  it("grades a node's share of the time at 10%, 50% and 90%", () => {
    expect(timeSeverity(null)).toBe("none")
    expect(timeSeverity(0.1)).toBe("none")
    expect(timeSeverity(0.2)).toBe("low")
    expect(timeSeverity(0.6)).toBe("medium")
    expect(timeSeverity(0.95)).toBe("high")
  })
})
