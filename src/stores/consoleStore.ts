import { computed, effectScope, ref, shallowReactive, shallowRef, watch } from "vue"
import { invoke } from "@tauri-apps/api/core"
import { useConnectionStore } from "./connectionStore"
import { useQueryStore } from "./queryStore"
import { connectionLabel, toConnectionParams } from "../helpers/connectionHelpers"
import { useResultEdits } from "../composables/useResultEdits"
import { changesSchema } from "../sql/completion"
import type { Connection, DatabaseSchema, PgError, QueryResult } from "../types"

interface Draft {
  id: string
  // Shown as "Query N"; kept for the draft's lifetime so names never shift when other tabs close
  number: number
  queryText: string
  connectionId: string | null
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
    if (!draft || typeof draft.id !== "string" || !draft.id || ids.has(draft.id) ||
        typeof draft.queryText !== "string" ||
        (draft.number !== undefined && !(Number.isInteger(draft.number) && draft.number > 0)) ||
        (draft.connectionId !== null && typeof draft.connectionId !== "string")) throw invalid()
    ids.add(draft.id)
  }
  if (!open.some((draft) => draft.id === activeTabId)) throw invalid()
  // Drafts saved before tabs were numbered get the next free numbers
  let next = Math.max(0, ...[...open, ...closed].map((draft) => draft.number ?? 0))
  for (const draft of [...open, ...closed]) draft.number ??= ++next
  return { version, activeTabId: activeTabId!, open, closed }
}

const MAX_CLOSED_TABS = 20

const { connections, activeConnection, loadConnections } = useConnectionStore()
const { addHistoryQuery } = useQueryStore()

const connectionExists = (id: string) => connections.value.some((conn) => conn.id === id)

// Connections are never edited in place and their ids are never reused, so the id is enough to key schemas
const schemas = shallowReactive(new Map<string, DatabaseSchema>())
const schemaRequests = new Map<string, symbol>()

async function fetchSchema(connection: Connection, refresh = false) {
  const id = connection.id
  if (!refresh && (schemas.has(id) || schemaRequests.has(id))) return
  // A refresh supersedes any request already in flight
  const request = Symbol(id)
  schemaRequests.set(id, request)
  try {
    const schema = await invoke<DatabaseSchema>("fetch_schema", { connection: toConnectionParams(connection) })
    if (schemaRequests.get(id) === request && connectionExists(id)) schemas.set(id, schema)
  } catch (e) {
    console.warn("Failed to fetch console schema", e)
  } finally {
    if (schemaRequests.get(id) === request) schemaRequests.delete(id)
  }
}

watch(connections, (list) => {
  for (const id of schemas.keys()) if (!list.some((conn) => conn.id === id)) schemas.delete(id)
})

function createTab(draft: Draft) {
  const scope = effectScope(true)
  return scope.run(() => {
    const queryText = ref(draft.queryText)
    const connectionId = ref(draft.connectionId)
    const connection = computed(() => connections.value.find((conn) => conn.id === connectionId.value) ?? null)
    const schema = computed(() => (connection.value && schemas.get(connection.value.id)) ?? null)
    const results = shallowRef<QueryResult | null>(null)
    const queryError = ref<PgError | null>(null)
    const isExecuting = ref(false)
    // Results always belong to the current connection: changing or removing it clears them below
    const edits = useResultEdits(results, connection)
    const isBusy = computed(() => isExecuting.value || edits.isApplying.value)

    function clearResult() {
      edits.discardAll()
      results.value = null
      queryError.value = null
    }
    watch(connection, clearResult, { flush: "sync" })

    return {
      id: draft.id, number: draft.number, queryText, connectionId, connection, schema, results,
      queryError, isExecuting, edits, isBusy, clearResult,
      dispose: () => scope.stop(),
      draft: (): Draft => ({
        id: draft.id, number: draft.number, queryText: queryText.value, connectionId: connectionId.value,
      }),
    }
  })!
}

type Tab = ReturnType<typeof createTab>
const tabs = shallowRef<Tab[]>([])
const closedTabs = shallowRef<Draft[]>([])
const activeTabId = ref("")
const activeTab = computed(() => tabs.value.find((tab) => tab.id === activeTabId.value))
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
  if (saving) {
    if (!await saving) return false
    return flushWorkspace()
  }
  if (!hasUnsavedDrafts()) return true

  saving = (async () => {
    try {
      while (hasUnsavedDrafts()) {
        const current = revision
        const workspace: Workspace = {
          version: 1, activeTabId: activeTabId.value,
          open: tabs.value.map((tab) => tab.draft()), closed: closedTabs.value,
        }
        await invoke("save_console_workspace", { workspace })
        savedRevision = current
      }
      saveError.value = ""
      return true
    } catch (error) {
      saveError.value = String(error)
      return false
    }
  })().finally(() => { saving = undefined })
  return saving
}

function scheduleSave() {
  revision++
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void flushWorkspace() }, 500)
}

