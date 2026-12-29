<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted, onBeforeUnmount } from "vue"
import Button from "../components/Button.vue"
import Select from "../components/Select.vue"
import Modal from "../components/Modal.vue"
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu.vue"
import Tabs from "../components/Tabs.vue"
import QueryEditor, { type ConsoleExCommand } from "../components/console/QueryEditor.vue"
import ConsoleTabResults from "../components/console/ConsoleTabResults.vue"
import { useQueryStore } from "../stores/queryStore"
import { useConnectionStore } from "../stores/connectionStore"
import { useConsoleStore, type ConsoleTab, type ExplainMode } from "../stores/consoleStore"
import { connectionLabel } from "../helpers/connectionHelpers"
import { useSettingsStore } from "../stores/settingsStore"
import { destructiveStatement } from "../sql/completion"
import { analyzedStatement } from "../sql/explain/rewrite"

const {
  tabs,
  closedTabs,
  activeTab,
  loadError,
  saveError,
  loadWorkspace,
  startOverWorkspace,
  flushWorkspace,
  openTab,
  selectTab,
  closeTab,
  restoreTab,
  clearClosedTabs,
  setTabConnection,
  setTabDatabase,
  setQueryText,
  setTabSavedQuery,
  resolveConnectTarget,
  executeQuery,
  beginTransaction,
  endTransaction,
  cancelQuery,
  loadCatalog,
  hasCellEdits,
  hasOpenTransaction,
  selectResult,
  closeResult,
} = useConsoleStore()
const { groupedConnections, colorOf } = useConnectionStore()
const connectionOptions = computed(() => [
  { value: "", label: "No connection" },
  ...Object.entries(groupedConnections.value).flatMap(([group, entries]) =>
    entries.map((conn) => ({ value: conn.id, label: conn.name, group, color: colorOf(conn) })),
  ),
])
const { savedQueries, loadQueries, addQuery, updateQuery, formatQuery } = useQueryStore()
const tabIds = computed(() => tabs.value.map((tab) => tab.id))

const databaseOptions = computed(() => {
  const tab = activeTab.value
  const current = tab?.params.value?.database
  if (!tab || !current) return []
  // Until the list loads (or if it failed) the current database is still shown
  const names = tab.databases.value.includes(current) ? tab.databases.value : [current, ...tab.databases.value]
  return names.map((name) => ({ value: name, label: name }))
})

// The schema is read again on opening the console and when a tab changes target, so changes made
// elsewhere show up; moving between tabs reuses what was already read
watch(
  () => [activeTab.value, activeTab.value?.params.value] as const,
  (current, previous) => {
    const [tab] = current
    if (tab) loadCatalog(tab, !previous || previous[0] === tab)
  },
  { immediate: true },
)

const setAsideAt = ref("")
const startOverError = ref("")
async function startOver() {
  startOverError.value = ""
  try {
    setAsideAt.value = await startOverWorkspace()
  } catch (error) {
    startOverError.value = String(error)
  }
}

const editorHeight = ref(300)
const editorRef = ref<InstanceType<typeof QueryEditor> | null>(null)
const consoleRoot = ref<HTMLElement | null>(null)
const editorTop = ref<HTMLElement | null>(null)
const isDragging = ref(false)

// Splits the space below the toolbars evenly between the editor and the results
function onResize() {
  if (!consoleRoot.value || !editorTop.value) return
  const top = editorTop.value.getBoundingClientRect().top
  editorHeight.value = Math.round((consoleRoot.value.getBoundingClientRect().bottom - top) / 2)
}

// The editor only renders once the workspace has loaded
watch(() => Boolean(activeTab.value), onResize, { flush: "post" })

onMounted(() => {
  void loadWorkspace()
  onResize()
  window.addEventListener("resize", onResize)
})

onBeforeUnmount(() => {
  window.removeEventListener("resize", onResize)
  if (isDragging.value) stopDrag()
  void flushWorkspace()
})

function startDrag() {
  isDragging.value = true
  document.addEventListener("mousemove", onDrag)
  document.addEventListener("mouseup", stopDrag)
  document.body.style.userSelect = "none"
  document.body.style.cursor = "row-resize"
}

function onDrag(e: MouseEvent) {
  if (!isDragging.value || !consoleRoot.value || !editorTop.value) return
  const top = editorTop.value.getBoundingClientRect().top
  const maxHeight = consoleRoot.value.getBoundingClientRect().bottom - top - 100
  editorHeight.value = Math.max(100, Math.min(maxHeight, e.clientY - top))
}

