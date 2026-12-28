import { describe, expect, it } from "vitest"
import {
  formatBlocks,
  formatBuffers,
  formatMisestimate,
  formatMs,
  formatPercent,
  formatRows,
  misestimateSeverity,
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

describe("formatMisestimate", () => {
  it("points up when more rows came than planned, down when fewer", () => {
    expect(formatMisestimate({ factor: 20, direction: "under" })).toBe("↑ 20")
    expect(formatMisestimate({ factor: 1333.4, direction: "over" })).toBe("↓ 1,333.4")
    expect(formatMisestimate({ factor: 1.0053, direction: "over" })).toBe("↓ 1.01")
    expect(formatMisestimate({ factor: 1, direction: null })).toBe("1")
  })
})

describe("formatBlocks", () => {
  it("shortens large counts", () => {
    expect(formatBlocks(950)).toBe("950")
    expect(formatBlocks(2817)).toBe("2.8k")
    expect(formatBlocks(1_250_000)).toBe("1.3M")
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

  it("grades a misestimate at 10, 100 and 1000 times", () => {
    expect(misestimateSeverity(null)).toBe("none")
    expect(misestimateSeverity({ factor: 5, direction: "over" })).toBe("none")
    expect(misestimateSeverity({ factor: 20, direction: "under" })).toBe("low")
    expect(misestimateSeverity({ factor: 500, direction: "over" })).toBe("medium")
    expect(misestimateSeverity({ factor: 1333.4, direction: "over" })).toBe("high")
  })
})
