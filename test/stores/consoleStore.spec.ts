import { computed, nextTick, ref } from "vue"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Connection, QueryResult, TxStatus } from "../../src/types"

const { invoke, addHistoryQuery } = vi.hoisted(() => ({
  invoke: vi.fn(),
  addHistoryQuery: vi.fn(),
}))
vi.mock("@tauri-apps/api/core", () => ({ invoke }))
vi.mock("../../src/stores/queryStore", () => ({
  useQueryStore: () => ({ addHistoryQuery }),
}))
vi.mock("../../src/stores/connectionStore", () => ({
  useConnectionStore: () => ({ connections, activeConnection, loadConnections: async () => {} }),
}))

const source = { id: "a", name: "Dev", host: "dev", port: 5432, database: "app", username: "user", ssl: true }
const target = { ...source, id: "b", name: "Prod", host: "prod" }
const connections = ref<Connection[]>([])
const globalId = ref("a")
const activeConnection = computed(() => connections.value.find((conn) => conn.id === globalId.value) ?? null)
const result = (label: string, transaction: TxStatus = "idle") =>
  ({ rows: [[label]], transaction }) as QueryResult & { transaction: TxStatus }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function importStore() {
  return (await import("../../src/stores/consoleStore")).useConsoleStore()
}

let disk: unknown
let writeFailed: boolean

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  invoke.mockReset()
  addHistoryQuery.mockReset()
  addHistoryQuery.mockResolvedValue(undefined)
  disk = null
  writeFailed = false
  globalId.value = "a"
  invoke.mockImplementation(async (command, params) => {
    if (command === "load_console_workspace") return { workspace: disk, legacyQuery: "SELECT 'old draft'" }
    if (command === "save_console_workspace") {
      if (writeFailed) throw new Error("Disk full")
      disk = structuredClone(params.workspace)
      return
    }
    if (command === "close_session") return
    throw new Error(`Unexpected command: ${command}`)
  })
  // After the mock: stores from earlier tests still watch these connections and close their sessions
  connections.value = [source, target]
})
afterEach(() => {
  vi.useRealTimers()
})