function stopDrag() {
  isDragging.value = false
  document.removeEventListener("mousemove", onDrag)
  document.removeEventListener("mouseup", stopDrag)
  document.body.style.userSelect = ""
  document.body.style.cursor = ""
}

// Modal actions capture the original tab, never the tab selected at confirmation time.
const discardAction = shallowRef<{ message: string; run: () => void } | null>(null)
const destructiveRun = shallowRef<{ title: string; message: string; run: () => void } | null>(null)
const { confirmDestructive, explain, updateExplain } = useSettingsStore()

function acceptDiscard() {
  discardAction.value?.run()
  discardAction.value = null
}

function acceptDestructiveRun() {
  destructiveRun.value?.run()
  destructiveRun.value = null
}

// Asks before `action` throws away the tab's pending cell edits and, when it ends the tab's session,
// its open transaction
function confirmDiscard(tab: ConsoleTab, action: string, endsSession: boolean, run: (confirmed: boolean) => void) {
  const lost = [
    hasCellEdits(tab) && "pending cell edits",
    endsSession && hasOpenTransaction(tab) && "open transaction (rolling back its uncommitted changes)",
  ].filter(Boolean)
  if (!lost.length) return run(false)
  discardAction.value = { message: `${action} discards this tab's ${lost.join(" and its ")}.`, run: () => run(true) }
}

function requestClose(tab: ConsoleTab) {
  confirmDiscard(tab, "Closing this tab", true, (confirmed) => closeTab(tab, confirmed))
}

function requestSelectResult(tab: ConsoleTab, id: number | null) {
  if (id === tab.selectedResultId.value) return selectResult(tab, id)
  confirmDiscard(tab, "Switching results", false, (confirmed) => selectResult(tab, id, confirmed))
}

function requestCloseResult(tab: ConsoleTab, id: number) {
  if (id !== tab.selectedResultId.value) return closeResult(tab, id)
  confirmDiscard(tab, "Closing this result", false, (confirmed) => closeResult(tab, id, confirmed))
}

const tabItems = computed(() =>
  tabs.value.map((tab) => ({
    id: tab.id,
    tab,
    title: connectionName(tab),
    closable: true,
    closeDisabled: tab.isBusy.value,
    closeLabel: `Close query ${tab.number}`,
  })),
)

function requestCloseById(id: string | number) {
  const tab = tabs.value.find((entry) => entry.id === id)
  if (tab) requestClose(tab)
}

function changeConnection(value: string | number, tab: ConsoleTab) {
  const id = String(value) || null
  if (id === tab.connectionId.value) return
  confirmDiscard(tab, "Changing the connection", true, (confirmed) => setTabConnection(tab, id, confirmed))
}

function changeDatabase(value: string | number, tab: ConsoleTab) {
  const database = String(value)
  if (database === tab.params.value?.database) return
  confirmDiscard(tab, "Changing the database", true, (confirmed) => setTabDatabase(tab, database, confirmed))
}

const BUSY_MESSAGE = "This tab is busy, try again once it finishes"

function connectFromVim(id: string, target: string) {
  const tab = tabs.value.find((entry) => entry.id === id)
  if (!tab) return
  const resolved = resolveConnectTarget(tab, target)
  if ("error" in resolved) return resolved.error
  if (tab.isBusy.value) return BUSY_MESSAGE
  if (resolved.connectionId === tab.connectionId.value && resolved.database === tab.params.value?.database) {
    return `Already on ${connectionName(tab)}`
  }
  confirmDiscard(tab, "Changing the connection", true, (confirmed) => {
    setTabConnection(tab, resolved.connectionId, confirmed)
    setTabDatabase(tab, resolved.database, confirmed)
  })
}

function transactionFromVim(id: string, action: "begin" | "commit" | "rollback") {
  const tab = tabs.value.find((entry) => entry.id === id)
  if (!tab) return
  if (!tab.connection.value) return "Select a connection for this tab first"
  if (tab.isBusy.value) return BUSY_MESSAGE
  if (action === "begin") {
    if (hasOpenTransaction(tab)) return "A transaction is already open"
    void beginTransaction(tab)
    return
  }
  if (!hasOpenTransaction(tab)) return "No transaction is open"
  if (action === "commit" && tab.transaction.value === "failed") {
    return "The transaction has failed and can only be rolled back"
  }
  void endTransaction(tab, action === "commit")
}

const exCommands: ConsoleExCommand[] = [
  { name: "connect", prefix: "conn", run: connectFromVim },
  { name: "begin", prefix: "beg", run: (id) => transactionFromVim(id, "begin") },
  { name: "commit", prefix: "comm", run: (id) => transactionFromVim(id, "commit") },
  { name: "rollback", prefix: "roll", run: (id) => transactionFromVim(id, "rollback") },
]