function newDraft(queryText = "", connectionId: string | null = null): Draft {
  const used = [...tabs.value, ...closedTabs.value].map((draft) => draft.number)
  return { id: crypto.randomUUID(), number: Math.max(0, ...used) + 1, queryText, connectionId }
}

function loadWorkspace() {
  if (tabs.value.length) return Promise.resolve()
  return loading ??= (async () => {
    loadError.value = ""
    // Read the legacy draft before loading the history/collection store.
    const { workspace, legacyQuery } = await invoke<{ workspace: unknown; legacyQuery: string }>("load_console_workspace")
    await loadConnections()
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
  })().catch((error) => { loadError.value = String(error) })
    .finally(() => { loading = undefined })
}

function selectTab(id: string) {
  if (id === activeTabId.value || !tabs.value.some((tab) => tab.id === id)) return
  activeTabId.value = id
  scheduleSave()
}

function openTab(queryText = "", connectionId = activeConnection.value?.id ?? null) {
  const tab = createTab(newDraft(queryText, connectionId))
  tabs.value = [...tabs.value, tab]
  activeTabId.value = tab.id
  scheduleSave()
}

// History and the Collection only record a connection's label (or its bare name, in older entries),
// so the tab is bound only when that identifies exactly one connection.
function findConnectionId(name: string) {
  for (const key of [connectionLabel, (conn: Connection) => conn.name]) {
    const matches = connections.value.filter((conn) => key(conn) === name)
    if (matches.length) return matches.length === 1 ? matches[0].id : null
  }
  return null
}

async function openQueryInConsole(queryText: string, connectionName: string) {
  await loadWorkspace()
  if (loadError.value) return false
  openTab(queryText, findConnectionId(connectionName))
  await flushWorkspace()
  return true // On a failed save the draft remains open in memory and the Console shows the error.
}

function hasCellEdits(tab: Tab) {
  return tab.edits.pending.value.size > 0 || tab.edits.editing.value !== null
}

function closeTab(tab: Tab, discardPending = false) {
  const index = tabs.value.indexOf(tab)
  if (index < 0 || tab.isBusy.value || (hasCellEdits(tab) && !discardPending)) return
  closedTabs.value = [tab.draft(), ...closedTabs.value].slice(0, MAX_CLOSED_TABS)
  const remaining = tabs.value.filter((entry) => entry !== tab)
  if (!remaining.length) remaining.push(createTab(newDraft("", activeConnection.value?.id ?? null)))
  tabs.value = remaining
  if (activeTabId.value === tab.id) activeTabId.value = remaining[Math.min(index, remaining.length - 1)].id
  tab.dispose()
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

function setQueryText(id: string, queryText: string) {
  const tab = tabs.value.find((entry) => entry.id === id)
  if (!tab || tab.queryText.value === queryText) return
  tab.queryText.value = queryText
  scheduleSave()
}

function setTabConnection(tab: Tab, id: string | null, discardPending = false) {
  if (!tabs.value.includes(tab) || tab.connectionId.value === id || tab.isBusy.value ||
      (hasCellEdits(tab) && !discardPending) ||
      (id !== null && !connectionExists(id))) return
  tab.clearResult()
  tab.connectionId.value = id
  scheduleSave()
}

async function executeQuery(tab: Tab, sql?: string, discardPending = false) {
  const query = sql || tab.queryText.value.trim()
  if (!tabs.value.includes(tab) || !query || tab.isBusy.value ||
      (hasCellEdits(tab) && !discardPending)) return
  const connection = tab.connection.value
  if (!connection) {
    tab.queryError.value = { detail: "Select a connection for this tab first.", hint: null }
    return
  }
  const params = toConnectionParams(connection)
  tab.isExecuting.value = true
  tab.clearResult()
  try {
    // Capture the originating connection before any asynchronous work.
    const entry = { connectionName: connectionLabel(connection), timestamp: Date.now(), code: query }
    void addHistoryQuery(entry).catch((e) => console.warn("Failed to save query history", e))
    const result = await invoke<QueryResult>("execute_query", { connection: params, sql: query })
    if (tab.connection.value === connection) {
      tab.results.value = result
      if (changesSchema(query)) void fetchSchema(connection, true)
    }
  } catch (e) {
    if (tab.connection.value === connection) {
      const error = e as Partial<PgError> | null
      tab.queryError.value = { detail: error?.detail ?? String(e), hint: error?.hint ?? null }
    }
  } finally {
    tab.isExecuting.value = false
  }
}

export type ConsoleTab = Tab

export function useConsoleStore() {
  return {
    tabs, closedTabs, activeTab, loadError, saveError, loadWorkspace, hasUnsavedDrafts, flushWorkspace,
    selectTab, openTab, openQueryInConsole, closeTab, restoreTab, clearClosedTabs, setQueryText, setTabConnection,
    executeQuery, fetchSchema, hasCellEdits,
  }
}
