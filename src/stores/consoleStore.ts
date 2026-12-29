import { computed, effectScope, ref, shallowReactive, shallowRef, watch } from "vue"
import { invoke } from "@tauri-apps/api/core"
import { useConnectionStore } from "./connectionStore"
import { useQueryStore } from "./queryStore"
import { connectionLabel, toConnectionParams, type ConnectionParams } from "../helpers/connectionHelpers"
import { connectionByLabel } from "../helpers/historyHelpers"
import { plural } from "../helpers/stringHelpers"
import { useResultEdits } from "../composables/useResultEdits"
import { isCancelled, useConsoleOutput, type NewOutputEntry } from "../composables/useConsoleOutput"
import { changesSchema, statementCommand } from "../sql/completion"
import { analyzedStatement, explainStatement, rewriteExplain } from "../sql/explain/rewrite"
import { useSettingsStore } from "./settingsStore"
import { toAppError } from "../helpers/errorHelpers"
import { readOnlyMessage } from "../helpers/readOnlyHelpers"
import type { Catalog, Connection, DatabaseSchema, PgError, QueryResult, QueryRun, Settled, TxStatus } from "../types"

interface Draft {
  id: string
  // Shown as "Query N"; kept for the draft's lifetime so names never shift when other tabs close
  number: number
  queryText: string
  connectionId: string | null
  // Another database on the connection's server; null means the connection's own
  database: string | null
  // The Collection entry the tab was opened from or last saved to, which saving offers to update
  savedQueryId: number | null
}

interface Workspace {
  version: 1
  activeTabId: string
  open: Draft[]
  closed: Draft[]
}

function parseWorkspace(value: unknown): Workspace {
  const invalid = () => new Error("Invalid or unsupported console-tabs.json. It has not been changed.")
  if (!value || typeof value !== "object") throw invalid()
  const { version, activeTabId, open, closed } = value as Partial<Workspace>
  if (version !== 1 || !Array.isArray(open) || !Array.isArray(closed)) throw invalid()
  const ids = new Set<string>()
  for (const draft of [...open, ...closed]) {
    if (
      !draft ||
      typeof draft.id !== "string" ||
      !draft.id ||
      ids.has(draft.id) ||
      typeof draft.queryText !== "string" ||
      (draft.number !== undefined && !(Number.isInteger(draft.number) && draft.number > 0)) ||
      (draft.connectionId !== null && typeof draft.connectionId !== "string") ||
      (draft.database != null && typeof draft.database !== "string") ||
      (draft.savedQueryId != null && !Number.isInteger(draft.savedQueryId))
    )
      throw invalid()
    ids.add(draft.id)
  }
  if (!open.some((draft) => draft.id === activeTabId)) throw invalid()
  // Drafts saved before tabs were numbered get the next free numbers
  let next = Math.max(0, ...[...open, ...closed].map((draft) => draft.number ?? 0))
  for (const draft of [...open, ...closed]) {
    draft.number ??= ++next
    draft.database ??= null
    draft.savedQueryId ??= null
  }
  return { version, activeTabId: activeTabId!, open, closed }
}

const MAX_CLOSED_TABS = 20

const { connections, activeConnection, loadConnections } = useConnectionStore()
const { addHistoryQuery } = useQueryStore()

const connectionExists = (id: string) => connections.value.some((conn) => conn.id === id)

// Caches a catalog request's result per key, dropping entries once their connection is removed.
// Connections are never edited in place and their ids are never reused, so ids are enough to key them.
function catalogCache<T>(name: string) {
  const entries = shallowReactive(new Map<string, { connectionId: string; value: T }>())
  const requests = new Map<string, symbol>()

  // Whether a fetch of `key` would make a request
  const wants = (key: string, refresh = false) => refresh || !(entries.has(key) || requests.has(key))

  // Stores what `pending` resolves to, unless a later request for the key superseded it
  async function track(connectionId: string, key: string, pending: Promise<T>) {
    const request = Symbol(key)
    requests.set(key, request)
    try {
      const value = await pending
      if (requests.get(key) === request && connectionExists(connectionId)) entries.set(key, { connectionId, value })
    } catch (e) {
      console.warn(`Console catalog request for the ${name} failed`, e)
    } finally {
      if (requests.get(key) === request) requests.delete(key)
    }
  }

  // A refresh supersedes any request already in flight
  async function fetch(connectionId: string, key: string, request: () => Promise<T>, refresh = false) {
    if (wants(key, refresh)) await track(connectionId, key, request())
  }

  watch(connections, (list) => {
    for (const [key, entry] of entries) {
      if (!list.some((conn) => conn.id === entry.connectionId)) entries.delete(key)
    }
  })

  return { get: (key: string) => entries.get(key)?.value, wants, track, fetch }
}

