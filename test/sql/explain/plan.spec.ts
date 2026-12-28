import { describe, expect, it } from "vitest"
import {
  nodeTitle,
  parseExplain,
  planFromResult,
  type ExplainQuery,
  type RawPlanNode,
} from "../../../src/sql/explain/plan"
import type { QueryResult } from "../../../src/types"
// Captured from PostgreSQL 18.7 with the queries in fixtures/README.md
import cte from "./fixtures/cte.json"
import cteJoin from "./fixtures/cte_join.json"
import initplan from "./fixtures/initplan.json"
import join from "./fixtures/join.json"
import modify from "./fixtures/modify.json"
import never from "./fixtures/never.json"
import parallel from "./fixtures/parallel.json"
import plain from "./fixtures/plain.json"
import settings from "./fixtures/settings.json"
import subplan from "./fixtures/subplan.json"
import timingOff from "./fixtures/timing_off.json"

function parse(fixture: unknown): ExplainQuery {
  const queries = parseExplain(fixture)
  expect(queries).toHaveLength(1)
  return queries![0]
}

const titles = (query: ExplainQuery) => query.nodes.map((node) => `${"  ".repeat(node.depth)}${node.title}`)

const node = (query: ExplainQuery, id: number) => query.nodes[id - 1]

const exclusiveSum = (query: ExplainQuery) => query.nodes.reduce((sum, n) => sum + (n.exclusiveTime ?? 0), 0)

describe("parseExplain", () => {
  it("rejects values that aren't an EXPLAIN (FORMAT JSON) result", () => {
    expect(parseExplain(null)).toBeNull()
    expect(parseExplain([])).toBeNull()
    expect(parseExplain([{}])).toBeNull()
    expect(parseExplain([{ Plan: {} }])).toBeNull()
    expect(parseExplain({ Plan: { "Node Type": "Result" } })).toBeNull()
    expect(parseExplain("Seq Scan on users  (cost=0.00..1.01 rows=1 width=4)")).toBeNull()
  })

  it("accepts the plan as JSON text", () => {
    expect(parseExplain(JSON.stringify(join))![0].root.title).toBe("Limit")
  })

  it("numbers nodes depth-first from 1, subplans before the children they sit beside", () => {
    const query = parse(cteJoin)
    expect(query.nodes.map((n) => n.id)).toEqual([1, 2, 3, 4, 5, 6])
    expect(node(query, 2).subplanName).toBe("CTE recent")
    expect(node(query, 4).parent).toBe(node(query, 3))
    expect(query.root.children.map((n) => n.id)).toEqual([2, 3])
  })

  it("reads the query-level figures", () => {
    const query = parse(join)
    expect(query.analyzed).toBe(true)
    expect(query.timed).toBe(true)
    expect(query.planningTime).toBe(0.421)
    expect(query.executionTime).toBe(42.108)
    expect(query.totalTime).toBe(42.108)
    expect(query.planningBuffers).toMatchObject({ sharedHit: 237, sharedRead: 7 })
    expect(query.triggers).toEqual([])
    expect(query.jit).toBeNull()
  })
})

describe("titles", () => {
  // Checked against the text format of the same queries
  it("matches the text format for scans, joins and aggregates", () => {
    expect(titles(parse(join))).toEqual([
      "Limit",
      "  Sort",
      "    HashAggregate",
      "      Hash Join",
      "        Seq Scan on public.orders o",
      "        Hash",
      "          Seq Scan on public.users u",
    ])
  })

  it("names outer joins, index scans and bitmap scans", () => {
    expect(titles(parse(plain))).toEqual([
      "Nested Loop Left Join",
      "  Index Scan using users_pkey on users u",
      "  Bitmap Heap Scan on orders o",
      "    Bitmap Index Scan on orders_user_id_idx",
    ])
    expect(titles(parse(never))).toEqual([
      "Nested Loop Semi Join",
      "  Index Scan using users_pkey on users u",
      "  Index Only Scan using orders_user_id_idx on orders o",
    ])
  })

  it("names parallel and partial nodes", () => {
    expect(titles(parse(parallel))).toEqual([
      "Finalize Aggregate",
      "  Gather",
      "    Partial Aggregate",
      "      Parallel Seq Scan on orders",
    ])
  })

  it("names CTE scans by the CTE, then the alias", () => {
    expect(node(parse(cteJoin), 4).title).toBe("CTE Scan on recent a")
    expect(node(parse(cte), 6).title).toBe("CTE Scan on recent recent_1")
  })

  it("names a ModifyTable by its operation", () => {
    expect(parse(modify).root.title).toBe("Update on users")
    expect(parse(modify).root.details.map((d) => d.label)).not.toContain("Operation")
  })

  it("quotes identifiers that need it and marks backward scans", () => {
    const raw: RawPlanNode = {
      "Node Type": "Index Scan",
      "Scan Direction": "Backward",
      "Index Name": "Users_pkey",
      "Relation Name": "Users",
      Alias: "u",
    }
    expect(nodeTitle(raw)).toBe('Index Scan Backward using "Users_pkey" on "Users" u')
    expect(nodeTitle({ "Node Type": "Values Scan", Alias: "*VALUES*" })).toBe('Values Scan on "*VALUES*"')
    expect(nodeTitle({ "Node Type": "Hash Join", "Join Type": "Right Anti" })).toBe("Hash Right Anti Join")
    expect(nodeTitle({ "Node Type": "Aggregate", Strategy: "Mixed", "Partial Mode": "Simple" })).toBe(
      "MixedAggregate",
    )
    expect(nodeTitle({ "Node Type": "SetOp", Strategy: "Hashed" })).toBe("HashSetOp")
  })
})