// Runs `queries` in order, or the whole editor text without them. With `explain`, shows their plans:
// only for the statements the editor picked, as the whole text isn't one statement to explain.
function requestExecute(id: string, queries?: string[], explain?: ExplainMode) {
  const tab = tabs.value.find((entry) => entry.id === id)
  if (!tab || tab.isBusy.value || queries?.length === 0 || (explain && !queries)) return
  const run = () =>
    confirmDiscard(tab, "Running a new query", false, (confirmed) => {
      void executeQuery(tab, queries, confirmed, explain)
    })
  // An Explain only runs a statement that is already an EXPLAIN ANALYZE. An Analyze rolls back what it
  // changed, but until then it locks and writes every row it touches, so it still asks.
  const runs = (sql: string) => explain !== "plan" || analyzedStatement(sql) !== null
  const verb = !confirmDestructive.value
    ? null
    : queries
      ? (queries.filter(runs).map(destructiveStatement).find(Boolean) ?? null)
      : destructiveStatement(tab.queryText.value)
  if (!verb) return run()
  const analyzing =
    explain === "analyze"
      ? " Analyze rolls it back afterwards, but it locks and rewrites those rows while it runs."
      : ""
  destructiveRun.value =
    verb === "TRUNCATE"
      ? { title: "Run TRUNCATE?", message: `TRUNCATE removes every row from the table.${analyzing}`, run }
      : {
          title: `${verb} without WHERE`,
          message: `This ${verb} has no WHERE clause and will affect every row in the table.${analyzing}`,
          run,
        }
}

const formatError = ref("")
async function onFormatQuery(id: string) {
  const tab = tabs.value.find((entry) => entry.id === id)
  if (!tab) return
  const text = tab.queryText.value
  formatError.value = ""
  try {
    const formatted = await formatQuery(text)
    if (tab.queryText.value === text) setQueryText(id, formatted)
  } catch (error) {
    formatError.value = String(error)
  }
}

// A format error describes the text it failed on, so it goes away once that text changes
watch([activeTab, () => activeTab.value?.queryText.value], () => {
  formatError.value = ""
})

const tabToSave = shallowRef<ConsoleTab | null>(null)
const saveName = ref("")
// The Collection entry to overwrite, or "new" to add one
const saveTarget = ref<number | "new">("new")
const collectionError = ref("")

const saveTargetOptions = computed(() => [
  { value: "new", label: "New query" },
  ...savedQueries.value.map((query) => ({ value: query.id, label: query.name, group: "Overwrite a saved query:" })),
])
const overwritten = computed(() => savedQueries.value.find((query) => query.id === saveTarget.value))
// A new name for a picked entry more likely means a new query than a rename, so saving it adds one
// unless Overwrite is chosen explicitly
const savesAsNew = computed(() => !overwritten.value || saveName.value.trim() !== overwritten.value.name)

async function openSaveModal(tab: ConsoleTab) {
  collectionError.value = ""
  await loadQueries()
  // The tab's entry may have been deleted since it was opened or saved
  const linked = savedQueries.value.find((query) => query.id === tab.savedQueryId.value)
  saveTarget.value = linked?.id ?? "new"
  saveName.value = linked?.name ?? ""
  tabToSave.value = tab
}

function selectSaveTarget(value: string | number) {
  saveTarget.value = value === "new" ? "new" : Number(value)
  if (overwritten.value) saveName.value = overwritten.value.name
}

async function saveToCollection(asNew = savesAsNew.value) {
  const tab = tabToSave.value
  const name = saveName.value.trim()
  if (!tab || !name) return
  const conn = tab.connection.value
  const query = {
    name,
    connectionName: conn ? connectionLabel(conn) : "No connection",
    database: tab.params.value?.database,
    date: new Date().toISOString().split("T")[0],
    code: tab.queryText.value,
  }
  collectionError.value = ""
  try {
    const target = asNew ? undefined : overwritten.value?.id
    if (target === undefined) setTabSavedQuery(tab, await addQuery(query))
    else {
      await updateQuery(target, query)
      setTabSavedQuery(tab, target)
    }
    tabToSave.value = null
    saveName.value = ""
  } catch (error) {
    collectionError.value = String(error)
  }
}

// The split button repeats the last Explain or Analyze; its menu picks one and sets the options
const lastExplain = ref<ExplainMode>("plan")
const explainMenu = ref<{ x: number; y: number } | null>(null)
const explainGroup = ref<HTMLElement | null>(null)