const schemas = catalogCache<DatabaseSchema>("schema")
// Keyed by connection: every database on a server lists the same databases
const databaseLists = catalogCache<string[]>("database list")
const schemaKey = (connectionId: string, database: string) => `${connectionId}\u0000${database}`

// Each tab runs in its own backend session, keyed by the tab id. Closing it rolls back any open transaction.
function closeSession(id: string) {
  invoke("close_session", { sessionId: id }).catch((e) => console.warn("Failed to close console session", e))
}

type SessionError = PgError & Partial<Settled>

// Commands whose changes an open transaction can still roll back
const CHANGES = new Set([
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
  "TRUNCATE",
  "CREATE",
  "ALTER",
  "DROP",
  "GRANT",
  "REVOKE",
  "COMMENT",
])
// Commands Postgres reports a row count for, besides any that return rows
const COUNTED = new Set(["SELECT", "INSERT", "UPDATE", "DELETE", "MERGE", "FETCH", "MOVE", "COPY"])
const COMMITS = new Set(["COMMIT", "END"])

let nextRunId = 0
let nextResultId = 0

export type ResultView = "results" | "output"

// Results a tab keeps besides its pinned ones
export const MAX_RECENT_RESULTS = 10

// A statement's result, kept so a later run doesn't lose it
export interface ResultEntry {
  id: number
  sql: string
  // The tab's target when it ran, by identity: a result is only editable while the tab still points there
  params: ConnectionParams
  target: string
  at: number
  result: QueryResult
  // Pinned results stay until closed; the others are dropped once newer ones push them out
  pinned: boolean
  // An Analyze run, whose statement was undone after it was measured
  rolledBack?: boolean
}

// Keeps every pinned result, the shown one and the most recent others with rows.
// A result without rows (an UPDATE, a SET) is only kept while it is the newest, without taking the place
// of one with rows: Output already logs it.
function pruneResults(entries: ResultEntry[], shownId: number | null) {
  const newest = entries[entries.length - 1]
  const withRows = entries.filter((entry) => !entry.pinned && entry.result.columns?.length)
  const kept = new Set([...withRows.slice(-MAX_RECENT_RESULTS), newest])
  return entries.filter((entry) => entry.pinned || entry.id === shownId || kept.has(entry))
}