describe("console tabs", () => {
  it("migrates the draft, persists closed drafts and restores them without changing their connection", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const first = store.activeTab.value!
    expect(first.queryText.value).toBe("SELECT 'old draft'")
    expect(first.connectionId.value).toBe("a")
    globalId.value = "b"
    expect(first.connectionId.value).toBe("a")
    store.openTab()
    const second = store.activeTab.value!
    expect(second.connectionId.value).toBe("b")
    store.setQueryText(second.id, "SELECT 'new draft'")
    store.closeTab(second)
    await store.flushWorkspace()
    vi.resetModules()
    const reopened = await importStore()
    await reopened.loadWorkspace()
    expect(reopened.activeTab.value?.id).toBe(first.id)
    expect(reopened.closedTabs.value[0].queryText).toBe("SELECT 'new draft'")
    reopened.restoreTab(second.id)
    expect(reopened.activeTab.value?.queryText.value).toBe("SELECT 'new draft'")
    expect(reopened.activeTab.value?.connectionId.value).toBe("b")
    expect(reopened.activeTab.value?.results.value).toBeNull()
    await reopened.flushWorkspace()
  })

  it("opens SQL from History or Collection bound to its recorded connection only when unambiguous", async () => {
    connections.value = [{ ...source, group: "Team" }, target, { ...target, id: "c", group: "Other" }]
    const store = await importStore()
    await store.openQueryInConsole("SELECT 42", "Team Dev")
    expect(store.tabs.value.map((tab) => tab.queryText.value)).toEqual(["SELECT 'old draft'", "SELECT 42"])
    expect(store.activeTab.value?.connectionId.value).toBe("a")
    // Older entries recorded the bare name
    await store.openQueryInConsole("SELECT 43", "Dev")
    expect(store.activeTab.value?.connectionId.value).toBe("a")
    // "Prod" is the label of one connection, so it wins over the other connection's bare name
    await store.openQueryInConsole("SELECT 44", "Prod")
    expect(store.activeTab.value?.connectionId.value).toBe("b")
    connections.value = [
      { ...target, group: "A" },
      { ...target, id: "c", group: "B" },
    ]
    await store.openQueryInConsole("SELECT 45", "Prod")
    expect(store.activeTab.value?.connectionId.value).toBeNull()
    await store.openQueryInConsole("SELECT 46", "No connection")
    expect(store.activeTab.value?.connectionId.value).toBeNull()
  })

  it("runs queries and cell edits against the tab's database and resets it with the connection", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    store.setTabDatabase(tab, "analytics")
    expect(tab.database.value).toBe("analytics")
    invoke.mockResolvedValueOnce(result("x"))
    await store.executeQuery(tab, "SELECT 1")
    expect(invoke).toHaveBeenCalledWith("execute_query", {
      sessionId: tab.id,
      connection: expect.objectContaining({ host: "dev", database: "analytics" }),
      sql: "SELECT 1",
    })
    expect(addHistoryQuery).toHaveBeenCalledWith(
      expect.objectContaining({ connectionName: "Dev", database: "analytics" }),
    )
    // Edits read their target from the same params as the query
    expect(tab.params.value?.database).toBe("analytics")
    expect(tab.results.value).not.toBeNull()
    store.setTabDatabase(tab, "app")
    expect(tab.database.value).toBeNull()
    expect(tab.results.value).toBeNull()
    store.setTabDatabase(tab, "analytics")
    store.setTabConnection(tab, "b")
    expect(tab.database.value).toBeNull()
    expect(tab.params.value?.database).toBe("app")
    await store.flushWorkspace()
    expect(disk).toMatchObject({ open: [{ connectionId: "b", database: null }] })
  })

  it("reopens History and Collection entries in their recorded database", async () => {
    const store = await importStore()
    await store.openQueryInConsole("SELECT 1", "Dev", "analytics")
    expect(store.activeTab.value?.params.value?.database).toBe("analytics")
    await store.openQueryInConsole("SELECT 2", "Dev", "app")
    expect(store.activeTab.value?.database.value).toBeNull()
    await store.openQueryInConsole("SELECT 3", "Unknown", "analytics")
    expect(store.activeTab.value?.database.value).toBeNull()
  })

  it("remembers the Collection entry a tab saves to, across closing and reloading it", async () => {
    const store = await importStore()
    await store.openQueryInConsole("SELECT 1", "Dev", undefined, 7)
    const tab = store.activeTab.value!
    expect(tab.savedQueryId.value).toBe(7)
    store.setTabSavedQuery(tab, 9)
    store.closeTab(tab)
    await store.flushWorkspace()
    expect(disk).toMatchObject({ closed: [{ savedQueryId: 9 }] })

    vi.resetModules()
    const reopened = await importStore()
    await reopened.loadWorkspace()
    reopened.restoreTab(reopened.closedTabs.value[0].id)
    expect(reopened.activeTab.value?.savedQueryId.value).toBe(9)
    // Older drafts and History entries are not linked to any
    expect(reopened.tabs.value[0].savedQueryId.value).toBeNull()
  })

  it("resolves vim :connect targets from the most specific reading", async () => {
    connections.value = [{ ...source, group: "Team" }, target, { ...target, id: "c", name: "Prod Replica" }]
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const fallback = invoke.getMockImplementation()!
    invoke.mockImplementation(async (command, params) => {
      if (command === "fetch_catalog")
        return { schema: { tables: [], search_path: [] }, databases: ["app", "analytics"] }
      return fallback(command, params)
    })
    store.loadCatalog(tab)
    await vi.runAllTimersAsync()
    const resolve = (text: string) => store.resolveConnectTarget(tab, text)

    expect(resolve("prod")).toEqual({ connectionId: "b", database: "app" })
    expect(resolve("Team Dev")).toEqual({ connectionId: "a", database: "app" })
    // A database on the tab's server wins over a partial connection match
    expect(resolve("analytics")).toEqual({ connectionId: "a", database: "analytics" })
    // Database lists of other servers load lazily, so their databases are taken on trust
    expect(resolve("prod/reports")).toEqual({ connectionId: "b", database: "reports" })
    expect(resolve("team/analytics")).toEqual({ connectionId: "a", database: "analytics" })
    expect(resolve("team dev/missing")).toEqual({ error: 'No database "missing" on Team Dev' })
    expect(resolve("replica")).toEqual({ connectionId: "c", database: "app" })
    expect(resolve("pro")).toEqual({ error: '"pro" matches 2 connections: Prod, Prod Replica' })
    expect(resolve("nothing")).toEqual({ error: 'No connection or database matches "nothing"' })
    expect(resolve(" ")).toEqual({ error: expect.stringContaining("Usage") })
  })

  it("reads the schema and the database list over one connection, then only what is missing", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const fallback = invoke.getMockImplementation()!
    const schema = (name: string) => ({
      tables: [{ schema: "public", name, kind: "table", columns: [] }],
      search_path: [],
    })
    invoke.mockImplementation(async (command, params) => {
      if (command === "fetch_catalog") return { schema: schema("first"), databases: ["app", "analytics"] }
      if (command === "fetch_schema") return schema(params.connection.database)
      if (command === "list_databases") return ["app", "analytics", "reports"]
      return fallback(command, params)
    })
    const catalogCalls = () =>
      invoke.mock.calls.map(([command]) => command).filter((command) => command !== "close_session")

    store.loadCatalog(tab)
    store.loadCatalog(tab)
    await vi.runAllTimersAsync()
    expect(catalogCalls()).toEqual(["load_console_workspace", "save_console_workspace", "fetch_catalog"])
    expect(tab.schema.value?.tables[0].name).toBe("first")
    expect(tab.databases.value).toEqual(["app", "analytics"])

    // A refresh, or another database on the same server, only needs its schema
    store.loadCatalog(tab, true)
    store.setTabDatabase(tab, "analytics")
    store.loadCatalog(tab)
    await vi.runAllTimersAsync()
    expect(
      catalogCalls()
        .slice(3)
        .filter((command) => command !== "save_console_workspace"),
    ).toEqual(["fetch_schema", "fetch_schema"])
    expect(tab.schema.value?.tables[0].name).toBe("analytics")
  })

  it("tracks the session's transaction and only drops it once confirmed", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    invoke.mockResolvedValueOnce(result("", "active"))
    await store.executeQuery(tab, "BEGIN")
    expect(tab.transaction.value).toBe("active")
    expect(store.hasOpenTransactions()).toBe(true)

    // DDL inside the transaction is invisible to the schema connection until it commits
    invoke.mockResolvedValueOnce(result("", "active"))
    await store.executeQuery(tab, "CREATE TABLE t (id int)")
    expect(invoke).not.toHaveBeenCalledWith("fetch_schema", expect.anything())

    invoke.mockRejectedValueOnce({ detail: "division by zero", hint: null, transaction: "failed" })
    await store.executeQuery(tab, "SELECT 1/0")
    expect(tab.transaction.value).toBe("failed")
    expect(tab.queryError.value).toEqual({ detail: "division by zero", hint: null })

    store.setTabConnection(tab, "b")
    store.closeTab(tab)
    expect(tab.connectionId.value).toBe("a")
    expect(store.tabs.value).toContain(tab)
    expect(invoke).not.toHaveBeenCalledWith("close_session", { sessionId: tab.id })

    store.setTabConnection(tab, "b", true)
    expect(invoke).toHaveBeenCalledWith("close_session", { sessionId: tab.id })
    expect(tab.transaction.value).toBe("idle")
    await store.flushWorkspace()
  })

  it("begins and commits through the session, keeping results, then refreshes the schema", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    invoke.mockResolvedValueOnce(result("kept"))
    await store.executeQuery(tab, "SELECT 'kept'")
    invoke.mockResolvedValueOnce({ transaction: "active", notices: [] })
    await store.beginTransaction(tab)
    expect(invoke).toHaveBeenCalledWith("begin_transaction", {
      sessionId: tab.id,
      connection: expect.objectContaining({ host: "dev" }),
    })
    expect(tab.transaction.value).toBe("active")
    expect(tab.results.value?.rows).toEqual([["kept"]])
    invoke
      .mockResolvedValueOnce({ transaction: "idle", notices: [] })
      .mockResolvedValueOnce({ tables: [], search_path: [] })
    await store.endTransaction(tab, true)
    expect(invoke).toHaveBeenCalledWith("end_transaction", { sessionId: tab.id, commit: true })
    expect(invoke).toHaveBeenCalledWith("fetch_schema", expect.anything())
    expect(tab.transaction.value).toBe("idle")
    expect(tab.isBusy.value).toBe(false)
  })

  it("cancels only a running query", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    store.cancelQuery(tab)
    expect(invoke).not.toHaveBeenCalledWith("cancel_query", expect.anything())
    const running = deferred<QueryResult>()
    invoke.mockImplementationOnce(() => running.promise).mockResolvedValueOnce(undefined)
    const execution = store.executeQuery(tab, "SELECT pg_sleep(10)")
    store.cancelQuery(tab)
    expect(invoke).toHaveBeenCalledWith("cancel_query", { sessionId: tab.id })
    running.resolve(result("done"))
    await execution
  })

  it("tracks the status of the tab's last run", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const pending = deferred<unknown>()
    invoke.mockReturnValueOnce(pending.promise)
    const running = store.executeQuery(tab, "SELECT 1")
    expect(tab.lastRuns.value).toMatchObject([{ sql: "SELECT 1", status: "running" }])
    const id = tab.lastRuns.value[0].id
    pending.resolve({ columns: ["a"], rows: [["1"]], row_count: 1, elapsed_ms: 1, transaction: "idle", notices: [] })
    await running
    expect(tab.lastRuns.value).toEqual([{ id, sql: "SELECT 1", status: "succeeded" }])

    invoke.mockRejectedValueOnce({
      detail: "division by zero",
      hint: null,
      code: "22012",
      transaction: "idle",
      notices: [],
    })
    await store.executeQuery(tab, "SELECT 1/0")
    expect(tab.lastRuns.value).toMatchObject([{ sql: "SELECT 1/0", status: "failed", error: "division by zero" }])
    expect(tab.lastRuns.value[0].id).toBeGreaterThan(id)
    invoke.mockRejectedValueOnce({
      detail: "canceling statement",
      hint: null,
      code: "57014",
      transaction: "idle",
      notices: [],
    })
    await store.executeQuery(tab, "SELECT pg_sleep(10)")
    expect(tab.lastRuns.value[0].status).toBe("cancelled")
  })

  it("runs several statements in order and stops at the first that fails", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const ran = () =>
      invoke.mock.calls.filter(([command]) => command === "execute_query").map(([, params]) => params.sql)
    invoke.mockResolvedValueOnce(result("one")).mockResolvedValueOnce(result("two"))
    await store.executeQuery(tab, ["SELECT 1", "  ", "SELECT 2"])
    expect(ran()).toEqual(["SELECT 1", "SELECT 2"])
    expect(tab.results.value?.rows).toEqual([["two"]])
    expect(tab.lastRuns.value.map((run) => [run.sql, run.status])).toEqual([
      ["SELECT 1", "succeeded"],
      ["SELECT 2", "succeeded"],
    ])
    expect(tab.isExecuting.value).toBe(false)

    invoke.mockClear()
    invoke.mockResolvedValueOnce(result("a")).mockRejectedValueOnce({
      detail: "division by zero",
      hint: null,
      code: "22012",
      transaction: "idle",
      notices: [],
    })
    await store.executeQuery(tab, ["SELECT 'a'", "SELECT 1/0", "SELECT 'never'"])
    expect(ran()).toEqual(["SELECT 'a'", "SELECT 1/0"])
    expect(tab.queryError.value?.detail).toBe("division by zero")
    expect(tab.lastRuns.value.map((run) => [run.sql, run.status])).toEqual([
      ["SELECT 'a'", "succeeded"],
      ["SELECT 1/0", "failed"],
      ["SELECT 'never'", "skipped"],
    ])
  })

  it("stays busy between statements and stops the rest once cancelled", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const first = deferred<unknown>()
    invoke.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined)
    const execution = store.executeQuery(tab, ["SELECT 1", "SELECT 2"])
    expect(tab.lastRuns.value.map((run) => run.status)).toEqual(["running", "pending"])
    // Another run can't start in the middle of the batch
    await store.executeQuery(tab, "SELECT 'other'")
    store.cancelQuery(tab)
    // The cancel reached the server after the statement finished: the next one still doesn't start
    first.resolve(result("one"))
    await execution
    const ran = invoke.mock.calls.filter(([command]) => command === "execute_query").map(([, params]) => params.sql)
    expect(ran).toEqual(["SELECT 1"])
    expect(tab.lastRuns.value.map((run) => run.status)).toEqual(["succeeded", "skipped"])
    expect(tab.isBusy.value).toBe(false)

    invoke.mockResolvedValueOnce(result("again"))
    await store.executeQuery(tab, ["SELECT 3"])
    expect(tab.results.value?.rows).toEqual([["again"]])
  })

  it("logs commands in the tab's output and follows what the transaction does to their changes", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const output = () => tab.output.entries.value
    const last = () => output()[output().length - 1]
    const fates = () =>
      output()
        .filter((entry) => entry.fate)
        .map((entry) => [entry.command, entry.fate])
    const ran = (row_count: number, transaction: TxStatus, notices: unknown[] = []) => ({
      columns: [],
      rows: [],
      row_count,
      elapsed_ms: 1,
      transaction,
      notices,
    })

    invoke.mockResolvedValueOnce({
      columns: ["a"],
      rows: [["x"], ["y"]],
      row_count: 900,
      elapsed_ms: 3,
      transaction: "idle",
      notices: [],
    })
    await store.executeQuery(tab, "SELECT a FROM t")
    invoke.mockResolvedValueOnce({ transaction: "active", notices: [] })
    await store.beginTransaction(tab)
    const notice = { severity: "NOTICE", message: "hi", detail: null, hint: null }
    invoke.mockResolvedValueOnce(ran(42, "active", [notice]))
    await store.executeQuery(tab, "UPDATE t SET a = 1")
    expect(output()[0]).toMatchObject({ kind: "target", text: "Dev / app" })
    expect(
      output()
        .slice(1)
        .map((e) => [e.command, e.rowCount, e.shownRows, e.fate]),
    ).toEqual([
      ["SELECT", 900, 2, undefined],
      ["BEGIN", undefined, undefined, undefined],
      ["UPDATE", 42, undefined, "uncommitted"],
    ])
    expect(last().notices).toEqual([notice])

    // An error aborts the transaction, and a COMMIT of a failed block rolls it back
    invoke.mockRejectedValueOnce({
      detail: "division by zero",
      hint: null,
      code: "22012",
      transaction: "failed",
      notices: [],
    })
    await store.executeQuery(tab, "SELECT 1/0")
    expect(fates()).toEqual([["UPDATE", "aborted"]])
    expect(last().kind).toBe("event")
    invoke.mockResolvedValueOnce(ran(0, "idle"))
    await store.executeQuery(tab, "COMMIT")
    expect(fates()).toEqual([["UPDATE", "rolled back"]])

    invoke.mockResolvedValueOnce(ran(0, "active")).mockResolvedValueOnce(ran(3, "active"))
    await store.executeQuery(tab, "BEGIN")
    await store.executeQuery(tab, "DELETE FROM t WHERE a = 1")
    invoke
      .mockResolvedValueOnce({ transaction: "idle", notices: [] })
      .mockResolvedValueOnce({ tables: [], search_path: [] })
    await store.endTransaction(tab, true)
    expect(fates()).toEqual([
      ["UPDATE", "rolled back"],
      ["DELETE", "committed"],
    ])

    // Outside a transaction a change commits on its own and needs no mark
    invoke.mockResolvedValueOnce(ran(5, "idle"))
    await store.executeQuery(tab, "INSERT INTO t SELECT 1")
    expect(last()).toMatchObject({ command: "INSERT", rowCount: 5 })
    expect(last().fate).toBeUndefined()

    invoke.mockRejectedValueOnce({
      detail: "canceling statement due to user request",
      hint: null,
      code: "57014",
      transaction: "idle",
      notices: [],
    })
    await store.executeQuery(tab, "SELECT pg_sleep(10)")
    expect(last().error?.code).toBe("57014")

    // Switching targets closes the session, rolling back its open transaction
    invoke.mockResolvedValueOnce(ran(0, "active")).mockResolvedValueOnce(ran(1, "active"))
    await store.executeQuery(tab, "BEGIN")
    await store.executeQuery(tab, "INSERT INTO t VALUES (1)")
    store.setTabConnection(tab, "b", true)
    expect(fates().pop()).toEqual(["INSERT", "rolled back"])
    invoke.mockResolvedValueOnce(ran(1, "idle"))
    await store.executeQuery(tab, "SELECT 1")
    expect(
      output()
        .filter((entry) => entry.kind === "target")
        .map((entry) => entry.text),
    ).toEqual(["Dev / app", "Prod / app"])

    tab.output.clear()
    expect(output()).toEqual([])
    await store.flushWorkspace()
  })

  it("numbers tabs once so names never shift when other tabs close", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    store.openTab()
    store.openTab()
    expect(store.tabs.value.map((tab) => tab.number)).toEqual([1, 2, 3])
    store.closeTab(store.tabs.value[0])
    store.openTab()
    expect(store.tabs.value.map((tab) => tab.number)).toEqual([2, 3, 4])
    store.restoreTab(store.closedTabs.value[0].id)
    expect(store.activeTab.value?.number).toBe(1)
    await store.flushWorkspace()
    expect(disk).toMatchObject({ open: [{ number: 2 }, { number: 3 }, { number: 4 }, { number: 1 }] })
  })

  it("numbers drafts saved before tabs had numbers", async () => {
    disk = {
      version: 1,
      activeTabId: "x",
      open: [
        { id: "x", queryText: "", connectionId: null },
        { id: "y", number: 5, queryText: "", connectionId: null },
      ],
      closed: [{ id: "z", queryText: "", connectionId: null }],
    }
    const store = await importStore()
    await store.loadWorkspace()
    expect(store.tabs.value.map((tab) => tab.number)).toEqual([6, 5])
    expect(store.closedTabs.value[0].number).toBe(7)
    expect(store.closedTabs.value[0].savedQueryId).toBeNull()
  })

  it("keeps only the most recent closed tabs and can clear them", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    for (let i = 0; i < 25; i++) {
      store.openTab(`SELECT ${i}`)
      store.closeTab(store.activeTab.value!)
    }
    expect(store.closedTabs.value).toHaveLength(20)
    expect(store.closedTabs.value[0].queryText).toBe("SELECT 24")
    store.clearClosedTabs()
    await store.flushWorkspace()
    expect(disk).toMatchObject({ closed: [] })
  })

  it("keeps an edited draft in memory on save failure and retries without overwriting it", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const original = disk
    const tab = store.activeTab.value!
    writeFailed = true
    store.setQueryText(tab.id, "SELECT 'not lost'")
    expect(await store.flushWorkspace()).toBe(false)
    expect(store.hasUnsavedDrafts()).toBe(true)
    expect(store.saveError.value).toContain("Disk full")
    expect(disk).toBe(original)
    writeFailed = false
    expect(await store.flushWorkspace()).toBe(true)
    expect(store.saveError.value).toBe("")
    expect(disk).toMatchObject({ open: [{ queryText: "SELECT 'not lost'" }] })
  })

  it("retries a save that failed while another caller waited for it", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    // Only the first attempt fails, as with a transient error
    const fallback = invoke.getMockImplementation()!
    invoke.mockImplementationOnce(async () => {
      throw new Error("Busy")
    })
    invoke.mockImplementation(fallback)
    store.setQueryText(tab.id, "SELECT 'first'")
    const first = store.flushWorkspace()
    const second = store.flushWorkspace()
    expect(await first).toBe(false)
    expect(await second).toBe(true)
    expect(disk).toMatchObject({ open: [{ queryText: "SELECT 'first'" }] })
  })

  it("starts over from an invalid workspace after setting the file aside", async () => {
    disk = { version: 2, open: [{ id: "old", queryText: "keep this" }] }
    const store = await importStore()
    await store.loadWorkspace()
    expect(store.loadError.value).toContain("Invalid or unsupported")
    const fallback = invoke.getMockImplementation()!
    invoke.mockImplementation(async (command, params) => {
      if (command !== "set_aside_console_workspace") return fallback(command, params)
      disk = null
      return "/data/console-tabs-1.json.bak"
    })
    expect(await store.startOverWorkspace()).toBe("/data/console-tabs-1.json.bak")
    expect(store.loadError.value).toBe("")
    expect(store.tabs.value).toHaveLength(1)
  })

  it("does not replace an invalid workspace with a blank one", async () => {
    disk = { version: 2, open: [{ id: "old", queryText: "keep this" }] }
    const store = await importStore()
    await store.loadWorkspace()
    expect(store.loadError.value).toContain("Invalid or unsupported")
    expect(store.tabs.value).toEqual([])
    expect(await store.flushWorkspace()).toBe(true)
    expect(invoke).not.toHaveBeenCalledWith("save_console_workspace", expect.anything())
  })

  it("routes out-of-order query completions and keeps pending edits in the originating tab", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const first = store.activeTab.value!
    const nextA = deferred<QueryResult>()
    const nextB = deferred<QueryResult>()
    invoke.mockImplementationOnce(() => nextA.promise).mockImplementationOnce(() => nextB.promise)
    const runningA = store.executeQuery(first, "SELECT 'Dev'")
    store.openTab("SELECT 'Prod'", "b")
    const second = store.activeTab.value!
    const runningB = store.executeQuery(second)
    store.setTabConnection(first, "b")
    expect(first.connectionId.value).toBe("a")
    nextB.resolve(result("Prod"))
    await runningB
    expect(second.results.value?.rows).toEqual([["Prod"]])
    expect(first.isExecuting.value).toBe(true)
    nextA.resolve(result("Dev"))
    await runningA
    expect(store.activeTab.value).toBe(second)
    expect(first.results.value?.rows).toEqual([["Dev"]])
    expect(second.results.value?.rows).toEqual([["Prod"]])
    expect(invoke).toHaveBeenCalledWith("execute_query", {
      sessionId: first.id,
      connection: expect.objectContaining({ host: "dev", ssl: true }),
      sql: "SELECT 'Dev'",
    })
    expect(invoke).toHaveBeenCalledWith("execute_query", {
      sessionId: second.id,
      connection: expect.objectContaining({ host: "prod" }),
      sql: "SELECT 'Prod'",
    })
    expect(addHistoryQuery.mock.calls.map(([entry]) => entry.connectionName)).toEqual(["Dev", "Prod"])
    await nextTick()
    first.edits.pending.value = new Map([["0:0", "changed"]])
    store.selectTab(first.id)
    store.selectTab(second.id)
    expect(first.edits.pending.value.size).toBe(1)
    expect(second.edits.pending.value.size).toBe(0)
    store.setTabConnection(first, "b")
    expect(first.connectionId.value).toBe("a")
    store.setTabConnection(first, "b", true)
    expect(first.connectionId.value).toBe("b")
    expect(first.results.value).toBeNull()
    expect(first.edits.pending.value.size).toBe(0)
    await store.flushWorkspace()
  })

  it("keeps the draft but never falls back to the global connection after removal", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const first = store.activeTab.value!
    globalId.value = "b"
    connections.value = [target]
    await store.executeQuery(first, "SELECT 1")
    expect(first.connectionId.value).toBe("a")
    expect(first.connection.value).toBeNull()
    expect(first.queryText.value).toBe("SELECT 'old draft'")
    expect(first.queryError.value?.detail).toContain("Select a connection")
    expect(invoke).not.toHaveBeenCalledWith("execute_query", expect.anything())
  })
})