const EXPLAIN_MODES: Record<ExplainMode, { label: string; icon: string; title: string }> = {
  plan: {
    label: "Explain",
    icon: "i-lucide-list-tree",
    title: "Show the plan of the statement under the cursor, or of the selected ones, without running them",
  },
  analyze: {
    label: "Analyze",
    icon: "i-lucide-gauge",
    title:
      "EXPLAIN ANALYZE: runs the statement to measure its plan, then rolls back what it changed. Sequences still advance.",
  },
}

function runExplain(mode: ExplainMode) {
  if (!activeTab.value) return
  lastExplain.value = mode
  requestExecute(activeTab.value.id, editorRef.value?.getQueriesToRun(), mode)
}

function openExplainMenu() {
  const rect = explainGroup.value?.getBoundingClientRect()
  if (rect) explainMenu.value = { x: rect.left, y: rect.bottom + 4 }
}

const explainMenuItems = computed<ContextMenuItem[]>(() => {
  const busy = activeTab.value?.isBusy.value ?? true
  const toggle = (key: "buffers" | "verbose" | "settings") => () => updateExplain({ [key]: !explain.value[key] })
  return [
    {
      label: "Explain",
      hint: "plans only",
      icon: EXPLAIN_MODES.plan.icon,
      disabled: busy,
      action: () => runExplain("plan"),
    },
    {
      label: "Analyze",
      hint: "runs, then rolls back",
      icon: EXPLAIN_MODES.analyze.icon,
      disabled: busy,
      action: () => runExplain("analyze"),
    },
    {
      label: "BUFFERS",
      hint: "with Analyze",
      checked: explain.value.buffers,
      separated: true,
      action: toggle("buffers"),
    },
    { label: "VERBOSE", hint: "output columns", checked: explain.value.verbose, action: toggle("verbose") },
    { label: "SETTINGS", hint: "PostgreSQL 12+", checked: explain.value.settings, action: toggle("settings") },
  ]
})

const closedMenu = ref<{ x: number; y: number } | null>(null)

function openClosedMenu(e: MouseEvent) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  closedMenu.value = { x: rect.left, y: rect.bottom + 4 }
}

const closedMenuItems = computed<ContextMenuItem[]>(() => [
  ...closedTabs.value.map((draft) => ({
    label: `Query ${draft.number} · ${draft.queryText.trim().split("\n", 1)[0].slice(0, 40) || "Empty query"}`,
    icon: "i-lucide-file-code",
    action: () => restoreTab(draft.id),
  })),
  { label: "Clear closed tabs", icon: "i-lucide-trash-2", action: clearClosedTabs },
])

// Tabs without a live connection get a neutral dot
const tabColor = (tab: ConsoleTab) => (tab.connection.value ? colorOf(tab.connection.value) : "rgb(var(--pf-dim))")

// Changes made inside the open transaction, as the output logged them
const uncommittedCount = computed(
  () => activeTab.value?.output.entries.value.filter((entry) => entry.fate === "uncommitted").length ?? 0,
)

// How the tab's last run went, shown over the editor
const lastRunStatus = computed(() => {
  const runs = activeTab.value?.lastRuns.value ?? []
  if (!runs.length) return null
  const has = (status: string) => runs.some((run) => run.status === status)
  if (has("running") || has("pending")) return { text: "running", class: "text-pf-muted" }
  if (has("failed")) return { text: "✕ failed", class: "text-red-400" }
  if (has("cancelled")) return { text: "⊘ cancelled", class: "text-amber-400" }
  return { text: runs.length === 1 ? "✓ ran" : `✓ ran ${runs.length} statements`, class: "text-emerald-400" }
})

function connectionName(tab: ConsoleTab) {
  const conn = tab.connection.value
  if (conn) return `${connectionLabel(conn)} / ${tab.params.value!.database}`
  return tab.connectionId.value ? "Connection removed" : "No connection"
}
</script>

