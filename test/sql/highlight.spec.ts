import { describe, expect, it } from "vitest"
import { highlightSql } from "../../src/sql/highlight"

const categories = (sql: string) =>
  highlightSql(sql)
    .filter((segment) => segment.category !== "ws")
    .map(({ category, text }) => `${category}:${text}`)

describe("highlightSql", () => {
  it("joins back into the source, whitespace included", () => {
    const sql = "SELECT  a,\n\tb -- note\nFROM t /* x */ ;  "
    expect(
      highlightSql(sql)
        .map((segment) => segment.text)
        .join(""),
    ).toBe(sql)
  })

  it("maps tokens to the syntax color categories", () => {
    expect(categories("SELECT count(*), \"Name\" FROM users WHERE id = 42 AND note = 'x' -- done")).toEqual([
      "keyword:SELECT",
      "function:count",
      "punct:(",
      "punct:*",
      "punct:)",
      "punct:,",
      'string:"Name"',
      "keyword:FROM",
      "ident:users",
      "keyword:WHERE",
      "ident:id",
      "punct:=",
      "number:42",
      "keyword:AND",
      "ident:note",
      "punct:=",
      "string:'x'",
      "comment:-- done",
    ])
  })

  it("colors types, and value functions written without parentheses", () => {
    expect(categories("CAST(x AS timestamptz) DEFAULT current_timestamp")).toEqual([
      "keyword:CAST",
      "punct:(",
      "ident:x",
      "keyword:AS",
      "type:timestamptz",
      "punct:)",
      "keyword:DEFAULT",
      "function:current_timestamp",
    ])
  })

  it("keeps keywords ahead of functions of the same name", () => {
    expect(categories("LEFT JOIN t")).toEqual(["keyword:LEFT", "keyword:JOIN", "ident:t"])
  })

  it("leaves a function name used as a column as an identifier", () => {
    expect(categories("SELECT age FROM people")).toEqual([
      "keyword:SELECT",
      "ident:age",
      "keyword:FROM",
      "ident:people",
    ])
  })

  it("keeps the non-reserved keywords the highlighter always colored", () => {
    const words =
      "INSERT UPDATE DELETE DROP ALTER INDEX VIEW REVOKE BEGIN COMMIT ROLLBACK BY EXISTS RECURSIVE KEY CASCADE"
    expect(categories(words).every((entry) => entry.startsWith("keyword:"))).toBe(true)
  })

  it("reads dollar quotes, escape strings and parameters as single tokens", () => {
    expect(categories("$$a b$$ E'it\\'s' $1")).toEqual(["string:$$a b$$", "string:E'it\\'s'", "number:$1"])
  })
})
