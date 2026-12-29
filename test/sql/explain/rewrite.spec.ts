import { describe, expect, it } from "vitest"
import {
  analyzedStatement,
  explainStatement,
  rewriteExplain,
  type ExplainDefaults,
} from "../../../src/sql/explain/rewrite"

const NONE: ExplainDefaults = { buffers: false, verbose: false, settings: false }
const ALL: ExplainDefaults = { buffers: true, verbose: true, settings: true }

describe("rewriteExplain", () => {
  it("leaves statements that aren't an EXPLAIN alone", () => {
    expect(rewriteExplain("SELECT 1", ALL)).toBeNull()
    expect(rewriteExplain("-- EXPLAIN\nSELECT 'EXPLAIN'", ALL)).toBeNull()
  })

  it("adds FORMAT JSON to a bare EXPLAIN", () => {
    expect(rewriteExplain("EXPLAIN SELECT 1", NONE)).toBe("EXPLAIN (FORMAT JSON) SELECT 1")
    expect(rewriteExplain("explain\nselect 1", NONE)).toBe("explain (FORMAT JSON)\nselect 1")
  })

  it("turns the older syntax into an option list", () => {
    expect(rewriteExplain("EXPLAIN ANALYZE SELECT 1", NONE)).toBe("EXPLAIN (ANALYZE, FORMAT JSON) SELECT 1")
    expect(rewriteExplain("explain analyse verbose select 1", NONE)).toBe(
      "explain (ANALYZE, VERBOSE, FORMAT JSON) select 1",
    )
  })

  it("adds to an option list, keeping what the user wrote", () => {
    expect(rewriteExplain("EXPLAIN (analyze true, costs off) SELECT 1", NONE)).toBe(
      "EXPLAIN (analyze true, costs off, FORMAT JSON) SELECT 1",
    )
  })

  it("respects a FORMAT the user picked, defaults included", () => {
    expect(rewriteExplain("EXPLAIN (FORMAT TEXT) SELECT 1", ALL)).toBeNull()
    expect(rewriteExplain("EXPLAIN (ANALYZE, format yaml) SELECT 1", ALL)).toBeNull()
  })

  it("adds the default options the statement doesn't set either way", () => {
    expect(rewriteExplain("EXPLAIN SELECT 1", ALL)).toBe("EXPLAIN (VERBOSE, SETTINGS, FORMAT JSON) SELECT 1")
    expect(rewriteExplain("EXPLAIN (VERBOSE false) SELECT 1", ALL)).toBe(
      "EXPLAIN (VERBOSE false, SETTINGS, FORMAT JSON) SELECT 1",
    )
  })

  it("adds BUFFERS only to an EXPLAIN that analyzes", () => {
    const buffers = { ...NONE, buffers: true }
    expect(rewriteExplain("EXPLAIN SELECT 1", buffers)).toBe("EXPLAIN (FORMAT JSON) SELECT 1")
    expect(rewriteExplain("EXPLAIN (ANALYZE off) SELECT 1", buffers)).toBe(
      "EXPLAIN (ANALYZE off, FORMAT JSON) SELECT 1",
    )
    expect(rewriteExplain("EXPLAIN ANALYZE SELECT 1", buffers)).toBe("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT 1")
    expect(rewriteExplain("EXPLAIN (ANALYZE, BUFFERS off) SELECT 1", buffers)).toBe(
      "EXPLAIN (ANALYZE, BUFFERS off, FORMAT JSON) SELECT 1",
    )
  })

  it("never adds ANALYZE", () => {
    expect(rewriteExplain("EXPLAIN DELETE FROM users", ALL)).not.toContain("ANALYZE")
  })

  it("ignores comments and parentheses inside the statement", () => {
    expect(rewriteExplain("/* plan */ EXPLAIN -- why\n(ANALYZE) SELECT (1)", NONE)).toBe(
      "/* plan */ EXPLAIN -- why\n(ANALYZE, FORMAT JSON) SELECT (1)",
    )
  })

  it("leaves an unclosed option list for the server to reject", () => {
    expect(rewriteExplain("EXPLAIN (ANALYZE SELECT 1", NONE)).toBeNull()
  })
})