<template>
  <div class="text-[12.5px]" ref="consoleRoot" w-full h-full flex flex-col bg-pf-bg font-sans text-pf-text relative>
    <div v-if="loadError" flex flex-col items-start gap-3 p-4>
      <p text-red-400>Could not load console drafts: {{ loadError }}</p>
      <p v-if="startOverError" text-red-400 text-sm>{{ startOverError }}</p>
      <div flex gap-2>
        <Button variant="secondary" @click="loadWorkspace">Retry</Button>
        <Button
          variant="danger"
          title="Moves the unreadable file aside, next to the new one, and opens an empty console"
          @click="startOver"
          >Start Over</Button
        >
      </div>
    </div>

    <template v-else-if="activeTab">
      <p class="text-[11.5px]" v-if="setAsideAt" px-4 py-2 text-amber-400 border-b border-solid border-pf-line shrink-0>
        The unreadable console drafts were kept at {{ setAsideAt }}.
      </p>
      <!-- Tabs: the bottom line runs under the tabs, the active one covers it -->
      <div class="h-[42px]" relative flex items-end gap-0.5 px-3 bg-pf-chrome shrink-0>
        <div absolute inset-x-0 bottom-0 h-px bg-pf-line />
        <Tabs
          class="flex-1"
          label="Console tabs"
          :items="tabItems"
          :active="activeTab.id"
          @select="(id) => selectTab(String(id))"
          @close="requestCloseById"
        >
          <template #tab="{ item: { tab } }">
            <span class="w-[7px] h-[7px]" rounded-full shrink-0 :style="{ background: tabColor(tab) }" />
            Query {{ tab.number }}
            <span
              class="px-[5px] text-[10px] leading-[14px]"
              v-if="hasOpenTransaction(tab)"
              py-px
              rounded
              font-semibold
              :class="
                tab.transaction.value === 'failed' ? 'bg-red-400/12 text-red-400' : 'bg-amber-400/12 text-amber-400'
              "
              title="Open transaction"
              >TX</span
            >
            <span
              class="text-[13px]"
              v-if="tab.isExecuting.value"
              i-lucide-loader-circle
              animate-spin
              text-emerald-400
            />
          </template>
          <template #end>
            <button
              type="button"
              title="New tab"
              aria-label="New tab"
              class="icon-button icon-button--small mb-[3px]"
              ml-1
              shrink-0
              @click="openTab()"
            >
              <span class="text-[15px]" i-lucide-plus />
            </button>
          </template>
        </Tabs>
        <button
          class="text-[11.5px]"
          v-if="closedTabs.length"
          type="button"
          title="Closed tabs"
          aria-label="Closed tabs"
          aria-haspopup="menu"
          relative
          h-7
          mb-1.5
          px-2
          flex
          items-center
          gap-1.5
          shrink-0
          rounded-md
          text-pf-label
          bg-transparent
          hover:bg-pf-hover
          hover:text-pf-text
          cursor-pointer
          transition-colors
          @click="openClosedMenu"
        >
          <span class="text-[15px]" i-lucide-rotate-ccw />
          {{ closedTabs.length }} closed
        </button>
      </div>

      <!-- Toolbar -->
      <div flex flex-wrap items-center gap-2.5 px-4 py-2.5 bg-pf-surface border-b border-solid border-pf-line shrink-0>
        <button
          v-if="!activeTab.isExecuting.value"
          type="button"
          class="run-button"
          :disabled="activeTab.isBusy.value"
          title="Run the statement under the cursor, or the selection (Ctrl + Enter)"
          @click="requestExecute(activeTab.id, editorRef?.getQueriesToRun())"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="6 3 20 12 6 21 6 3" />
          </svg>
          Run
        </button>
        <button
          v-else
          type="button"
          class="run-button run-button--cancel"
          title="Cancel the running query"
          @click="cancelQuery(activeTab)"
        >
          <span class="text-[13px]" i-lucide-square />
          Cancel
        </button>
        <!-- Split button: the left part repeats the last mode, the arrow opens the modes and options -->
        <div
          class="rounded-[7px]"
          ref="explainGroup"
          flex
          h-8
          shrink-0
          border
          border-solid
          border-pf-edge
          overflow-hidden
        >
          <button
            type="button"
            class="split-part px-[11px] gap-[7px]"
            text-pf-text
            :disabled="activeTab.isBusy.value"
            :title="`${EXPLAIN_MODES[lastExplain].title} (Ctrl + Shift + Enter)`"
            @click="runExplain(lastExplain)"
          >
            <span class="text-[15px]" :class="EXPLAIN_MODES[lastExplain].icon" />
            {{ EXPLAIN_MODES[lastExplain].label }}
          </button>
          <button
            type="button"
            class="split-part split-part--menu"
            w-7
            justify-center
            text-pf-muted
            title="Explain options"
            aria-label="Explain options"
            aria-haspopup="menu"
            @click="openExplainMenu"
          >
            <span class="text-[13px]" i-lucide-chevron-down />
          </button>
        </div>

        <div w-px h-5 mx-0.5 bg-pf-divider shrink-0 />

        <div
          class="target-pill rounded-[7px]"
          flex
          items-center
          h-8
          pl-1
          pr-0.5
          shrink-0
          border
          border-solid
          border-pf-edge
          bg-pf-bg
          title="Connection and database for this tab"
        >
          <Select
            :key="activeTab.id"
            aria-label="Connection for this tab"
            compact
            ghost
            :no-chevron="Boolean(activeTab.params.value)"
            :model-value="activeTab.connection.value?.id ?? ''"
            :options="connectionOptions"
            :disabled="activeTab.isBusy.value"
            @update:model-value="changeConnection($event, activeTab)"
          />
          <template v-if="activeTab.params.value">
            <span text-pf-dim>/</span>
            <Select
              :key="`${activeTab.id}-database`"
              class="target-database"
              aria-label="Database for this tab"
              compact
              ghost
              :model-value="activeTab.params.value.database"
              :options="databaseOptions"
              :disabled="activeTab.isBusy.value"
              @update:model-value="changeDatabase($event, activeTab)"
            />
          </template>
        </div>
        <span
          class="text-[11.5px]"
          v-if="activeTab.connectionId.value && !activeTab.connection.value"
          flex
          items-center
          gap-1.5
          text-amber-400
          shrink-0
        >
          <span i-lucide-triangle-alert />
          Connection removed
        </span>

        <div flex-1 min-w-0 flex justify-end>
          <span class="text-[11.5px]" v-if="formatError" text-red-400 truncate :title="formatError">{{
            formatError
          }}</span>
        </div>

        <template v-if="activeTab.connection.value">
          <button
            v-if="!hasOpenTransaction(activeTab)"
            type="button"
            class="outline-button"
            title="Begin a transaction: statements stay uncommitted until you commit or roll back"
            :disabled="activeTab.isBusy.value"
            @click="beginTransaction(activeTab)"
          >
            <span class="text-[14px]" i-lucide-git-branch-plus />
            Begin
          </button>
          <div
            class="rounded-[7px]"
            v-else
            flex
            items-center
            gap-2
            h-8
            pl-2.5
            pr-1
            shrink-0
            border
            border-solid
            :class="
              activeTab.transaction.value === 'active'
                ? 'border-amber-400/28 bg-amber-400/6'
                : 'border-red-400/28 bg-red-400/6'
            "
            :title="
              activeTab.transaction.value === 'active'
                ? 'Statements run inside a transaction until you commit or roll it back'
                : 'A statement failed inside the transaction; only a rollback is possible'
            "
          >
            <span
              w-1.5
              h-1.5
              rounded-full
              shrink-0
              :class="activeTab.transaction.value === 'active' ? 'bg-amber-400' : 'bg-red-400'"
            />
            <span
              class="text-[11px] tracking-[0.04em]"
              font-semibold
              whitespace-nowrap
              :class="activeTab.transaction.value === 'active' ? 'text-amber-400' : 'text-red-400'"
              >{{ activeTab.transaction.value === "active" ? "IN TRANSACTION" : "TRANSACTION FAILED" }}</span
            >
            <span
              class="text-[11px]"
              v-if="uncommittedCount"
              whitespace-nowrap
              :class="activeTab.transaction.value === 'active' ? 'text-[#B4A77A]' : 'text-[#C09090]'"
              :title="`${uncommittedCount} ${uncommittedCount === 1 ? 'statement' : 'statements'} changed data inside this transaction`"
              >{{ uncommittedCount }}
              {{ activeTab.transaction.value === "active" ? "uncommitted" : "lost on rollback" }}</span
            >
            <button
              v-if="activeTab.transaction.value === 'active'"
              type="button"
              class="tx-button tx-button--commit"
              ml-1
              :disabled="activeTab.isBusy.value"
              @click="endTransaction(activeTab, true)"
            >
              <span class="text-[12px]" i-lucide-check />
              Commit
            </button>
            <button
              type="button"
              class="tx-button tx-button--rollback"
              :class="activeTab.transaction.value === 'active' ? '' : 'ml-1'"
              :disabled="activeTab.isBusy.value"
              @click="endTransaction(activeTab, false)"
            >
              <span class="text-[12px]" i-lucide-undo-2 />
              Rollback
            </button>
          </div>
        </template>

        <div flex gap-0.5 shrink-0>
          <button
            type="button"
            class="icon-button"
            title="Format SQL"
            aria-label="Format SQL"
            @click="onFormatQuery(activeTab.id)"
          >
            <span class="text-[15px]" i-lucide-align-left />
          </button>
          <button
            type="button"
            class="icon-button"
            title="Save to Collection"
            aria-label="Save to Collection"
            @click="activeTab && openSaveModal(activeTab)"
          >
            <span class="text-[15px]" i-lucide-bookmark />
          </button>
        </div>
      </div>

      <div ref="editorTop" />
      <QueryEditor
        ref="editorRef"
        :tab-id="activeTab.id"
        :tab-ids="tabIds"
        :model-value="activeTab.queryText.value"
        :schema="activeTab.schema.value"
        :height="editorHeight"
        :ex-commands="exCommands"
        :runs="activeTab.lastRuns.value"
        @update:model-value="setQueryText"
        @execute="requestExecute"
        @format-query="onFormatQuery"
        @explain="(id, queries) => requestExecute(id, queries, lastExplain)"
      >
        <template #overlay>
          <div class="text-[11px]" v-if="lastRunStatus || uncommittedCount" flex items-center gap-1.5 text-pf-label>
            <span v-if="lastRunStatus" :class="lastRunStatus.class">{{ lastRunStatus.text }}</span>
            <span v-if="lastRunStatus && uncommittedCount">·</span>
            <span
              v-if="uncommittedCount"
              :class="activeTab.transaction.value === 'failed' ? 'text-red-400' : 'text-amber-400'"
              >● {{ activeTab.transaction.value === "failed" ? "aborted" : "uncommitted" }}</span
            >
          </div>
        </template>
        <template #divider>
          <div
            relative
            h-px
            shrink-0
            bg-pf-line
            hover:bg-emerald-400
            transition-colors
            cursor-row-resize
            :class="isDragging ? '!bg-emerald-400' : ''"
            @mousedown.prevent="startDrag"
          >
            <div absolute inset-x-0 top--1 h-1.5 z-2 />
          </div>
        </template>
      </QueryEditor>
      <ConsoleTabResults
        :key="activeTab.id"
        :tab="activeTab"
        @append-sql="(sql) => editorRef?.appendText(sql)"
        @select-result="(id) => requestSelectResult(activeTab!, id)"
        @close-result="(id) => requestCloseResult(activeTab!, id)"
      />
      <footer
        class="text-[11px]"
        h-7
        shrink-0
        flex
        items-center
        gap-4
        px-4
        border-t
        border-solid
        border-pf-line
        bg-pf-chrome
        text-pf-label
        whitespace-nowrap
        overflow-hidden
      >
        <template v-if="activeTab.connection.value && activeTab.params.value">
          <span flex items-center gap-1.5 min-w-0>
            <span w-1.5 h-1.5 rounded-full shrink-0 :style="{ background: tabColor(activeTab) }" />
            <span truncate>{{ connectionLabel(activeTab.connection.value) }}</span>
          </span>
          <span truncate>{{ activeTab.params.value.host }}:{{ activeTab.params.value.port }}</span>
          <span class="gap-[5px]" flex items-center shrink-0>
            <span
              class="text-[12px]"
              :class="activeTab.connection.value.ssl ? 'i-lucide-lock' : 'i-lucide-lock-open'"
            />
            {{ activeTab.connection.value.ssl ? "TLS" : "No TLS" }}
          </span>
        </template>
        <span v-else>No connection for this tab</span>
        <div flex-1 />
        <span shrink-0 title="Every tab runs its statements in a session of its own">Session per tab</span>
        <span v-if="saveError" shrink-0 text-red-400 truncate :title="saveError">Drafts not saved</span>
        <span v-else shrink-0 title="Tabs and their SQL are saved as you type">Drafts autosaved</span>
      </footer>
    </template>

    <ContextMenu
      v-if="explainMenu"
      :x="explainMenu.x"
      :y="explainMenu.y"
      :items="explainMenuItems"
      @close="explainMenu = null"
    />
    <ContextMenu
      v-if="closedMenu"
      :x="closedMenu.x"
      :y="closedMenu.y"
      :items="closedMenuItems"
      @close="closedMenu = null"
    />

    <Modal :open="Boolean(discardAction)" title="Discard changes?" @close="discardAction = null">
      <p text-sm text-gray-400>{{ discardAction?.message }}</p>
      <template #footer>
        <Button variant="secondary" @click="discardAction = null">Cancel</Button>
        <Button variant="danger" @click="acceptDiscard">Discard and Continue</Button>
      </template>
    </Modal>

    <Modal :open="Boolean(destructiveRun)" :title="destructiveRun?.title" @close="destructiveRun = null">
      <p text-sm text-gray-400>{{ destructiveRun?.message }}</p>
      <template #footer>
        <Button variant="secondary" @click="destructiveRun = null">Cancel</Button>
        <Button variant="danger" @click="acceptDestructiveRun">Run Anyway</Button>
      </template>
    </Modal>

    <Modal :open="Boolean(tabToSave)" title="Save to Collection" @close="tabToSave = null">
      <div flex flex-col gap-4 text-sm text-gray-400>
        <div flex flex-col gap-2>
          Save As
          <Select
            :model-value="saveTarget"
            :options="saveTargetOptions"
            aria-label="Save as"
            @update:model-value="selectSaveTarget"
          />
        </div>
        <label flex flex-col gap-2>
          Query Name
          <input
            v-model="saveName"
            type="text"
            placeholder="e.g. All users"
            bg-transparent
            border
            border-gray-800
            rounded
            px-3
            py-2
            text-gray-200
            @keyup.enter="saveToCollection()"
          />
        </label>
        <p v-if="overwritten && !savesAsNew" text-xs text-gray-500>
          Replaces the saved SQL, connection and database of
          <span font-semibold text-gray-300>{{ overwritten.name }}</span
          >.
        </p>
        <p v-else-if="overwritten" text-xs text-gray-500>
          The name changed, so Save adds a new query. Overwrite renames
          <span font-semibold text-gray-300>{{ overwritten.name }}</span> and replaces its SQL, connection and database.
        </p>
      </div>
      <p v-if="collectionError" text-red-400 text-sm mt-2>{{ collectionError }}</p>
      <template #footer>
        <Button variant="secondary" @click="tabToSave = null">Cancel</Button>
        <template v-if="overwritten && !savesAsNew">
          <Button variant="secondary" @click="saveToCollection(true)">Save as New</Button>
          <Button variant="primary" @click="saveToCollection(false)">Overwrite</Button>
        </template>
        <template v-else>
          <Button v-if="overwritten" variant="danger" @click="saveToCollection(false)">Overwrite</Button>
          <Button variant="primary" @click="saveToCollection(true)">Save</Button>
        </template>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.run-button {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 12px 0 10px;
  border: none;
  border-radius: 7px;
  background: rgb(var(--pf-accent) / 0.1);
  color: rgb(var(--pf-accent-bright));
  font: inherit;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease;
}

