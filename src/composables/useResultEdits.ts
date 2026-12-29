import { computed, ref, shallowRef, watch, type InjectionKey, type Ref } from "vue"
import { invoke } from "@tauri-apps/api/core"
import type { CellValue, Notice, PgError, QueryResult, Settled, TxStatus } from "../types"
import type { ConnectionParams } from "../helpers/connectionHelpers"
import { buildRowUpdates, cellKey, editorText, type PendingEdits } from "../helpers/cellHelpers"
import { toAppError } from "../helpers/errorHelpers"
import { readOnlyMessage } from "../helpers/readOnlyHelpers"

// Copies only the touched rows; untouched rows keep their identity
function patchRows(rows: CellValue[][], targets: [number, number][][], updated: CellValue[][]): CellValue[][] {
  const next = rows.slice()
  targets.forEach((cells, i) =>
    cells.forEach(([row, col], j) => {
      if (next[row] === rows[row]) next[row] = rows[row].slice()
      next[row][col] = updated[i][j]
    }),
  )
  return next
}

export interface AppliedEdits {
  rowCount: number
  // Missing when the edits failed without reaching the session
  transaction?: TxStatus
  notices: Notice[]
  error?: PgError
}

interface EditSession {
  id: string
  // Edits run in the tab's session, joining its open transaction when there is one
  onApplied: (applied: AppliedEdits) => void
  // Why the whole result can't be edited, when it can't
  readOnly?: Ref<string | null>
}

// `connection` must point at the database the results were read from, so edits never land elsewhere
export function useResultEdits(
  results: Ref<QueryResult | null>,
  connection: Ref<ConnectionParams | null>,
  session: EditSession,
) {
  // Replaced on every change so the Map stays shallow-reactive
  const pending = shallowRef<PendingEdits>(new Map())
  const editing = ref<{ row: number; col: number } | null>(null)
  const isApplying = ref(false)
  const applyError = ref<PgError | null>(null)

  const rowUpdates = computed(() =>
    results.value ? buildRowUpdates(results.value, pending.value) : { updates: [], targets: [] },
  )

  const readOnlyReasons = computed(
    () =>
      results.value?.column_meta.map(
        (c) => session.readOnly?.value ?? (c.read_only_reason && readOnlyMessage(c.read_only_reason)),
      ) ?? [],
  )

  watch(results, () => {
    pending.value = new Map()
    editing.value = null
    applyError.value = null
  })

  function updatePending(mutate: (next: Map<string, string | null>) => void) {
    const next = new Map(pending.value)
    mutate(next)
    pending.value = next
  }

  function isUnchanged(row: number, col: number, text: string | null) {
    const result = results.value!
    const original = result.rows[row][col]
    if (text === null) return original === null
    return text === editorText(original, result.column_meta[col].type_name)
  }

  function startEdit(row: number, col: number) {
    if (readOnlyReasons.value[col] !== null) return
    editing.value = { row, col }
  }

  const isEditing = (row: number, col: number) => editing.value?.row === row && editing.value?.col === col

  function setCell(row: number, col: number, text: string | null) {
    const key = cellKey(row, col)
    updatePending((next) => (isUnchanged(row, col, text) ? next.delete(key) : next.set(key, text)))
  }

  // No-ops once the edit settled, so the blur fired when the editor unmounts is harmless
  function cancelEdit(row: number, col: number) {
    if (isEditing(row, col)) editing.value = null
  }

  function commit(row: number, col: number, text: string) {
    if (!isEditing(row, col)) return
    editing.value = null
    setCell(row, col, text)
  }

  const setNull = (row: number, col: number) => setCell(row, col, null)

  function revert(row: number, col: number) {
    updatePending((next) => next.delete(cellKey(row, col)))
  }

  function discardAll() {
    pending.value = new Map()
    editing.value = null
  }

  async function apply() {
    const result = results.value
    const conn = connection.value
    if (!result || !conn || pending.value.size === 0 || isApplying.value || session.readOnly?.value) return

    const { updates, targets } = rowUpdates.value
    isApplying.value = true

    try {
      const {
        rows: updated,
        transaction,
        notices,
      } = await invoke<{ rows: CellValue[][] } & Settled>("apply_cell_edits", {
        sessionId: session.id,
        connection: conn,
        edits: updates,
      })
      // A tab that switched targets meanwhile already has a new session
      if (connection.value === conn) session.onApplied({ rowCount: updates.length, transaction, notices })
      // Replacing the result also resets pending edits through the watcher above
      if (results.value === result && connection.value === conn) {
        results.value = { ...result, rows: patchRows(result.rows, targets, updated) }
      }
    } catch (e) {
      const error = (e ?? {}) as Partial<Settled>
      applyError.value = toAppError(e)
      if (connection.value === conn) {
        session.onApplied({
          rowCount: updates.length,
          transaction: error.transaction,
          notices: error.notices ?? [],
          error: applyError.value,
        })
      }
    } finally {
      isApplying.value = false
    }
  }

  const previewSql = () => invoke<string[]>("preview_cell_edits", { edits: rowUpdates.value.updates })

  return {
    pending,
    rowUpdates,
    editing,
    isApplying,
    applyError,
    readOnlyReasons,
    startEdit,
    cancelEdit,
    commit,
    setCell,
    setNull,
    revert,
    discardAll,
    apply,
    previewSql,
  }
}

export const RESULT_EDITS_KEY: InjectionKey<ReturnType<typeof useResultEdits>> = Symbol("resultEdits")