function createTab(draft: Draft) {
  const scope = effectScope(true)
  return scope.run(() => {
    const queryText = ref(draft.queryText)
    const connectionId = ref(draft.connectionId)
    const database = ref(draft.database)
    const savedQueryId = ref(draft.savedQueryId)
    const connection = computed(() => connections.value.find((conn) => conn.id === connectionId.value) ?? null)
    // What every query, edit and catalog request of this tab runs against
    const params = computed<ConnectionParams | null>(
      () =>
        connection.value && {
          ...toConnectionParams(connection.value),
          database: database.value ?? connection.value.database,
        },
    )
    // "connection / database", as the output and the kept results name the target
    const target = computed(() =>
      connection.value && params.value ? `${connectionLabel(connection.value)} / ${params.value.database}` : null,
    )
    const schema = computed(
      () => (params.value && schemas.get(schemaKey(connectionId.value!, params.value.database))) ?? null,
    )
    const databases = computed(() => (connection.value && databaseLists.get(connection.value.id)) ?? [])
    const resultEntries = shallowRef<ResultEntry[]>([])
    // The result on screen; null shows the run in progress, its error or nothing
    const selectedResultId = ref<number | null>(null)
    const latestResultId = ref<number | null>(null)
    const selectedResult = computed(
      () => resultEntries.value.find((entry) => entry.id === selectedResultId.value) ?? null,
    )
    const results = computed<QueryResult | null>({
      get: () => selectedResult.value?.result ?? null,
      // Applied cell edits write their rows back into the shown result
      set: (result) => {
        const shown = selectedResult.value
        if (!shown || !result) return
        resultEntries.value = resultEntries.value.map((entry) => (entry === shown ? { ...entry, result } : entry))
      },
    })
    // Older results may show rows a later statement changed, so only the newest one on the current target is editable
    const resultReadOnly = computed(() => {
      const shown = selectedResult.value
      if (!shown) return null
      if (shown.params !== params.value) return readOnlyMessage({ kind: "other_target" })
      if (shown.id !== latestResultId.value) return readOnlyMessage({ kind: "stale_result" })
      return null
    })
    const queryError = ref<PgError | null>(null)
    const isExecuting = ref(false)
    // Every statement of the tab's last run, in order
    const lastRuns = shallowRef<QueryRun[]>([])
    const transaction = ref<TxStatus>("idle")
    // Kept apart from isExecuting so begin, commit and rollback leave the results on screen
    const isChangingTransaction = ref(false)
    const output = useConsoleOutput()
    const resultView = ref<ResultView>("results")

    // Logs a finished command and moves the tab to the transaction status it left the session in
    function record(entry: NewOutputEntry, after: TxStatus | undefined, committed = false) {
      const before = transaction.value
      if (target.value) output.target(target.value)
      // COMMIT of a failed block is a rollback
      if (after) output.transition(before, after, committed && before === "active")
      const uncommitted = !entry.error && CHANGES.has(entry.command ?? "") && after !== undefined && after !== "idle"
      output.add(uncommitted ? { ...entry, fate: "uncommitted" } : entry)
      if (after === "failed" && before !== "failed") {
        output.add({
          kind: "event",
          text: "The transaction failed: every statement is rejected until it is rolled back",
        })
      }
      if (after) transaction.value = after
    }

    // Edits only reach the newest result on the current target: see resultReadOnly
    const edits = useResultEdits(results, params, {
      id: draft.id,
      readOnly: resultReadOnly,
      onApplied: ({ rowCount, transaction: after, notices, error }) =>
        record(
          {
            kind: "command",
            text: `Cell edits (${plural(rowCount, "row")})`,
            command: "UPDATE",
            rowCount: error ? undefined : rowCount,
            notices,
            error,
          },
          after,
        ),
    })
    const isBusy = computed(() => isExecuting.value || isChangingTransaction.value || edits.isApplying.value)

    // Empties the result area for a run or a new target; kept results stay reachable
    function clearResult() {
      edits.discardAll()
      selectedResultId.value = null
      queryError.value = null
    }

    function addResult(entry: Omit<ResultEntry, "id" | "pinned">) {
      const id = ++nextResultId
      latestResultId.value = id
      selectedResultId.value = id
      resultEntries.value = pruneResults([...resultEntries.value, { ...entry, id, pinned: false }], id)
    }
    // After a rollback no kept result is known to match the database, so none stays editable
    function invalidateResults() {
      latestResultId.value = null
    }
    // A new target needs a new session; callers confirm first when that drops an open transaction
    watch(
      params,
      () => {
        clearResult()
        closeSession(draft.id)
        if (transaction.value !== "idle") {
          output.transition(transaction.value, "idle", false)
          output.add({
            kind: "event",
            text: "Switching the target closed the session and rolled back its open transaction",
          })
        }
        transaction.value = "idle"
      },
      { flush: "sync" },
    )

    return {
      id: draft.id,
      number: draft.number,
      queryText,
      connectionId,
      database,
      savedQueryId,
      connection,
      params,
      target,
      schema,
      databases,
      results,
      resultEntries,
      selectedResultId,
      selectedResult,
      resultReadOnly,
      addResult,
      invalidateResults,
      queryError,
      isExecuting,
      lastRuns,
      isChangingTransaction,
      transaction,
      edits,
      isBusy,
      clearResult,
      output,
      resultView,
      record,
      dispose: () => scope.stop(),
      draft: (): Draft => ({
        id: draft.id,
        number: draft.number,
        queryText: queryText.value,
        connectionId: connectionId.value,
        database: database.value,
        savedQueryId: savedQueryId.value,
      }),
    }
  })!
}