describe("explainStatement", () => {
  it("wraps a statement in an EXPLAIN with the defaults", () => {
    expect(explainStatement("SELECT 1", NONE, false)).toEqual({ sql: "EXPLAIN (FORMAT JSON) SELECT 1", analyze: false })
    expect(explainStatement("SELECT 1", ALL, false)).toEqual({
      sql: "EXPLAIN (VERBOSE, SETTINGS, FORMAT JSON) SELECT 1",
      analyze: false,
    })
  })

  it("adds ANALYZE, and BUFFERS with it, when asked to", () => {
    expect(explainStatement("UPDATE users SET name = 'x'", { ...NONE, buffers: true }, true)).toEqual({
      sql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) UPDATE users SET name = 'x'",
      analyze: true,
    })
  })

  it("adds to a statement that already is an EXPLAIN", () => {
    expect(explainStatement("EXPLAIN (COSTS off) SELECT 1", NONE, true)).toEqual({
      sql: "EXPLAIN (COSTS off, ANALYZE, FORMAT JSON) SELECT 1",
      analyze: true,
    })
    expect(explainStatement("EXPLAIN (FORMAT TEXT) SELECT 1", NONE, false)).toEqual({
      sql: "EXPLAIN (FORMAT TEXT) SELECT 1",
      analyze: false,
    })
  })

  it("reports an ANALYZE the user wrote, so the caller rolls it back too", () => {
    expect(explainStatement("EXPLAIN ANALYZE DELETE FROM users", NONE, false)?.analyze).toBe(true)
    expect(explainStatement("EXPLAIN (ANALYZE false) SELECT 1", NONE, true)?.analyze).toBe(false)
  })

  it("takes every statement kind EXPLAIN accepts", () => {
    for (const sql of [
      "WITH x AS (SELECT 1) SELECT * FROM x",
      "VALUES (1)",
      "TABLE users",
      "INSERT INTO users VALUES (1)",
      "DELETE FROM users",
      "MERGE INTO users USING x ON true WHEN MATCHED THEN DO NOTHING",
      "EXECUTE stmt(1)",
      "CREATE TABLE copy AS SELECT 1",
      "-- leading comment\nSELECT 1",
    ]) {
      expect(explainStatement(sql, NONE, false), sql).not.toBeNull()
    }
  })

  it("refuses statements EXPLAIN doesn't take", () => {
    expect(explainStatement("BEGIN", NONE, false)).toBeNull()
    expect(explainStatement("VACUUM users", NONE, true)).toBeNull()
    expect(explainStatement("SET work_mem = '64MB'", NONE, false)).toBeNull()
  })
})

describe("analyzedStatement", () => {
  it("is the statement an EXPLAIN ANALYZE runs, in either syntax", () => {
    expect(analyzedStatement("EXPLAIN ANALYZE DELETE FROM users")).toBe(" DELETE FROM users")
    expect(analyzedStatement("EXPLAIN ANALYZE VERBOSE DELETE FROM users")).toBe(" DELETE FROM users")
    expect(analyzedStatement("EXPLAIN (BUFFERS, ANALYZE on) UPDATE users SET id = 1")).toBe(" UPDATE users SET id = 1")
  })

  it("is null for an EXPLAIN that only plans, or a statement that isn't one", () => {
    expect(analyzedStatement("EXPLAIN DELETE FROM users")).toBeNull()
    expect(analyzedStatement("EXPLAIN VERBOSE DELETE FROM users")).toBeNull()
    expect(analyzedStatement("EXPLAIN (ANALYZE false) DELETE FROM users")).toBeNull()
    expect(analyzedStatement("DELETE FROM users")).toBeNull()
  })
})