describe("details", () => {
  it("keeps conditions and counters in EXPLAIN's order, joining lists", () => {
    expect(node(parse(join), 5).details).toEqual([
      { label: "Output", value: "o.id, o.user_id, o.total, o.created_at" },
      { label: "Filter", value: "(o.total > '100'::numeric)" },
      { label: "Rows Removed by Filter", value: "240800" },
    ])
  })

  it("leaves out empty lists", () => {
    const scan = node(parse(parallel), 4)
    expect(scan.raw.Workers).toEqual([])
    expect(scan.details.map((d) => d.label)).toEqual(["Filter", "Rows Removed by Filter"])
  })

  it("leaves out flags that are false and what the title already says", () => {
    const labels = node(parse(join), 4).details.map((d) => d.label)
    expect(labels).toContain("Inner Unique")
    expect(labels).not.toContain("Disabled")
    expect(labels).not.toContain("Join Type")
    expect(labels).not.toContain("Shared Hit Blocks")
  })
})

describe("times", () => {
  it("takes each node's children out of its own time", () => {
    const query = parse(join)
    expect(node(query, 4).inclusiveTime).toBeCloseTo(33.683)
    // 33.683 - 20.277 (Seq Scan on orders) - 1.705 (Hash)
    expect(node(query, 4).exclusiveTime).toBeCloseTo(11.701)
    expect(exclusiveSum(query)).toBeCloseTo(query.root.inclusiveTime!)
  })

  it("multiplies per-loop times by the loops, and counts a SubPlan against the node that runs it", () => {
    const query = parse(subplan)
    // 0.02 ms per row, for each of the 49 users
    expect(node(query, 2).inclusiveTime).toBeCloseTo(0.98)
    expect(query.root.exclusiveTime).toBeCloseTo(1.018 - 0.98)
    expect(node(query, 3).totalRows).toBe(980)
  })

  it("counts an InitPlan against the node it hangs off", () => {
    const query = parse(initplan)
    // 0.059 - 0.043 (InitPlan 1) - 0.005 (Bitmap Index Scan)
    expect(query.root.exclusiveTime).toBeCloseTo(0.011)
  })

  it("averages nodes below a Gather over the processes that ran them at once", () => {
    const query = parse(parallel)
    const scan = node(query, 4)
    expect(scan.actual).toMatchObject({ totalTime: 11.346, loops: 2 })
    expect(scan.inclusiveTime).toBeCloseTo(11.346)
    expect(scan.totalRows).toBe(279200)
    // 16.247 - 14.837 (Partial Aggregate)
    expect(node(query, 2).exclusiveTime).toBeCloseTo(1.41)
    expect(exclusiveSum(query)).toBeCloseTo(query.root.inclusiveTime!)
  })

  it("takes a CTE out of the scans that read it, not the node it hangs off", () => {
    const query = parse(cteJoin)
    // Subtracting the CTE (11.935) as well as the Hash Join (14.272) would go below zero
    expect(query.root.exclusiveTime).toBeCloseTo(14.519 - 14.272)
    expect(node(query, 2).exclusiveTime).toBeCloseTo(11.935)
    // The Hash builds first, so its scan is the one that runs the CTE
    expect(node(query, 6).exclusiveTime).toBeCloseTo(12.647 - 11.935)
    expect(node(query, 4).exclusiveTime).toBeCloseTo(0.287)
    expect(exclusiveSum(query)).toBeCloseTo(query.root.inclusiveTime!)
  })

  it("handles a CTE read from two InitPlans", () => {
    const query = parse(cte)
    expect(query.root.exclusiveTime).toBeCloseTo(18.052 - 15.662 - 2.386)
    expect(node(query, 4).exclusiveTime).toBeCloseTo(14.764 - 12.366)
    expect(node(query, 6).exclusiveTime).toBeCloseTo(0.942)
    expect(exclusiveSum(query)).toBeCloseTo(query.root.inclusiveTime!)
  })

  it("measures shares against the execution time", () => {
    const query = parse(join)
    expect(node(query, 5).share).toBeCloseTo(20.277 / 42.108)
  })

  it("never lets a node's own time go below zero", () => {
    const [query] = parseExplain([
      {
        Plan: {
          "Node Type": "Gather",
          "Actual Total Time": 1,
          "Actual Rows": 1,
          "Actual Loops": 1,
          "Workers Launched": 0,
          Plans: [
            {
              "Node Type": "Seq Scan",
              "Parent Relationship": "Outer",
              "Actual Total Time": 1.5,
              "Actual Rows": 1,
              "Actual Loops": 1,
            },
          ],
        },
      },
    ])!
    expect(query.root.exclusiveTime).toBe(0)
  })

  it("marks nodes that never ran", () => {
    const inner = node(parse(never), 3)
    expect(inner.neverExecuted).toBe(true)
    expect(inner.inclusiveTime).toBe(0)
    expect(inner.misestimate).toBeNull()
  })

  it("has rows but no times with TIMING OFF", () => {
    const query = parse(timingOff)
    expect(query.analyzed).toBe(true)
    expect(query.timed).toBe(false)
    expect(query.totalTime).toBe(0.748)
    expect(node(query, 2).actual).toMatchObject({ startupTime: null, totalTime: null, rows: 13334 })
    expect(node(query, 2).exclusiveTime).toBeNull()
    expect(node(query, 2).share).toBeNull()
  })

  it("has only estimates without ANALYZE", () => {
    const query = parse(plain)
    expect(query.analyzed).toBe(false)
    expect(query.timed).toBe(false)
    expect(query.totalTime).toBeNull()
    expect(query.root.actual).toBeNull()
    expect(query.root.misestimate).toBeNull()
    expect(query.root.estimate).toEqual({ startupCost: 4.87, totalCost: 728.19, rows: 180, width: 37 })
  })
})