export type Tab = ReturnType<typeof createTab>
const tabs = shallowRef<Tab[]>([])
const closedTabs = shallowRef<Draft[]>([])
const activeTabId = ref("")
const activeTab = computed(() => findTab(activeTabId.value))
const loadError = ref("")
const saveError = ref("")
let loading: Promise<void> | undefined
let saving: Promise<boolean> | undefined
let saveTimer: ReturnType<typeof setTimeout> | undefined
let revision = 0
let savedRevision = 0

const hasUnsavedDrafts = () => revision !== savedRevision

async function flushWorkspace(): Promise<boolean> {
  clearTimeout(saveTimer)
  // A save in flight may predate the latest changes, or fail where a new attempt succeeds
  if (saving) {
    await saving
    return flushWorkspace()
  }
  if (!hasUnsavedDrafts()) return true

  saving = (async () => {
    try {
      while (hasUnsavedDrafts()) {
        const current = revision
        const workspace: Workspace = {
          version: 1,
          activeTabId: activeTabId.value,
          open: tabs.value.map((tab) => tab.draft()),
          closed: closedTabs.value,
        }
        await invoke("save_console_workspace", { workspace })
        savedRevision = current
      }
      saveError.value = ""
      return true
    } catch (error) {
      saveError.value = toAppError(error).detail
      return false
    }
  })().finally(() => {
    saving = undefined
  })
  return saving
}

function scheduleSave() {
  revision++
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    void flushWorkspace()
  }, 500)
}

function newDraft(
  queryText = "",
  connectionId: string | null = null,
  database: string | null = null,
  savedQueryId: number | null = null,
): Draft {
  const used = [...tabs.value, ...closedTabs.value].map((draft) => draft.number)
  return { id: crypto.randomUUID(), number: Math.max(0, ...used) + 1, queryText, connectionId, database, savedQueryId }
}

// Moves an unreadable console-tabs.json aside and starts with a new workspace; returns where the old file went
async function startOverWorkspace() {
  const keptAt = await invoke<string>("set_aside_console_workspace")
  loadError.value = ""
  await loadWorkspace()
  return keptAt
}

function loadWorkspace() {
  if (tabs.value.length) return Promise.resolve()
  return (loading ??= (async () => {
    loadError.value = ""
    // Read the legacy draft before loading the history/collection store.
    const [{ workspace, legacyQuery }] = await Promise.all([
      invoke<{ workspace: unknown; legacyQuery: string }>("load_console_workspace"),
      loadConnections(),
    ])
    if (workspace === null) {
      const draft = newDraft(legacyQuery, activeConnection.value?.id ?? null)
      tabs.value = [createTab(draft)]
      activeTabId.value = draft.id
      scheduleSave()
      await flushWorkspace()
    } else {
      const parsed = parseWorkspace(workspace)
      tabs.value = parsed.open.map(createTab)
      activeTabId.value = parsed.activeTabId
      closedTabs.value = parsed.closed
    }
  })()
    .catch((error) => {
      loadError.value = toAppError(error).detail
    })
    .finally(() => {
      loading = undefined
    }))
}

function selectTab(id: string) {
  if (id === activeTabId.value || !findTab(id)) return
  activeTabId.value = id
  scheduleSave()
}

function openTab(
  queryText = "",
  connectionId = activeConnection.value?.id ?? null,
  database: string | null = null,
  savedQueryId: number | null = null,
) {
  const tab = createTab(newDraft(queryText, connectionId, database, savedQueryId))
  tabs.value = [...tabs.value, tab]
  activeTabId.value = tab.id
  scheduleSave()
}

async function openQueryInConsole(queryText: string, connectionName: string, database?: string, savedQueryId?: number) {
  await loadWorkspace()
  if (loadError.value) return false
  // History and the Collection only record a connection's label (or its bare name, in older entries),
  // so the tab is bound only when that identifies exactly one connection.
  const conn = connectionByLabel(connections.value, connectionName)
  openTab(
    queryText,
    conn?.id ?? null,
    conn && database && database !== conn.database ? database : null,
    savedQueryId ?? null,
  )
  await flushWorkspace()
  return true // On a failed save the draft remains open in memory and the Console shows the error.
}

