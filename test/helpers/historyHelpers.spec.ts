import { describe, expect, it } from "vitest"
import {
  connectionByLabel,
  dayLabel,
  groupByDay,
  leadingKeyword,
  oneLine,
  savedDate,
  shortName,
  usedConnectionLabels,
} from "../../src/helpers/historyHelpers"
import type { Connection, HistoryQuery } from "../../src/types"

const now = new Date(2026, 11, 28, 14, 6).getTime()
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime()
const entry = (id: number, timestamp: number): HistoryQuery => ({
  id,
  timestamp,
  code: "SELECT 1",
  connectionName: "Local",
})

describe("dayLabel", () => {
  it("names today and yesterday by calendar day, not by elapsed hours", () => {
    expect(dayLabel(at(28, 0), now)).toBe("Today")
    expect(dayLabel(at(27, 23), now)).toBe("Yesterday")
    expect(dayLabel(at(26, 23), now)).toBe("Sat, Dec 26")
  })
})

describe("groupByDay", () => {
  it("keeps the order and starts a group whenever the day changes", () => {
    const groups = groupByDay(
      [entry(1, at(28, 13)), entry(2, at(28, 9)), entry(3, at(27, 18)), entry(4, at(20, 8))],
      now,
    )
    expect(groups.map((g) => [g.label, g.queries.map((q) => q.id)])).toEqual([
      ["Today", [1, 2]],
      ["Yesterday", [3]],
      ["Sun, Dec 20", [4]],
    ])
  })
})

describe("leadingKeyword", () => {
  it("skips comments and whitespace before the first word", () => {
    expect(leadingKeyword("  -- note\n/* block */ update orders set x = 1")).toBe("UPDATE")
    expect(leadingKeyword("with t as (select 1) select * from t")).toBe("WITH")
  })

  it("falls back to SQL when there is no keyword", () => {
    expect(leadingKeyword("-- only a comment")).toBe("SQL")
    expect(leadingKeyword("(select 1)")).toBe("SQL")
  })
})

const conn = (id: string, name: string, group?: string): Connection => ({
  id,
  name,
  group,
  host: "localhost",
  port: 5432,
  database: "postgres",
  username: "postgres",
  ssl: false,
})
const prod = conn("1", "Production", "Capybara")
const otherProd = conn("2", "Production", "Hamster")
const local = conn("3", "Local")

describe("connectionByLabel", () => {
  it("matches the full label first, then a unique bare name", () => {
    expect(connectionByLabel([prod, local], "Capybara Production")).toBe(prod)
    expect(connectionByLabel([prod, local], "Production")).toBe(prod)
    expect(connectionByLabel([prod, otherProd], "Production")).toBeUndefined()
    expect(connectionByLabel([prod], "Gone")).toBeUndefined()
  })
})

describe("shortName", () => {
  it("falls back to the label only when names collide", () => {
    expect(shortName([prod, local], prod)).toBe("Production")
    expect(shortName([prod, otherProd], otherProd)).toBe("Hamster Production")
  })
})

describe("usedConnectionLabels", () => {
  it("orders labels like the saved connections and puts unknown ones last", () => {
    const entries = ["Gone", "Local", "Capybara Production", "Local"].map((connectionName) => ({ connectionName }))
    expect(usedConnectionLabels(entries, [prod, local])).toEqual(["Capybara Production", "Local", "Gone"])
  })
})

describe("savedDate", () => {
  it("formats the stored day without shifting time zones", () => {
    expect(savedDate("2026-12-21")).toBe("Dec 21")
    expect(savedDate("2026-12-21", true)).toBe("Dec 21, 2026")
    expect(savedDate("someday")).toBe("someday")
  })
})

describe("oneLine", () => {
  it("collapses whitespace and drops leading comments", () => {
    expect(oneLine("  SELECT 1\n  FROM t  ")).toBe("SELECT 1 FROM t")
    expect(oneLine("-- note\n/* more */ SELECT 1 -- tail")).toBe("SELECT 1 -- tail")
  })
})