describe("misestimates", () => {
  it("says how many times, and which way, the row estimate was off", () => {
    const query = parse(join)
    // Planned 13334 rows, the Limit stopped it at 10
    expect(node(query, 2).misestimate).toEqual({ factor: 1333.4, direction: "over" })
    expect(node(query, 7).misestimate).toEqual({ factor: 1, direction: null })
    // Planned 1, got 20
    expect(parse(initplan).root.misestimate).toEqual({ factor: 20, direction: "under" })
  })

  it("compares per-loop rows, treating zero as one", () => {
    expect(parse(modify).root.misestimate).toEqual({ factor: 1, direction: null })
    expect(node(parse(subplan), 3).misestimate).toEqual({ factor: 1, direction: null })
  })
})

describe("buffers", () => {
  it("takes each node's children out of its own buffers", () => {
    const query = parse(join)
    expect(query.root.buffers!.sharedHit).toBe(2929)
    expect(query.root.exclusiveBuffers!.sharedHit).toBe(0)
    expect(node(query, 2).exclusiveBuffers!.sharedHit).toBe(3)
    expect(node(query, 5).exclusiveBuffers!.sharedHit).toBe(2817)
  })

  it("takes a CTE's buffers out of the scans that read it", () => {
    const query = parse(cteJoin)
    expect(node(query, 2).exclusiveBuffers!.sharedHit).toBe(2817)
    expect(node(query, 4).exclusiveBuffers!.sharedHit).toBe(0)
    expect(node(query, 6).exclusiveBuffers!.sharedHit).toBe(0)
    expect(query.root.exclusiveBuffers!.sharedHit).toBe(0)
  })

  // From PostgreSQL 18, ANALYZE turns BUFFERS on by itself
  it("is null without BUFFERS", () => {
    expect(parse(plain).root.buffers).toBeNull()
    expect(parse(plain).root.exclusiveBuffers).toBeNull()
    expect(parse(plain).planningBuffers).toBeNull()
  })

  it("reads planning buffers and settings without ANALYZE", () => {
    const query = parse(settings)
    expect(query.root.buffers).toMatchObject({ sharedHit: 0 })
    expect(query.planningBuffers).toMatchObject({ sharedHit: 67 })
    expect(query.settings).toEqual({})
  })
})

describe("planFromResult", () => {
  function result(name: string, type_name: string, rows: unknown[][]): QueryResult {
    return {
      columns: [name],
      column_meta: [{ name, type_name, source: null, read_only_reason: null }],
      tables: [],
      rows: rows as QueryResult["rows"],
      row_count: rows.length,
      elapsed_ms: 1,
    }
  }

  it("finds the plan in an EXPLAIN (FORMAT JSON) result", () => {
    expect(planFromResult(result("QUERY PLAN", "json", [[join]]))![0].root.title).toBe("Limit")
  })

  it("ignores text plans and other results", () => {
    expect(planFromResult(result("QUERY PLAN", "text", [["Limit  (cost=...)"], ["  ->  Sort"]]))).toBeNull()
    expect(planFromResult(result("plan", "json", [[join]]))).toBeNull()
    expect(planFromResult(result("QUERY PLAN", "json", [[{ a: 1 }]]))).toBeNull()
  })
})