function hasCellEdits(tab: Tab) {
  return tab.edits.pending.value.size > 0 || tab.edits.editing.value !== null
}

const hasOpenTransaction = (tab: Tab) => tab.transaction.value !== "idle"
const hasOpenTransactions = () => tabs.value.some(hasOpenTransaction)

// What leaving the tab's current target would throw away
const hasUnsavedWork = (tab: Tab) => hasCellEdits(tab) || hasOpenTransaction(tab)

function closeTab(tab: Tab, discardPending = false) {
  const index = tabs.value.indexOf(tab)
  if (index < 0 || tab.isBusy.value || (hasUnsavedWork(tab) && !discardPending)) return
  closedTabs.value = [tab.draft(), ...closedTabs.value].slice(0, MAX_CLOSED_TABS)
  const remaining = tabs.value.filter((entry) => entry !== tab)
  if (!remaining.length) remaining.push(createTab(newDraft("", activeConnection.value?.id ?? null)))
  tabs.value = remaining
  if (activeTabId.value === tab.id) activeTabId.value = remaining[Math.min(index, remaining.length - 1)].id
  tab.dispose()
  closeSession(tab.id)
  scheduleSave()
}

function restoreTab(id: string) {
  const draft = closedTabs.value.find((tab) => tab.id === id)
  if (!draft) return
  closedTabs.value = closedTabs.value.filter((tab) => tab !== draft)
  tabs.value = [...tabs.value, createTab(draft)]
  activeTabId.value = draft.id
  scheduleSave()
}

function clearClosedTabs() {
  if (!closedTabs.value.length) return
  closedTabs.value = []
  scheduleSave()
}

const findTab = (id: string) => tabs.value.find((tab) => tab.id === id)

function setQueryText(id: string, queryText: string) {
  const tab = findTab(id)
  if (!tab || tab.queryText.value === queryText) return
  tab.queryText.value = queryText
  scheduleSave()
}

function setTabSavedQuery(tab: Tab, id: number | null) {
  if (!tabs.value.includes(tab) || tab.savedQueryId.value === id) return
  tab.savedQueryId.value = id
  scheduleSave()
}

function setTabConnection(tab: Tab, id: string | null, discardPending = false) {
  if (
    !tabs.value.includes(tab) ||
    tab.connectionId.value === id ||
    tab.isBusy.value ||
    (hasUnsavedWork(tab) && !discardPending) ||
    (id !== null && !connectionExists(id))
  )
    return
  tab.clearResult()
  tab.connectionId.value = id
  // Other databases belong to the previous server
  tab.database.value = null
  scheduleSave()
}

function setTabDatabase(tab: Tab, database: string, discardPending = false) {
  const conn = tab.connection.value
  // The connection's own database is stored as null, like in a new tab
  const value = conn && database !== conn.database ? database : null
  if (
    !tabs.value.includes(tab) ||
    !conn ||
    tab.database.value === value ||
    tab.isBusy.value ||
    (hasUnsavedWork(tab) && !discardPending)
  )
    return
  tab.database.value = value
  scheduleSave()
}

export type ConnectTarget = { connectionId: string; database: string } | { error: string }

const CONNECT_USAGE = "Usage: :connect <connection>[/<database>] or :connect <database>"

function matchConnections(matches: (label: string, conn: Connection) => boolean) {
  return connections.value.filter((conn) => matches(connectionLabel(conn).toLowerCase(), conn))
}

function targetOn(conn: Connection, database = conn.database): ConnectTarget {
  // Unknown until the list loads, in which case the query itself reports a missing database
  const known = databaseLists.get(conn.id)
  if (known && !known.includes(database)) return { error: `No database "${database}" on ${connectionLabel(conn)}` }
  return { connectionId: conn.id, database }
}

