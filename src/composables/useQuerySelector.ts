import * as monaco from "monaco-editor"
import { splitStatements } from "../sql/completion/statement"

export interface QuerySegment {
  start: number
  end: number
  text: string
}

// The statement under the cursor, counted from 1, out of every statement in the editor
export interface ActiveStatement {
  index: number
  total: number
}

/**
 * Attaches query-selection behavior to a Monaco editor instance.
 * Splits the editor text into individual queries (delimited by `;` or blank lines
 * outside strings and comments, the same split autocomplete uses),
 * highlights the active segment with decorations, and provides `getQueryAtCursor()`
 * to retrieve the query text under the cursor and `getSegmentsToRun()` for the statements a selection covers.
 * `onActiveStatement` hears which statement the cursor is on, from the same debounced pass as the highlight.
 *
 * Call `dispose()` when tearing down the editor.
 */
export function useQuerySelector(
  editor: monaco.editor.IStandaloneCodeEditor,
  onActiveStatement?: (statement: ActiveStatement | null) => void,
) {
  const decorationCollection = editor.createDecorationsCollection()
  let highlightTimer: ReturnType<typeof setTimeout> | null = null

  // ── Listeners ───────────────────────────────────────────────────────

  const cursorDisposable = editor.onDidChangeCursorPosition(() => {
    debouncedHighlight()
  })

  const contentDisposable = editor.onDidChangeModelContent(() => {
    debouncedHighlight()
  })

  const modelDisposable = editor.onDidChangeModel(debouncedHighlight)

  // Initial highlight
  highlightActiveQuery()

  // ── Segment parsing ─────────────────────────────────────────────────

  /** Statements around the cursor, trimmed to their first and last token. */
  function getSegments(cursorOffset: number): QuerySegment[] {
    const model = editor.getModel()
    if (!model) return []

    const fullText = model.getValue()
    return splitStatements(fullText, cursorOffset)
      .filter((s) => s.tokens.length > 0)
      .map(({ tokens }) => {
        const start = tokens[0].start
        const end = tokens[tokens.length - 1].end
        return { start, end, text: fullText.slice(start, end) }
      })
  }

  function getSegmentAtCursor(): QuerySegment | null {
    const model = editor.getModel()
    if (!model) return null

    const position = editor.getPosition()
    if (!position) return null

    const cursorOffset = model.getOffsetAt(position)
    return pickSegment(model, getSegments(cursorOffset), cursorOffset)
  }

  /** The segment under the cursor, else the nearest one; without any, the whole text. */
  function pickSegment(model: monaco.editor.ITextModel, segments: QuerySegment[], cursorOffset: number) {
    if (segments.length === 0) {
      const fullText = model.getValue()
      return fullText ? { start: 0, end: fullText.length, text: fullText } : null
    }

    // Exact match
    for (const seg of segments) {
      if (cursorOffset >= seg.start && cursorOffset <= seg.end) {
        return seg
      }
    }

    // Nearest fallback
    let nearest = segments[0]
    let minDist = Infinity
    for (const seg of segments) {
      const dist = Math.min(Math.abs(cursorOffset - seg.start), Math.abs(cursorOffset - seg.end))
      if (dist < minDist) {
        minDist = dist
        nearest = seg
      }
    }
    return nearest
  }

  function getQueryAtCursor(): string | null {
    return getSegmentAtCursor()?.text ?? null
  }

  /**
   * The statements a run covers, top to bottom: every statement the selection touches, or the one under the
   * cursor when nothing is selected. `lines`, counted from 1, stands in for the selection, as vim's ex range
   * does after leaving visual mode.
   */
  function getSegmentsToRun(lines?: { start: number; end: number }): QuerySegment[] {
    const model = editor.getModel()
    const lastLine = model && lines ? Math.min(lines.end, model.getLineCount()) : 0
    const selection =
      model && lines
        ? new monaco.Range(Math.min(lines.start, lastLine), 1, lastLine, model.getLineMaxColumn(lastLine))
        : editor.getSelection()
    if (!model || !selection || selection.isEmpty()) {
      const segment = getSegmentAtCursor()
      return segment ? [segment] : []
    }
    const from = model.getOffsetAt(selection.getStartPosition())
    const to = model.getOffsetAt(selection.getEndPosition())
    // No cursor offset: a blank line inside the selection still separates statements
    return getSegments(-1).filter((seg) => seg.end > from && seg.start < to)
  }

  /**
   * The statements with these texts, in order: the ones a run would cover now when they still match,
   * otherwise each the first statement with its text after the one found before it. Null where none matches.
   */
  function findSegments(texts: string[]): (QuerySegment | null)[] {
    const toRun = getSegmentsToRun()
    if (toRun.length === texts.length && toRun.every((seg, i) => seg.text === texts[i])) return toRun
    const model = editor.getModel()
    const position = editor.getPosition()
    if (!model || !position) return texts.map(() => null)
    const segments = getSegments(model.getOffsetAt(position))
    let from = 0
    return texts.map((text) => {
      const index = segments.findIndex((seg, i) => i >= from && seg.text === text)
      if (index < 0) return null
      from = index + 1
      return segments[index]
    })
  }

  // ── Active query highlight ──────────────────────────────────────────

  function debouncedHighlight() {
    if (highlightTimer) clearTimeout(highlightTimer)
    highlightTimer = setTimeout(highlightActiveQuery, 150)
  }

  // Splits the text once for both the highlight and the statement count
  function highlightActiveQuery() {
    const model = editor.getModel()
    const position = editor.getPosition()
    if (!model) return onActiveStatement?.(null)
    if (!position) {
      decorationCollection.clear()
      return onActiveStatement?.(null)
    }

    const cursorOffset = model.getOffsetAt(position)
    const segments = getSegments(cursorOffset)
    const segment = pickSegment(model, segments, cursorOffset)
    const index = segment ? segments.indexOf(segment) : -1
    onActiveStatement?.(index >= 0 ? { index: index + 1, total: segments.length } : null)
    if (!segment) {
      decorationCollection.clear()
      return
    }

    const startPos = model.getPositionAt(segment.start)
    const endPos = model.getPositionAt(segment.end)

    decorationCollection.set([
      {
        range: new monaco.Range(startPos.lineNumber, 1, endPos.lineNumber, model.getLineMaxColumn(endPos.lineNumber)),
        options: {
          isWholeLine: true,
          className: "active-query-highlight",
          linesDecorationsClassName: "active-query-gutter",
        },
      },
    ])
  }

  // ── Cleanup ─────────────────────────────────────────────────────────

  function dispose() {
    if (highlightTimer) clearTimeout(highlightTimer)
    cursorDisposable.dispose()
    contentDisposable.dispose()
    modelDisposable.dispose()
    decorationCollection.clear()
  }

  return { getQueryAtCursor, getSegmentAtCursor, getSegmentsToRun, findSegments, dispose }
}
