import { shallowRef } from "vue"
import type { Notice, PgError, TxStatus } from "../types"

const MAX_ENTRIES = 500

// What became of a change made inside a transaction. "aborted" changes can no longer be committed.
export type ChangeFate = "uncommitted" | "aborted" | "committed" | "rolled back"

export interface OutputEntry {
  id: number
  at: number
  // A command that ran, the target the following commands ran against, or something that happened to the session
  kind: "command" | "target" | "event"
  // The statement for commands, the connection and database for targets, the message for events
  text: string
  // The statement a command ran, when there is one to copy or run again
  sql?: string
  command?: string
  rowCount?: number
  // Set when the result was cut at the row limit, so fewer rows were shown than returned
  shownRows?: number
  elapsedMs?: number
  error?: PgError
  notices?: Notice[]
  fate?: ChangeFate
}

export type NewOutputEntry = Omit<OutputEntry, "id" | "at">

const QUERY_CANCELED = "57014"
export const isCancelled = (error: PgError | undefined) => error?.code === QUERY_CANCELED

let nextId = 0

// A console tab's log of what ran in its session, kept in memory for the tab's lifetime
export function useConsoleOutput() {
  const entries = shallowRef<OutputEntry[]>([])

  function add(entry: NewOutputEntry) {
    entries.value = [...entries.value, { ...entry, id: ++nextId, at: Date.now() }].slice(-MAX_ENTRIES)
  }

  function settleChanges(from: ChangeFate[], to: ChangeFate) {
    entries.value = entries.value.map((entry) =>
      entry.fate && from.includes(entry.fate) ? { ...entry, fate: to } : entry,
    )
  }

  // Updates the changes of the open transaction once a command moved the session from `before` to `after`
  function transition(before: TxStatus, after: TxStatus, committed: boolean) {
    if (before === after) return
    if (after === "failed") settleChanges(["uncommitted"], "aborted")
    else if (before !== "idle" && after === "idle") {
      settleChanges(["uncommitted", "aborted"], committed ? "committed" : "rolled back")
    }
  }

  // Marks where commands start running against `label`, unless they already were
  function target(label: string) {
    const last = entries.value.filter((entry) => entry.kind === "target").pop()
    if (last?.text !== label) add({ kind: "target", text: label })
  }

  const clear = () => {
    entries.value = []
  }

  return { entries, add, transition, target, clear }
}