// Resolves the vim `:connect` argument, from the most to the least specific reading:
// an exact connection label or name, a database on the tab's server, "<connection>/<database>",
// then a unique part of a connection's label.
function resolveConnectTarget(tab: Tab, target: string): ConnectTarget {
  const text = target.trim()
  if (!text) return { error: CONNECT_USAGE }
  const query = text.toLowerCase()

  const exact = matchConnections((label, conn) => label === query || conn.name.toLowerCase() === query)
  if (exact.length === 1) return targetOn(exact[0])

  const current = tab.connection.value
  if (current && tab.databases.value.includes(text)) return targetOn(current, text)

  const slash = text.lastIndexOf("/")
  if (slash > 0) {
    const part = text.slice(0, slash).trim().toLowerCase()
    const database = text.slice(slash + 1).trim()
    const owners = matchConnections((label, conn) => label === part || conn.name.toLowerCase() === part)
    const candidates = owners.length ? owners : matchConnections((label) => label.includes(part))
    if (candidates.length === 1 && database) return targetOn(candidates[0], database)
  }

  const partial = exact.length ? exact : matchConnections((label) => label.includes(query))
  if (partial.length === 1) return targetOn(partial[0])
  if (partial.length > 1) {
    return { error: `"${text}" matches ${partial.length} connections: ${partial.map(connectionLabel).join(", ")}` }
  }
  return { error: `No connection or database matches "${text}"` }
}

// Fetches what the editor and the database picker need for the tab's current target, over a single
// connection when it needs both. The schema is cached, so `refresh` reads it again to pick up changes
// made outside the console.
function loadCatalog(tab: Tab, refresh = false) {
  const conn = tab.connection.value
  const params = tab.params.value
  if (!conn || !params) return
  const key = schemaKey(conn.id, params.database)
  if (!databaseLists.wants(conn.id)) return refreshSchema(conn, params, refresh)
  if (!schemas.wants(key, refresh)) {
    void databaseLists.fetch(conn.id, conn.id, () =>
      invoke<string[]>("list_databases", { connection: toConnectionParams(conn) }),
    )
    return
  }
  const catalog = invoke<Catalog>("fetch_catalog", { connection: params })
  void schemas.track(
    conn.id,
    key,
    catalog.then((c) => c.schema),
  )
  void databaseLists.track(
    conn.id,
    conn.id,
    catalog.then((c) => c.databases),
  )
}

const { explain: explainSettings } = useSettingsStore()

// plan: EXPLAIN without running the statement; analyze: EXPLAIN ANALYZE, rolled back afterwards
export type ExplainMode = "plan" | "analyze"

const NOT_EXPLAINABLE: PgError = {
  detail: "EXPLAIN only takes SELECT, INSERT, UPDATE, DELETE, MERGE, VALUES, EXECUTE, DECLARE and CREATE TABLE AS.",
  hint: null,
}

// What to send for a statement. The Explain and Analyze actions wrap it in an EXPLAIN, rolled back when
// it analyzes; a typed EXPLAIN gets FORMAT JSON and the default options, so it shows as a plan.
function prepareStatement(sql: string, explain?: ExplainMode): { sql: string; rollBack: boolean } | null {
  const { asPlan, ...defaults } = explainSettings.value
  if (explain) {
    const built = explainStatement(sql, defaults, explain === "analyze")
    return built && { sql: built.sql, rollBack: built.analyze }
  }
  return { sql: (asPlan && rewriteExplain(sql, defaults)) || sql, rollBack: false }
}

// Tabs whose running statements were cancelled, so their remaining statements don't start
const stopping = new WeakSet<Tab>()

// Runs the statements one after another in the tab's session, stopping at the first that fails or is cancelled.
// Without `sql` it runs the whole editor text. With `explain`, it shows each statement's plan instead.
async function executeQuery(tab: Tab, sql?: string | string[], discardPending = false, explain?: ExplainMode) {
  const queries = Array.isArray(sql) ? sql.filter((query) => query.trim()) : [sql || tab.queryText.value.trim()]
  if (!tabs.value.includes(tab) || !queries[0] || tab.isBusy.value || (hasCellEdits(tab) && !discardPending)) return
  const connection = tab.connection.value
  const params = tab.params.value
  if (!connection || !params) {
    tab.queryError.value = { detail: "Select a connection for this tab first.", hint: null }
    return
  }
  tab.isExecuting.value = true
  stopping.delete(tab)
  const runs = queries.map((sql): QueryRun => ({ id: ++nextRunId, sql, status: "pending" }))
  tab.lastRuns.value = runs
  try {
    for (const run of runs) {
      const succeeded = await runStatement(tab, run, connection, params, explain)
      // A cancel that arrives after its statement finished still stops the next one
      if (!succeeded || stopping.has(tab) || tab.params.value !== params || !tabs.value.includes(tab)) break
    }
  } finally {
    updateRuns(tab, (run) => (run.status === "pending" ? { ...run, status: "skipped" } : run))
    stopping.delete(tab)
    tab.isExecuting.value = false
  }
}

