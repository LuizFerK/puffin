import { describe, expect, it } from "vitest"
import { formatMarkdownTable } from "../../src/helpers/clipboardHelpers"

const md = (...lines: string[]) => "```md\n" + lines.join("\n") + "\n```"

describe("formatMarkdownTable", () => {
  it("renders an aligned table with index and headers", () => {
    expect(
      formatMarkdownTable(
        ["id", "name"],
        [
          [1, "alice"],
          [22, null],
        ],
        true,
        true,
      ),
    ).toBe(md("| #   | id  | name  |", "| --- | --- | ----- |", "| 1   | 1   | alice |", "| 2   | 22  | NULL  |"))
  })

  it("omits the index column", () => {
    expect(formatMarkdownTable(["name"], [["bob"]], false, true)).toBe(md("| name |", "| ---- |", "| bob  |"))
  })

  it("keeps an empty header row when column names are removed", () => {
    expect(formatMarkdownTable(["name"], [["bob"]], false, false)).toBe(md("|     |", "| --- |", "| bob |"))
  })

  it("escapes pipes, backslashes and newlines inside cells", () => {
    expect(formatMarkdownTable(["a|b"], [["x|y\\z\nw"]], false, true)).toBe(
      md("| a\\|b         |", "| ------------ |", "| x\\|y\\\\z<br>w |"),
    )
  })

  it("serializes json cells", () => {
    expect(formatMarkdownTable(["data"], [[{ k: 1 }]], false, true)).toContain('| {"k": 1} |')
  })
})
