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
  tabs, closedTabs, activeTab, loadError, loadWorkspace, startOverWorkspace, flushWorkspace,
  openTab, selectTab, closeTab, restoreTab, clearClosedTabs, setTabConnection, setTabDatabase, setQueryText, setTabSavedQuery,
  resolveConnectTarget,
  executeQuery, beginTransaction, endTransaction, cancelQuery, loadCatalog, hasCellEdits, hasOpenTransaction,
  selectResult, closeResult,
} = useConsoleStore()
const { groupedConnections, colorOf } = useConnectionStore()
const connectionOptions = computed(() => [
  { value: "", label: "No connection" },
  ...Object.entries(groupedConnections.value).flatMap(
    ([group, entries]) => entries.map(conn => ({ value: conn.id, label: conn.name, group, color: colorOf(conn) })),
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
watch(() => [activeTab.value, activeTab.value?.params.value] as const, (current, previous) => {
  const [tab] = current
  if (tab) loadCatalog(tab, !previous || previous[0] === tab)
}, { immediate: true })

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

// Asks before `action` throws away the tab's pending cell edits and, when it ends the tab's session,
// its open transaction
function confirmDiscard(
  tab: ConsoleTab, action: string, endsSession: boolean, run: (confirmed: boolean) => void,
) {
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

const tabItems = computed(() => tabs.value.map((tab) => ({
  id: tab.id, tab, title: connectionName(tab),
  closable: true, closeDisabled: tab.isBusy.value, closeLabel: `Close query ${tab.number}`,
})))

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
  const run = () => confirmDiscard(tab, "Running a new query", false, (confirmed) => {
    void executeQuery(tab, queries, confirmed, explain)
  })
  // An Explain only runs a statement that is already an EXPLAIN ANALYZE. An Analyze rolls back what it
  // changed, but until then it locks and writes every row it touches, so it still asks.
  const runs = (sql: string) => explain !== "plan" || analyzedStatement(sql) !== null
  const verb = !confirmDestructive.value ? null
    : queries ? queries.filter(runs).map(destructiveStatement).find(Boolean) ?? null : destructiveStatement(tab.queryText.value)
  if (!verb) return run()
  const analyzing = explain === "analyze"
    ? " Analyze rolls it back afterwards, but it locks and rewrites those rows while it runs." : ""
  destructiveRun.value = verb === "TRUNCATE"
    ? { title: "Run TRUNCATE?", message: `TRUNCATE removes every row from the table.${analyzing}`, run }
    : {
        title: `${verb} without WHERE`,
        message: `This ${verb} has no WHERE clause and will affect every row in the table.${analyzing}`, run,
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
watch([activeTab, () => activeTab.value?.queryText.value], () => { formatError.value = "" })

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
    name, connectionName: conn ? connectionLabel(conn) : "No connection", database: tab.params.value?.database,
    date: new Date().toISOString().split("T")[0], code: tab.queryText.value,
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
    title: "EXPLAIN ANALYZE: runs the statement to measure its plan, then rolls back what it changed. Sequences still advance.",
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
    { label: "Explain", hint: "plans only", icon: EXPLAIN_MODES.plan.icon, disabled: busy, action: () => runExplain("plan") },
    { label: "Analyze", hint: "runs, then rolls back", icon: EXPLAIN_MODES.analyze.icon, disabled: busy, action: () => runExplain("analyze") },
    { label: "BUFFERS", hint: "with Analyze", checked: explain.value.buffers, separated: true, action: toggle("buffers") },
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
const tabColor = (tab: ConsoleTab) => (tab.connection.value ? colorOf(tab.connection.value) : "#4b5563")

function connectionName(tab: ConsoleTab) {
  const conn = tab.connection.value
  if (conn) return `${connectionLabel(conn)} / ${tab.params.value!.database}`
  return tab.connectionId.value ? "Connection removed" : "No connection"
}
</script>

<template>
  <div ref="consoleRoot" w-full h-full flex flex-col bg-gray-950 font-sans text-gray-300 relative>
    <div v-if="loadError" flex flex-col items-start gap-3 p-4>
      <p text-red-400>Could not load console drafts: {{ loadError }}</p>
      <p v-if="startOverError" text-red-400 text-sm>{{ startOverError }}</p>
      <div flex gap-2>
        <Button variant="secondary" @click="loadWorkspace">Retry</Button>
        <Button
          variant="danger" title="Moves the unreadable file aside, next to the new one, and opens an empty console"
          @click="startOver"
        >Start Over</Button>
      </div>
    </div>

    <template v-else-if="activeTab">
      <p v-if="setAsideAt" px-4 py-2 text-xs text-amber-400 border-b border-gray-800 shrink-0>
        The unreadable console drafts were kept at {{ setAsideAt }}.
      </p>
      <!-- Tabs -->
      <div flex items-center gap-1 px-2 border-b border-gray-800 bg-gray="900/40" shrink-0>
        <Tabs
          class="flex-1" label="Console tabs" :items="tabItems" :active="activeTab.id"
          @select="(id) => selectTab(String(id))" @close="requestCloseById"
        >
          <template #tab="{ item: { tab } }">
            <span w-2 h-2 rounded-full shrink-0 :style="{ background: tabColor(tab) }" />
            Query {{ tab.number }}
            <span
              v-if="hasOpenTransaction(tab)"
              text="[10px]" font-semibold
              :class="tab.transaction.value === 'failed' ? 'text-red-400' : 'text-amber-400'"
              title="Open transaction"
            >TX</span>
            <span v-if="tab.isExecuting.value" i-lucide-loader-circle animate-spin text-gray-400 />
          </template>
          <template #end>
            <Button size="sm" icon="i-lucide-plus" title="New tab" aria-label="New tab" ml-1 @click="openTab()" />
          </template>
        </Tabs>
        <Button
          v-if="closedTabs.length" size="sm" icon="i-lucide-history" title="Closed tabs" aria-label="Closed tabs"
          @click="openClosedMenu"
        />
      </div>

      <!-- Toolbar -->
      <div h-12 flex items-center gap-3 px-4 border-b border-gray-800 shrink-0>
        <Button
          icon="i-lucide-play" variant="primary"
          :disabled="activeTab.isBusy.value"
          @click="requestExecute(activeTab.id, editorRef?.getQueriesToRun())"
        >{{ activeTab.isExecuting.value ? "Running..." : "Execute" }}</Button>
        <!-- Split button: the left part repeats the last mode, the arrow opens the modes and options -->
        <div ref="explainGroup" flex items-center shrink-0>
          <Button
            size="sm" class="!rounded-r-none" :icon="EXPLAIN_MODES[lastExplain].icon" :disabled="activeTab.isBusy.value"
            :title="`${EXPLAIN_MODES[lastExplain].title} (Ctrl + Shift + Enter)`"
            @click="runExplain(lastExplain)"
          >{{ EXPLAIN_MODES[lastExplain].label }}</Button>
          <Button
            size="sm" class="!rounded-l-none !px-1 border-l border-gray-800" icon="i-lucide-chevron-down"
            title="Explain options" aria-label="Explain options" aria-haspopup="menu"
            @click="openExplainMenu"
          />
        </div>
        <Button
          v-if="activeTab.isExecuting.value" size="sm" variant="danger" icon="i-lucide-square"
          title="Cancel the running query" @click="cancelQuery(activeTab)"
        >Cancel</Button>
        <span v-else text-xs text-gray-600 shrink-0>Ctrl + Enter</span>
        <div flex-1 min-w-0 flex justify-end>
          <span v-if="formatError" text-xs text-red-400 truncate :title="formatError">{{ formatError }}</span>
        </div>
        <div v-if="activeTab.connection.value" flex items-center gap-1.5 shrink-0>
          <Button
            v-if="!hasOpenTransaction(activeTab)" size="sm" variant="secondary" icon="i-lucide-git-branch-plus"
            title="Begin a transaction: statements stay uncommitted until you commit or roll back"
            :disabled="activeTab.isBusy.value" @click="beginTransaction(activeTab)"
          >Begin</Button>
          <template v-else>
            <span
              v-if="activeTab.transaction.value === 'active'"
              px-1.5 pt-0.5 rounded text="[10px]" bg-amber-500="/10" text-amber-400 border border-amber-500="/30"
              title="Statements run inside a transaction until you commit or roll it back"
            >IN TRANSACTION</span>
            <span
              v-else
              px-1.5 pt-0.5 rounded text="[10px]" bg-red-500="/10" text-red-400 border border-red-500="/30"
              title="A statement failed inside the transaction; only a rollback is possible"
            >TRANSACTION FAILED</span>
            <Button
              v-if="activeTab.transaction.value === 'active'" size="sm" variant="primary" icon="i-lucide-check"
              :disabled="activeTab.isBusy.value" @click="endTransaction(activeTab, true)"
            >Commit</Button>
            <Button
              size="sm" variant="danger" icon="i-lucide-undo-2"
              :disabled="activeTab.isBusy.value" @click="endTransaction(activeTab, false)"
            >Rollback</Button>
          </template>
        </div>
        <span
          v-if="activeTab.connectionId.value && !activeTab.connection.value"
          flex items-center gap-1.5 text-xs text-amber-400 shrink-0
        >
          <span i-lucide-triangle-alert />
          Connection removed
        </span>
        <div flex items-center gap-1.5 shrink-0>
          <Select
            :key="activeTab.id"
            aria-label="Connection for this tab"
            compact
            :model-value="activeTab.connection.value?.id ?? ''"
            :options="connectionOptions"
            :disabled="activeTab.isBusy.value"
            @update:model-value="changeConnection($event, activeTab)"
          />
          <template v-if="activeTab.params.value">
            <span text-xs text-gray-600>/</span>
            <Select
              :key="`${activeTab.id}-database`"
              aria-label="Database for this tab"
              compact
              :model-value="activeTab.params.value.database"
              :options="databaseOptions"
              :disabled="activeTab.isBusy.value"
              @update:model-value="changeDatabase($event, activeTab)"
            />
          </template>
        </div>
        <div flex items-center text-gray-400>
          <Button icon="i-lucide-pencil-ruler" variant="secondary" title="Format SQL" @click="onFormatQuery(activeTab.id)" />
          <Button icon="i-lucide-bookmark" variant="secondary" title="Save to Collection" @click="activeTab && openSaveModal(activeTab)" />
        </div>
      </div>

      <div ref="editorTop" />
      <QueryEditor
        ref="editorRef"
        :tab-id="activeTab.id" :tab-ids="tabIds" :model-value="activeTab.queryText.value"
        :schema="activeTab.schema.value" :height="editorHeight"
        :ex-commands="exCommands" :runs="activeTab.lastRuns.value"
        @update:model-value="setQueryText" @execute="requestExecute" @format-query="onFormatQuery"
        @explain="(id, queries) => requestExecute(id, queries, lastExplain)"
      />
      <div h-1 shrink-0 bg-gray-800 hover:bg-emerald-500 transition-colors cursor-row-resize @mousedown.prevent="startDrag" />
      <ConsoleTabResults
        :key="activeTab.id" :tab="activeTab"
        @append-sql="(sql) => editorRef?.appendText(sql)"
        @select-result="(id) => requestSelectResult(activeTab!, id)"
        @close-result="(id) => requestCloseResult(activeTab!, id)"
      />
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
        <Button variant="danger" @click="discardAction?.run(); discardAction = null">Discard and Continue</Button>
      </template>
    </Modal>

    <Modal :open="Boolean(destructiveRun)" :title="destructiveRun?.title" @close="destructiveRun = null">
      <p text-sm text-gray-400>{{ destructiveRun?.message }}</p>
      <template #footer>
        <Button variant="secondary" @click="destructiveRun = null">Cancel</Button>
        <Button variant="danger" @click="destructiveRun?.run(); destructiveRun = null">Run Anyway</Button>
      </template>
    </Modal>

    <Modal :open="Boolean(tabToSave)" title="Save to Collection" @close="tabToSave = null">
      <div flex flex-col gap-4 text-sm text-gray-400>
        <div flex flex-col gap-2>
          Save As
          <Select
            :model-value="saveTarget" :options="saveTargetOptions" aria-label="Save as"
            @update:model-value="selectSaveTarget"
          />
        </div>
        <label flex flex-col gap-2>
          Query Name
          <input
            v-model="saveName" type="text" placeholder="e.g. All users"
            bg-transparent border border-gray-800 rounded px-3 py-2 text-gray-200
            @keyup.enter="saveToCollection()"
          />
        </label>
        <p v-if="overwritten && !savesAsNew" text-xs text-gray-500>
          Replaces the saved SQL, connection and database of
          <span font-semibold text-gray-300>{{ overwritten.name }}</span>.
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