function updateRuns(tab: Tab, update: (run: QueryRun) => QueryRun) {
  tab.lastRuns.value = tab.lastRuns.value.map(update)
}

function setRunStatus(tab: Tab, { id, sql }: QueryRun, status: QueryRun["status"], error?: string) {
  updateRuns(tab, (run) => (run.id === id ? { id, sql, status, ...(error === undefined ? {} : { error }) } : run))
}

// Runs one statement and shows its outcome; true when it succeeded
async function runStatement(
  tab: Tab,
  run: QueryRun,
  connection: Connection,
  params: ConnectionParams,
  explain?: ExplainMode,
) {
  tab.clearResult()
  const prepared = prepareStatement(run.sql, explain)
  if (!prepared) {
    setRunStatus(tab, run, "failed", NOT_EXPLAINABLE.detail)
    tab.queryError.value = NOT_EXPLAINABLE
    return false
  }
  // The output and results show what was sent, so a rewritten EXPLAIN can be told apart and copied
  const query = prepared.sql
  // A typed EXPLAIN ANALYZE runs its statement for real, so it counts as that statement: a DELETE it
  // runs inside a transaction is an uncommitted change, and a CREATE TABLE AS changes the schema
  const ran = prepared.rollBack ? query : (analyzedStatement(query) ?? query)
  const command = statementCommand(ran)
  setRunStatus(tab, run, "running")
  try {
    // Capture the originating connection before any asynchronous work. History keeps a typed statement as
    // written, as running it again rewrites it again, and an Explain as built. An Analyze is kept as the
    // statement it measured: its EXPLAIN ANALYZE is only rolled back by the action, so running it again
    // from the history would apply what it changes.
    const entry = {
      connectionName: connectionLabel(connection),
      database: params.database,
      timestamp: Date.now(),
      code: explain && !prepared.rollBack ? query : run.sql,
    }
    void addHistoryQuery(entry).catch((e) => console.warn("Failed to save query history", e))
    const { transaction, notices, ...result } = await invoke<QueryResult & Settled>(
      prepared.rollBack ? "explain_analyze" : "execute_query",
      { sessionId: tab.id, connection: params, sql: query },
    )
    setRunStatus(tab, run, "succeeded")
    if (tab.params.value === params) {
      tab.addResult({
        sql: query,
        params,
        target: tab.target.value!,
        at: Date.now(),
        result,
        rolledBack: prepared.rollBack,
      })
      tab.record(
        {
          kind: "command",
          text: query,
          sql: query,
          command,
          notices,
          elapsedMs: result.elapsed_ms,
          rowCount: result.columns?.length || COUNTED.has(command) ? result.row_count : undefined,
          // A command without a result set returns no rows but still reports how many it changed
          shownRows: result.columns?.length && result.rows.length < result.row_count ? result.rows.length : undefined,
        },
        transaction,
        COMMITS.has(command),
      )
      // The schema is read over another connection, which only sees DDL once it commits
      if ((changesSchema(ran) || COMMITS.has(command)) && transaction === "idle") refreshSchema(connection, params)
    }
    return true
  } catch (e) {
    const error = toAppError(e)
    setRunStatus(tab, run, isCancelled(error) ? "cancelled" : "failed", error.detail)
    if (tab.params.value === params) {
      tab.queryError.value = error
      const { transaction, notices } = (e ?? {}) as SessionError
      tab.record({ kind: "command", text: query, sql: query, command, error, notices }, transaction)
    }
    return false
  }
}

function refreshSchema(connection: Connection, params: ConnectionParams, refresh = true) {
  const request = () => invoke<DatabaseSchema>("fetch_schema", { connection: params })
  void schemas.fetch(connection.id, schemaKey(connection.id, params.database), request, refresh)
}

function beginTransaction(tab: Tab) {
  if (hasOpenTransaction(tab)) return
  return changeTransaction(tab, "BEGIN", (params) =>
    invoke("begin_transaction", { sessionId: tab.id, connection: params }),
  )
}