describe("kept results", () => {
  const rowsOf = (label: string) => ({
    columns: ["a"],
    column_meta: [{ name: "a", type_name: "text", source: null, read_only_reason: null }],
    tables: [],
    rows: [[label]],
    row_count: 1,
    elapsed_ms: 1,
    transaction: "idle",
    notices: [],
  })
  const command = {
    columns: [],
    column_meta: [],
    tables: [],
    rows: [],
    row_count: 3,
    elapsed_ms: 1,
    transaction: "idle",
    notices: [],
  }

  async function run(store: Awaited<ReturnType<typeof importStore>>, sql: string, response: unknown = rowsOf(sql)) {
    invoke.mockResolvedValueOnce(response)
    await store.executeQuery(store.activeTab.value!, sql)
  }

  it("keeps the most recent results and every pinned one, dropping older results without rows", async () => {
    const { MAX_RECENT_RESULTS } = await import("../../src/stores/consoleStore")
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const kept = () => tab.resultEntries.value.map((entry) => entry.sql)

    await run(store, "SELECT 0")
    store.setResultPinned(tab, tab.selectedResultId.value!, true)
    await run(store, "UPDATE t SET a = 1", command)
    // The newest result is kept even without rows, so the panel can show it
    expect(kept()).toEqual(["SELECT 0", "UPDATE t SET a = 1"])
    for (let i = 1; i <= MAX_RECENT_RESULTS + 2; i++) await run(store, `SELECT ${i}`)
    expect(kept()).toEqual(["SELECT 0", ...Array.from({ length: MAX_RECENT_RESULTS }, (_, i) => `SELECT ${i + 3}`)])
    expect(tab.results.value?.rows).toEqual([[`SELECT ${MAX_RECENT_RESULTS + 2}`]])

    // A run in progress or a failed one leaves the kept results alone
    invoke.mockRejectedValueOnce({ detail: "boom", hint: null, transaction: "idle", notices: [] })
    await store.executeQuery(tab, "SELECT boom")
    expect(tab.results.value).toBeNull()
    expect(tab.queryError.value?.detail).toBe("boom")
    expect(kept()).toHaveLength(MAX_RECENT_RESULTS + 1)

    const pinned = tab.resultEntries.value[0]
    store.selectResult(tab, pinned.id)
    expect(tab.results.value?.rows).toEqual([["SELECT 0"]])
    expect(tab.queryError.value).toBeNull()

    // Unpinning the shown result keeps it while it stays on screen
    store.setResultPinned(tab, pinned.id, false)
    expect(kept()[0]).toBe("SELECT 0")
    await run(store, "SELECT next")
    expect(kept()).not.toContain("SELECT 0")
  })

  it("doesn't let the newest result without rows push out one with rows", async () => {
    const { MAX_RECENT_RESULTS } = await import("../../src/stores/consoleStore")
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    for (let i = 1; i <= MAX_RECENT_RESULTS; i++) await run(store, `SELECT ${i}`)
    await run(store, "UPDATE t SET a = 1", command)
    expect(tab.resultEntries.value.map((entry) => entry.sql)).toEqual([
      ...Array.from({ length: MAX_RECENT_RESULTS }, (_, i) => `SELECT ${i + 1}`),
      "UPDATE t SET a = 1",
    ])
  })

  it("makes kept results read-only after a rollback", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    await run(store, "BEGIN", { ...command, transaction: "active" })
    await run(store, "SELECT 'inside'", { ...rowsOf("inside"), transaction: "active" })
    expect(tab.resultReadOnly.value).toBeNull()
    invoke.mockResolvedValueOnce({ transaction: "idle", notices: [] })
    await store.endTransaction(tab, false)
    expect(tab.results.value?.rows).toEqual([["inside"]])
    expect(tab.resultReadOnly.value).toContain("Read-only")
  })

  it("keeps an Analyze in the history as the statement it measured, not as a runnable EXPLAIN ANALYZE", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    const sql = "UPDATE t SET a = 1 WHERE id = 1"
    invoke.mockResolvedValueOnce(rowsOf("plan"))
    await store.executeQuery(tab, [sql], false, "analyze")
    expect(invoke).toHaveBeenCalledWith(
      "explain_analyze",
      expect.objectContaining({ sql: expect.stringContaining("ANALYZE") }),
    )
    expect(addHistoryQuery).toHaveBeenLastCalledWith(expect.objectContaining({ code: sql }))

    invoke.mockResolvedValueOnce(rowsOf("plan"))
    await store.executeQuery(tab, [sql], false, "plan")
    expect(addHistoryQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: expect.stringMatching(/^EXPLAIN \(/) }),
    )
  })

  it("lets only the newest result on the tab's target be edited", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    await run(store, "SELECT 'old'")
    const old = tab.selectedResultId.value!
    await run(store, "SELECT 'new'")
    const latest = tab.selectedResultId.value!
    expect(tab.resultReadOnly.value).toBeNull()
    expect(tab.edits.readOnlyReasons.value).toEqual([null])

    store.selectResult(tab, old)
    expect(tab.resultReadOnly.value).toContain("later statement")
    expect(tab.edits.readOnlyReasons.value).toEqual([tab.resultReadOnly.value])
    tab.edits.startEdit(0, 0)
    expect(tab.edits.editing.value).toBeNull()

    // Pending edits belong to the shown result, so moving away needs confirmation
    store.selectResult(tab, latest)
    await nextTick()
    tab.edits.setCell(0, 0, "changed")
    store.selectResult(tab, old)
    expect(tab.selectedResultId.value).toBe(latest)
    store.closeResult(tab, latest)
    expect(tab.resultEntries.value.map((entry) => entry.id)).toContain(latest)
    store.selectResult(tab, old, true)
    expect(tab.selectedResultId.value).toBe(old)
    expect(tab.edits.pending.value.size).toBe(0)

    // A new target keeps the results, read-only, and clears the area
    store.setTabDatabase(tab, "analytics")
    expect(tab.results.value).toBeNull()
    store.selectResult(tab, latest)
    expect(tab.resultReadOnly.value).toContain("another connection")
    await store.flushWorkspace()
  })

  it("closes a pinned result, falling back to the latest unpinned one when it was shown", async () => {
    const store = await importStore()
    await store.loadWorkspace()
    const tab = store.activeTab.value!
    await run(store, "SELECT 1")
    const recent = tab.selectedResultId.value!
    await run(store, "SELECT 2")
    const pinned = tab.selectedResultId.value!
    store.setResultPinned(tab, pinned, true)
    tab.resultView.value = "output"
    store.closeResult(tab, pinned)
    expect(tab.resultEntries.value.map((entry) => entry.id)).toEqual([recent])
    expect(tab.selectedResultId.value).toBe(recent)
    // Closing doesn't leave the output the user is reading
    expect(tab.resultView.value).toBe("output")
  })
})