.run-button:hover:not(:disabled) {
  background: rgb(var(--pf-accent) / 0.2);
}

.run-button--cancel {
  background: rgba(248, 113, 113, 0.1);
  color: #f87171;
}

.run-button--cancel:hover:not(:disabled) {
  background: rgba(248, 113, 113, 0.2);
}

.split-part {
  display: flex;
  align-items: center;
  border: none;
  background: rgb(var(--pf-raised));
  font: inherit;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.split-part--menu {
  border-left: 1px solid rgb(var(--pf-edge));
}

.split-part:hover:not(:disabled) {
  background: rgb(var(--pf-hover));
  color: rgb(var(--pf-strong));
}

.outline-button {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 11px;
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 7px;
  background: transparent;
  color: rgb(var(--pf-text));
  font: inherit;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}

.outline-button:hover:not(:disabled) {
  background: rgb(var(--pf-hover));
  border-color: rgb(var(--pf-edge-strong));
}

.tx-button {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 9px;
  border-width: 1px;
  border-style: solid;
  border-radius: 5px;
  background: transparent;
  color: rgb(var(--pf-strong));
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease;
}

.tx-button:hover:not(:disabled) {
  background: rgb(var(--pf-overlay) / 0.05);
}

.tx-button--commit {
  border-color: transparent;
  background: rgb(var(--pf-accent) / 0.1);
  color: rgb(var(--pf-accent-bright));
}

.tx-button--commit:hover:not(:disabled) {
  background: rgb(var(--pf-accent) / 0.2);
}

.tx-button--rollback {
  border-color: transparent;
  background: rgba(248, 113, 113, 0.1);
  color: #f87171;
}

.tx-button--rollback:hover:not(:disabled) {
  background: rgba(248, 113, 113, 0.2);
}

.icon-button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: rgb(var(--pf-muted));
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.icon-button--small {
  width: 28px;
  height: 28px;
  border-radius: 6px;
}

.icon-button:hover {
  background: rgb(var(--pf-hover));
  color: rgb(var(--pf-strong));
}

.run-button:disabled,
.split-part:disabled,
.outline-button:disabled,
.tx-button:disabled {
  opacity: 0.45;
  cursor: default;
}

.target-pill :deep(.select-trigger) {
  padding: 0 6px;
  height: 28px;
  color: rgb(var(--pf-strong));
}

.target-pill :deep(.target-database .select-trigger) {
  color: rgb(var(--pf-soft));
}

.target-pill :deep(.select-dropdown) {
  top: calc(100% + 6px);
}
</style>
