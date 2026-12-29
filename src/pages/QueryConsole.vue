<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted, onBeforeUnmount, onActivated, onDeactivated } from "vue"
import Button from "../components/Button.vue"
import Select from "../components/Select.vue"
import Modal from "../components/Modal.vue"
import FormInput from "../components/FormInput.vue"
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu.vue"
import Tabs from "../components/Tabs.vue"
import QueryEditor, { type ConsoleExCommand } from "../components/console/QueryEditor.vue"
import ResultsPanel from "../components/console/ResultsPanel.vue"
import TransactionControls from "../components/console/TransactionControls.vue"
import { useQueryStore } from "../stores/queryStore"
import { useConnectionStore } from "../stores/connectionStore"
import { useConsoleStore, type Tab, type ExplainMode } from "../stores/consoleStore"
import { connectionLabel } from "../helpers/connectionHelpers"
import { toAppError } from "../helpers/errorHelpers"
import { useSettingsStore } from "../stores/settingsStore"
import { destructiveStatement } from "../sql/completion"
import { analyzedStatement } from "../sql/explain/rewrite"

const {
  tabs,
  closedTabs,
  activeTab,
  findTab,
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

// The schema is read again when the console first opens and when a tab changes target, so changes made
// elsewhere show up; moving between tabs, or leaving the kept-alive page and coming back, reuses what was read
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
    startOverError.value = toAppError(error).detail
  }
}

const editorHeight = ref(300)
const editorRef = ref<InstanceType<typeof QueryEditor> | null>(null)
const consoleRoot = ref<HTMLElement | null>(null)
const editorTop = ref<HTMLElement | null>(null)
const isDragging = ref(false)

// A split measured while the kept-alive page is hidden would come out empty, so it waits until the page shows
let splitStale = false

// Splits the space below the toolbars evenly between the editor and the results
function onResize() {
  const root = consoleRoot.value
  splitStale = !root?.isConnected || !editorTop.value
  if (!root || !editorTop.value || splitStale) return
  const top = editorTop.value.getBoundingClientRect().top
  editorHeight.value = Math.round((root.getBoundingClientRect().bottom - top) / 2)
}

// The editor only renders once the workspace has loaded
watch(() => Boolean(activeTab.value), onResize, { flush: "post" })

onMounted(() => {
  void loadWorkspace()
  onResize()
  window.addEventListener("resize", onResize)
})

onActivated(() => {
  if (splitStale) onResize()
})