function endTransaction(tab: Tab, commit: boolean) {
  if (!hasOpenTransaction(tab)) return
  return changeTransaction(tab, commit ? "COMMIT" : "ROLLBACK", () =>
    invoke("end_transaction", { sessionId: tab.id, commit }),
  )
}

async function changeTransaction(
  tab: Tab,
  command: "BEGIN" | "COMMIT" | "ROLLBACK",
  request: (params: ConnectionParams) => Promise<Settled>,
) {
  const connection = tab.connection.value
  const params = tab.params.value
  if (!tabs.value.includes(tab) || !connection || !params || tab.isBusy.value) return
  tab.isChangingTransaction.value = true
  try {
    const { transaction, notices } = await request(params)
    if (tab.params.value !== params) return
    tab.record({ kind: "command", text: command, sql: command, command, notices }, transaction, command === "COMMIT")
    if (command === "COMMIT") refreshSchema(connection, params)
    if (command === "ROLLBACK") tab.invalidateResults()
  } catch (e) {
    if (tab.params.value !== params) return
    const error = toAppError(e)
    tab.queryError.value = error
    const { transaction, notices } = (e ?? {}) as SessionError
    tab.record({ kind: "command", text: command, sql: command, command, error, notices }, transaction)
  } finally {
    tab.isChangingTransaction.value = false
  }
}

// Moves the result area to one of the tab's kept results, or to none. Pending cell edits belong to the
// shown result, so moving to another one discards them. False when the tab can't move now.
function showResult(tab: Tab, id: number | null, discardPending: boolean) {
  if (
    !tabs.value.includes(tab) ||
    tab.edits.isApplying.value ||
    (id !== null && !tab.resultEntries.value.some((entry) => entry.id === id))
  )
    return false
  if (tab.selectedResultId.value === id) return true
  if (hasCellEdits(tab) && !discardPending) return false
  tab.edits.discardAll()
  tab.queryError.value = null
  tab.selectedResultId.value = id
  return true
}

function selectResult(tab: Tab, id: number | null, discardPending = false) {
  if (showResult(tab, id, discardPending)) tab.resultView.value = "results"
}

function setResultPinned(tab: Tab, id: number, pinned: boolean) {
  const entries = tab.resultEntries.value
  if (!tabs.value.includes(tab) || !entries.some((entry) => entry.id === id && entry.pinned !== pinned)) return
  tab.resultEntries.value = pruneResults(
    entries.map((entry) => (entry.id === id ? { ...entry, pinned } : entry)),
    tab.selectedResultId.value,
  )
}

// Drops a kept result; closing the shown one moves to the most recent unpinned result
function closeResult(tab: Tab, id: number, discardPending = false) {
  const entries = tab.resultEntries.value
  if (!tabs.value.includes(tab) || !entries.some((entry) => entry.id === id)) return
  if (tab.selectedResultId.value === id) {
    const fallback = entries.filter((entry) => !entry.pinned && entry.id !== id).pop()?.id ?? null
    if (!showResult(tab, fallback, discardPending)) return
  }
  tab.resultEntries.value = entries.filter((entry) => entry.id !== id)
}

function cancelQuery(tab: Tab) {
  if (!tab.isExecuting.value) return
  stopping.add(tab)
  invoke("cancel_query", { sessionId: tab.id }).catch((e) => console.warn("Failed to cancel query", e))
}

export function useConsoleStore() {
  return {
    tabs,
    closedTabs,
    activeTab,
    loadError,
    saveError,
    loadWorkspace,
    startOverWorkspace,
    hasUnsavedDrafts,
    flushWorkspace,
    findTab,
    selectTab,
    openTab,
    openQueryInConsole,
    closeTab,
    restoreTab,
    clearClosedTabs,
    setQueryText,
    setTabSavedQuery,
    setTabConnection,
    setTabDatabase,
    resolveConnectTarget,
    executeQuery,
    beginTransaction,
    endTransaction,
    cancelQuery,
    loadCatalog,
    hasCellEdits,
    hasOpenTransaction,
    hasOpenTransactions,
    selectResult,
    setResultPinned,
    closeResult,
  }
}
