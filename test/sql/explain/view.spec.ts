import { describe, expect, it } from "vitest"
import { parseExplain, type ExplainQuery } from "../../../src/sql/explain/plan"
import {
  branchGlyph,
  defaultNode,
  formatDuration,
  formatShare,
  misestimateFlag,
  misestimateWarning,
  removedRows,
  slowestNode,
  splitTitle,
  statCells,
  summaryLine,
  worstMisestimate,
} from "../../../src/sql/explain/view"
import join from "./fixtures/join.json"
import plain from "./fixtures/plain.json"
import timingOff from "./fixtures/timing_off.json"

const parse = (fixture: unknown): ExplainQuery => parseExplain(fixture)![0]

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

describe("splitTitle", () => {
  it("splits the node name from what it reads", () => {
    expect(splitTitle("Seq Scan on public.orders o")).toEqual({ name: "Seq Scan", target: "on public.orders o" })
    expect(splitTitle("Index Scan using users_pkey on users u")).toEqual({
      name: "Index Scan",
      target: "using users_pkey on users u",
    })
    expect(splitTitle("Hash Left Join")).toEqual({ name: "Hash Left Join", target: "" })
  })
})

describe("join plan", () => {
  const query = parse(join)
  const byTitle = (title: string) => query.nodes.find((node) => node.title === title)!

  it("draws branches by sibling position", () => {
    expect(branchGlyph(query.root)).toBe("")
    const hashJoin = byTitle("Hash Join")
    expect(branchGlyph(hashJoin.children[0])).toBe("├")
    expect(branchGlyph(hashJoin.children[1])).toBe("└")
  })

  it("picks the slowest node by its own time", () => {
    expect(slowestNode(query)?.title).toBe("Seq Scan on public.orders o")
    expect(defaultNode(query)).toBe(slowestNode(query))
  })

  it("flags estimates off by at least twice", () => {
    expect(misestimateFlag(byTitle("Sort"))).toBe("1,333× over")
    expect(misestimateFlag(byTitle("Hash Join"))).toBeNull()
    expect(worstMisestimate(query)?.title).toBe("Sort")
    expect(misestimateWarning(byTitle("Sort"))).toBe(
      "The planner expected 13,334 rows and got 10: an estimate 1,333.4× too high.",
    )
  })

  it("summarizes details on one line, conditions first, without the output list", () => {
    const scan = byTitle("Seq Scan on public.orders o")
    expect(summaryLine(scan)).toBe("Filter: (o.total > '100'::numeric) · Rows Removed by Filter: 240800")
    expect(summaryLine(query.root)).toBe("rows=10 width=18")
    expect(removedRows(scan)).toEqual([{ label: "Removed by filter", rows: 240800 }])
  })

  it("leads with execution, rows, buffers and the slowest node", () => {
    expect(statCells(query).map((cell) => cell.label)).toEqual([
      "EXECUTION",
      "ROWS RETURNED",
      "SHARED BUFFERS",
      "SLOWEST NODE",
    ])
    expect(statCells(query)[3]).toMatchObject({ value: "Seq Scan" })
    expect(statCells(query)[3].note).toMatch(/^on public\.orders o, \d+% of time$/)
  })
})

describe("plans without time", () => {
  it("uses the worst estimate when timing was off", () => {
    const query = parse(timingOff)
    expect(slowestNode(query)).toBeNull()
    expect(statCells(query).map((cell) => cell.label)).toEqual([
      "EXECUTION",
      "ROWS RETURNED",
      "SHARED BUFFERS",
      expect.stringMatching(/ESTIMATE/),
    ])
  })

  it("shows the planner's figures without ANALYZE", () => {
    const query = parse(plain)
    expect(defaultNode(query)).toBe(query.root)
    expect(statCells(query).map((cell) => cell.label)).toEqual(["TOTAL COST", "EST. ROWS", "NODES"])
  })
})