// Leaving the page saves the drafts, as unmounting did before the page was kept alive
onDeactivated(() => {
  if (isDragging.value) stopDrag()
  void flushWorkspace()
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
function confirmDiscard(tab: Tab, action: string, endsSession: boolean, run: (confirmed: boolean) => void) {
  const lost = [
    hasCellEdits(tab) && "pending cell edits",
    endsSession && hasOpenTransaction(tab) && "open transaction (rolling back its uncommitted changes)",
  ].filter(Boolean)
  if (!lost.length) return run(false)
  discardAction.value = { message: `${action} discards this tab's ${lost.join(" and its ")}.`, run: () => run(true) }
}

function requestClose(tab: Tab) {
  confirmDiscard(tab, "Closing this tab", true, (confirmed) => closeTab(tab, confirmed))
}

function requestSelectResult(tab: Tab, id: number | null) {
  if (id === tab.selectedResultId.value) return selectResult(tab, id)
  confirmDiscard(tab, "Switching results", false, (confirmed) => selectResult(tab, id, confirmed))
}

function requestCloseResult(tab: Tab, id: number) {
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
  const tab = findTab(String(id))
  if (tab) requestClose(tab)
}

function changeConnection(value: string | number, tab: Tab) {
  const id = String(value) || null
  if (id === tab.connectionId.value) return
  confirmDiscard(tab, "Changing the connection", true, (confirmed) => setTabConnection(tab, id, confirmed))
}

function changeDatabase(value: string | number, tab: Tab) {
  const database = String(value)
  if (database === tab.params.value?.database) return
  confirmDiscard(tab, "Changing the database", true, (confirmed) => setTabDatabase(tab, database, confirmed))
}

const BUSY_MESSAGE = "This tab is busy, try again once it finishes"

function connectFromVim(id: string, target: string) {
  const tab = findTab(id)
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
  const tab = findTab(id)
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

// Like the Explain button, it becomes the mode Ctrl+Shift+Enter repeats
function explainFromVim(id: string, queries: string[], mode: ExplainMode) {
  const tab = findTab(id)
  if (!tab) return
  if (tab.isBusy.value) return BUSY_MESSAGE
  if (!queries.length) return "No statement to explain"
  lastExplain.value = mode
  requestExecute(id, queries, mode)
}

const vimHelpOpen = ref(false)

function closeVimHelp() {
  vimHelpOpen.value = false
  editorRef.value?.focus()
}

// The editor keeps focus while the help shows, so Escape is caught before vim gets it
function closeVimHelpOnEscape(event: KeyboardEvent) {
  if (event.key !== "Escape") return
  event.stopPropagation()
  event.preventDefault()
  closeVimHelp()
}

watch(vimHelpOpen, (open) => {
  if (open) document.addEventListener("keydown", closeVimHelpOnEscape, true)
  else document.removeEventListener("keydown", closeVimHelpOnEscape, true)
})
onBeforeUnmount(() => document.removeEventListener("keydown", closeVimHelpOnEscape, true))

const exCommands: ConsoleExCommand[] = [
  {
    name: "connect",
    prefix: "conn",
    args: "<connection>[/<database>]",
    description: "Switch this tab to a connection, a database on it, or a database on the current server",
    run: connectFromVim,
  },
  {
    name: "explain",
    prefix: "exp",
    description: "Show the plan of the selected statements, or of the one under the cursor, without running them",
    run: (id, _, statements) => explainFromVim(id, statements(), "plan"),
  },
  {
    name: "analyse",
    prefix: "ana",
    aliases: ["analyze"],
    description:
      "EXPLAIN ANALYZE the selected statements, or the one under the cursor, then roll back what they changed",
    run: (id, _, statements) => explainFromVim(id, statements(), "analyze"),
  },
  {
    name: "begin",
    prefix: "beg",
    description: "Open a transaction",
    run: (id) => transactionFromVim(id, "begin"),
  },
  {
    name: "commit",
    prefix: "comm",
    description: "Commit the open transaction",
    run: (id) => transactionFromVim(id, "commit"),
  },
  {
    name: "rollback",
    prefix: "roll",
    description: "Roll back the open transaction",
    run: (id) => transactionFromVim(id, "rollback"),
  },
  {
    name: "help",
    prefix: "h",
    description: "List these commands",
    run: () => {
      vimHelpOpen.value = true
      return undefined
    },
  },
]

// Runs `queries` in order, or the whole editor text without them. With `explain`, shows their plans:
// only for the statements the editor picked, as the whole text isn't one statement to explain.
function requestExecute(id: string, queries?: string[], explain?: ExplainMode) {
  const tab = findTab(id)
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
  const tab = findTab(id)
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

const tabToSave = shallowRef<Tab | null>(null)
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

async function openSaveModal(tab: Tab) {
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
const explainMenu = ref<HTMLElement | null>(null)
const explainGroup = ref<HTMLElement | null>(null)

const EXPLAIN_MODES: Record<ExplainMode, { label: string; icon: string; hint: string; title: string }> = {
  plan: {
    label: "Explain",
    icon: "i-lucide-list-tree",
    hint: "plans only",
    title: "Show the plan of the statement under the cursor, or of the selected ones, without running them",
  },
  analyze: {
    label: "Analyze",
    icon: "i-lucide-gauge",
    hint: "runs, then rolls back",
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
  explainMenu.value = explainGroup.value
}

const explainMenuItems = computed<ContextMenuItem[]>(() => {
  const busy = activeTab.value?.isBusy.value ?? true
  const toggle = (key: "buffers" | "verbose" | "settings") => () => updateExplain({ [key]: !explain.value[key] })
  const modes = (Object.keys(EXPLAIN_MODES) as ExplainMode[]).map((mode) => {
    const { label, hint, icon } = EXPLAIN_MODES[mode]
    return { label, hint, icon, disabled: busy, action: () => runExplain(mode) }
  })
  return [
    ...modes,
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

const closedMenu = ref<HTMLElement | null>(null)

function openClosedMenu(e: MouseEvent) {
  closedMenu.value = e.currentTarget as HTMLElement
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
const tabColor = (tab: Tab) => colorOf(tab.connection.value)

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
  if (has("failed")) return { text: "✕ failed", class: "text-danger-400" }
  if (has("cancelled")) return { text: "⊘ cancelled", class: "text-warn-400" }
  return { text: runs.length === 1 ? "✓ ran" : `✓ ran ${runs.length} statements`, class: "text-pf-accent-bright" }
})

// The split button's halves: the group around them draws the border and the radius
const SPLIT_PART =
  "flex items-center bg-pf-raised cursor-pointer transition-colors enabled:hover:bg-pf-hover enabled:hover:text-pf-strong disabled:opacity-45 disabled:cursor-not-allowed"

function connectionName(tab: Tab) {
  return tab.target.value ?? (tab.connectionId.value ? "Connection removed" : "No connection")
}
</script>

<template>
  <div ref="consoleRoot" w-full h-full flex flex-col bg-pf-bg font-sans text-pf-text relative>
    <div v-if="loadError" flex flex-col items-start gap-3 p-4>
      <p text-danger-400>Could not load console drafts: {{ loadError }}</p>
      <p v-if="startOverError" text-danger-400 text-sm>{{ startOverError }}</p>
      <div flex gap-2 text-sm font-medium>
        <Button variant="ghost" @click="loadWorkspace">Retry</Button>
        <Button
          variant="solid"
          danger
          title="Moves the unreadable file aside, next to the new one, and opens an empty console"
          @click="startOver"
          >Start Over</Button
        >
      </div>
    </div>

    <template v-else-if="activeTab">
      <p class="text-compact" v-if="setAsideAt" px-4 py-2 text-warn-400 border-b border-pf-line shrink-0>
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
              class="px-[5px] text-tiny leading-[14px]"
              v-if="hasOpenTransaction(tab)"
              py-px
              rounded
              font-semibold
              :class="
                tab.transaction.value === 'failed' ? 'bg-danger-400/12 text-danger-400' : 'bg-warn-400/12 text-warn-400'
              "
              title="Open transaction"
              >TX</span
            >
            <span
              class="text-medium"
              v-if="tab.isExecuting.value"
              i-lucide-loader-circle
              animate-spin
              text-pf-accent-bright
            />
          </template>
          <template #end>
            <Button
              class="mb-[3px]"
              variant="ghost"
              size="28"
              icon="i-lucide-plus"
              title="New tab"
              aria-label="New tab"
              ml-1
              @click="openTab()"
            />
          </template>
        </Tabs>
        <Button
          class="text-compact"
          v-if="closedTabs.length"
          variant="ghost"
          size="28"
          icon="i-lucide-rotate-ccw"
          title="Closed tabs"
          aria-label="Closed tabs"
          aria-haspopup="menu"
          relative
          mb-1.5
          @click="openClosedMenu"
        >
          {{ closedTabs.length }} closed
        </Button>
      </div>

      <!-- Toolbar -->
      <div flex flex-wrap items-center gap-2.5 px-4 py-2.5 bg-pf-surface border-b border-pf-line shrink-0>
        <Button
          v-if="!activeTab.isExecuting.value"
          variant="solid"
          size="32"
          :disabled="activeTab.isBusy.value"
          title="Run the statement under the cursor, or the selection (Ctrl + Enter)"
          @click="requestExecute(activeTab.id, editorRef?.getQueriesToRun())"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="6 3 20 12 6 21 6 3" />
          </svg>
          Run
        </Button>
        <Button
          v-else
          variant="solid"
          danger
          size="32"
          title="Cancel the running query"
          @click="cancelQuery(activeTab)"
        >
          <span class="text-medium" i-lucide-square />
          Cancel
        </Button>
        <!-- Split button: the left part repeats the last mode, the arrow opens the modes and options -->
        <div class="rounded-[7px]" ref="explainGroup" flex h-8 shrink-0 border border-pf-edge overflow-hidden>
          <button
            type="button"
            class="px-[11px] gap-[7px]"
            :class="SPLIT_PART"
            text-pf-text
            :disabled="activeTab.isBusy.value"
            :title="`${EXPLAIN_MODES[lastExplain].title} (Ctrl + Shift + Enter)`"
            @click="runExplain(lastExplain)"
          >
            <span class="text-subtitle" :class="EXPLAIN_MODES[lastExplain].icon" />
            {{ EXPLAIN_MODES[lastExplain].label }}
          </button>
          <button
            type="button"
            :class="SPLIT_PART"
            w-7
            justify-center
            border-l
            border-pf-edge
            text-pf-muted
            title="Explain options"
            aria-label="Explain options"
            aria-haspopup="menu"
            @click="openExplainMenu"
          >
            <span class="text-medium" i-lucide-chevron-down />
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
          border-pf-edge
          bg-pf-bg
          title="Connection and database for this tab"
        >
          <Select
            :key="activeTab.id"
            aria-label="Connection for this tab"
            variant="inline"
            :offset="6"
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
              aria-label="Database for this tab"
              variant="inline"
              muted
              :offset="6"
              :model-value="activeTab.params.value.database"
              :options="databaseOptions"
              :disabled="activeTab.isBusy.value"
              @update:model-value="changeDatabase($event, activeTab)"
            />
          </template>
        </div>
        <span
          class="text-compact"
          v-if="activeTab.connectionId.value && !activeTab.connection.value"
          flex
          items-center
          gap-1.5
          text-warn-400
          shrink-0
        >
          <span i-lucide-triangle-alert />
          Connection removed
        </span>

        <div flex-1 min-w-0 flex justify-end>
          <span class="text-compact" v-if="formatError" text-danger-400 truncate :title="formatError">{{
            formatError
          }}</span>
        </div>

        <TransactionControls v-if="activeTab.connection.value" :tab="activeTab" :uncommitted-count="uncommittedCount" />

        <div flex gap-0.5 shrink-0>
          <Button
            variant="ghost"
            size="32"
            icon="i-lucide-align-left"
            title="Format SQL"
            aria-label="Format SQL"
            @click="onFormatQuery(activeTab.id)"
          />
          <Button
            variant="ghost"
            size="32"
            icon="i-lucide-bookmark"
            title="Save to Collection"
            aria-label="Save to Collection"
            @click="openSaveModal(activeTab)"
          />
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
          <div class="text-small" v-if="lastRunStatus || uncommittedCount" flex items-center gap-1.5 text-pf-label>
            <span v-if="lastRunStatus" :class="lastRunStatus.class">{{ lastRunStatus.text }}</span>
            <span v-if="lastRunStatus && uncommittedCount">·</span>
            <span
              v-if="uncommittedCount"
              :class="activeTab.transaction.value === 'failed' ? 'text-danger-400' : 'text-warn-400'"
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
            hover:bg-pf-accent-bright
            transition-colors
            cursor-row-resize
            :class="isDragging ? '!bg-pf-accent-bright' : ''"
            @mousedown.prevent="startDrag"
          >
            <div absolute inset-x-0 top--1 h-1.5 z-2 />
          </div>
        </template>
      </QueryEditor>
      <ResultsPanel
        :key="activeTab.id"
        :tab="activeTab"
        @append-sql="(sql) => editorRef?.appendText(sql)"
        @select-result="(id) => requestSelectResult(activeTab!, id)"
        @close-result="(id) => requestCloseResult(activeTab!, id)"
      />
      <footer
        class="text-small"
        h-7
        shrink-0
        flex
        items-center
        gap-4
        px-4
        border-t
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
            <span class="text-ui" :class="activeTab.connection.value.ssl ? 'i-lucide-lock' : 'i-lucide-lock-open'" />
            {{ activeTab.connection.value.ssl ? "TLS" : "No TLS" }}
          </span>
        </template>
        <span v-else>No connection for this tab</span>
        <div flex-1 />
        <span shrink-0 title="Every tab runs its statements in a session of its own">Session per tab</span>
        <span v-if="saveError" shrink-0 text-danger-400 truncate :title="saveError">Drafts not saved</span>
        <span v-else shrink-0 title="Tabs and their SQL are saved as you type">Drafts autosaved</span>
      </footer>
    </template>

    <ContextMenu v-if="explainMenu" :anchor="explainMenu" :items="explainMenuItems" @close="explainMenu = null" />
    <ContextMenu v-if="closedMenu" :anchor="closedMenu" :items="closedMenuItems" @close="closedMenu = null" />

    <Modal :open="Boolean(discardAction)" title="Discard changes?" @close="discardAction = null">
      <p text-sm text-pf-muted>{{ discardAction?.message }}</p>
      <template #footer>
        <Button variant="ghost" @click="discardAction = null">Cancel</Button>
        <Button variant="solid" danger @click="acceptDiscard">Discard and Continue</Button>
      </template>
    </Modal>

    <Modal :open="Boolean(destructiveRun)" :title="destructiveRun?.title" @close="destructiveRun = null">
      <p text-sm text-pf-muted>{{ destructiveRun?.message }}</p>
      <template #footer>
        <Button variant="ghost" @click="destructiveRun = null">Cancel</Button>
        <Button variant="solid" danger @click="acceptDestructiveRun">Run Anyway</Button>
      </template>
    </Modal>

    <Modal :open="Boolean(tabToSave)" title="Save to Collection" @close="tabToSave = null">
      <div flex flex-col gap-4 text-sm text-pf-muted>
        <div flex flex-col gap-2>
          Save As
          <Select
            :model-value="saveTarget"
            :options="saveTargetOptions"
            aria-label="Save as"
            @update:model-value="selectSaveTarget"
          />
        </div>
        <FormInput
          v-model="saveName"
          label="Query Name"
          placeholder="e.g. All users"
          @keyup.enter="saveToCollection()"
        />
        <p v-if="overwritten && !savesAsNew" text-xs text-pf-faint>
          Replaces the saved SQL, connection and database of
          <span font-semibold text-pf-text>{{ overwritten.name }}</span
          >.
        </p>
        <p v-else-if="overwritten" text-xs text-pf-faint>
          The name changed, so Save adds a new query. Overwrite renames
          <span font-semibold text-pf-text>{{ overwritten.name }}</span> and replaces its SQL, connection and database.
        </p>
      </div>
      <p v-if="collectionError" text-danger-400 text-sm mt-2>{{ collectionError }}</p>
      <template #footer>
        <Button variant="ghost" @click="tabToSave = null">Cancel</Button>
        <template v-if="overwritten && !savesAsNew">
          <Button variant="ghost" @click="saveToCollection(true)">Save as New</Button>
          <Button variant="solid" @click="saveToCollection(false)">Overwrite</Button>
        </template>
        <template v-else>
          <Button v-if="overwritten" variant="solid" danger @click="saveToCollection(false)">Overwrite</Button>
          <Button variant="solid" @click="saveToCollection(true)">Save</Button>
        </template>
      </template>
    </Modal>

    <Modal :open="vimHelpOpen" title="Vim commands" wide @close="closeVimHelp">
      <dl flex flex-col gap-3 text-sm>
        <div v-for="command in exCommands" :key="command.name" flex gap-4>
          <dt w-64 shrink-0 font-mono text-pf-strong>
            :{{ command.prefix
            }}<span v-if="command.prefix !== command.name" text-pf-faint
              >[{{ command.name.slice(command.prefix.length) }}]</span
            ><template v-if="command.args"> {{ command.args }}</template
            ><span v-for="alias in command.aliases" :key="alias" text-pf-faint>, :{{ alias }}</span>
          </dt>
          <dd text-pf-muted>{{ command.description }}</dd>
        </div>
      </dl>
      <p mt-5 text-xs text-pf-faint>
        From visual mode, <span font-mono>:'&lt;,'&gt;explain</span> covers every statement the selection touches; a
        range like <span font-mono>:%explain</span> works too. Vim's own commands such as <span font-mono>:s</span>,
        <span font-mono>:g</span> and <span font-mono>:sort</span> keep working.
      </p>
    </Modal>
  </div>
</template>
