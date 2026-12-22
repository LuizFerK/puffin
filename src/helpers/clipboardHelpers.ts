import type { CellValue } from "../types"
import { formatCellValue } from "./cellHelpers"

// Pipes would split the cell and raw newlines would end the row, so both are escaped for GFM tables
function escapeMarkdownCell(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>")
}

export function formatMarkdownTable(
  columns: string[],
  rows: CellValue[][],
  includeIndex: boolean,
  includeHeaders: boolean,
): string {
  const header = (includeIndex ? ["#", ...columns] : columns).map(escapeMarkdownCell)
  const body = rows.map((row, i) => {
    const cells = row.map((value) => escapeMarkdownCell(formatCellValue(value)))
    return includeIndex ? [String(i + 1), ...cells] : cells
  })

  // GFM requires a header row, so an empty one stands in when column names are removed
  const headerCells = includeHeaders ? header : header.map(() => "")
  const widths = headerCells.map((cell, i) =>
    Math.max(3, cell.length, ...body.map((row) => (row[i] ?? "").length)),
  )

  const formatRow = (cells: string[]) =>
    `| ${widths.map((w, i) => (cells[i] ?? "").padEnd(w)).join(" | ")} |`
  const separator = `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`

  const lines = [formatRow(headerCells), separator, ...body.map(formatRow)]
  return "```md\n" + lines.join("\n") + "\n```"
}
