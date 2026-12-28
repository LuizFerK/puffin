<script setup lang="ts">
import { computed, ref } from "vue"
import type { QueryResult, PgError } from "../../types"
import { MAX_RECENT_RESULTS, type ResultEntry } from "../../stores/consoleStore"
import { formatTime } from "../../helpers/dateHelpers"
import Button from "../Button.vue"
import ContextMenu, { type ContextMenuItem } from "../ContextMenu.vue"
import Tabs, { type TabItem } from "../Tabs.vue"
import ResultsHeaderCopyToClipboard from "./ResultsHeaderCopyToClipboard.vue"
import ResultsHeaderPendingEdits from "./ResultsHeaderPendingEdits.vue"

export type ResultView = "results" | "output"

const props = defineProps<{
  results: QueryResult | null
  error: PgError | null
  isExecuting: boolean
  view: ResultView
  // Commands logged in the output
  outputCount: number
  // Every result the tab keeps, oldest first
  entries: ResultEntry[]
  selected: ResultEntry | null
  readOnlyReason: string | null
}>()

const emit = defineEmits<{
  "update:view": [view: ResultView]
  "clear-output": []
  select: [id: number | null]
  pin: [id: number, pinned: boolean]
  close: [id: number]
}>()

const pinned = computed(() => props.entries.filter((entry) => entry.pinned))
const recent = computed(() => props.entries.filter((entry) => !entry.pinned))

// The Results tab shows whatever isn't pinned: the latest run, or an older one picked from the history
function openRecentTab() {
  if (props.selected?.pinned) emit("select", recent.value[recent.value.length - 1]?.id ?? null)
  else emit("update:view", "results")
}

const oneLine = (sql: string) => sql.replace(/\s+/g, " ").trim()
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`
const describe = (entry: ResultEntry) =>
  `${formatTime(entry.at)} · ${entry.target} · ${plural(entry.result.row_count, "row")}\n${entry.sql}`

const historyMenu = ref<{ x: number; y: number } | null>(null)

function openHistory(e: MouseEvent) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  historyMenu.value = { x: rect.left, y: rect.bottom + 4 }
}

const historyItems = computed<ContextMenuItem[]>(() =>
  [...recent.value].reverse().map((entry) => {
    const sql = oneLine(entry.sql)
    return {
      key: entry.id,
      label: `${formatTime(entry.at)} · ${sql.length > 48 ? `${sql.slice(0, 47)}…` : sql} · ${plural(entry.result.row_count, "row")}`,
      icon: entry === props.selected ? "i-lucide-check" : entry.result.columns?.length ? "i-lucide-table-2" : "i-lucide-circle-check",
      action: () => emit("select", entry.id),
    }
  }),
)

// "recent" is the Results tab; pinned results are tabs of their own, by id
const tabItems = computed<(TabItem & { entry?: ResultEntry })[]>(() => [
  { id: "recent" },
  ...pinned.value.map((entry) => ({
    id: entry.id, entry, title: describe(entry), closable: true, closeLabel: "Close pinned result",
  })),
  { id: "output" },
])

const activeTabId = computed(() => {
  if (props.view === "output") return "output"
  return props.selected?.pinned ? props.selected.id : "recent"
})

function selectTab(id: string | number) {
  if (id === "output") emit("update:view", "output")
  else if (id === "recent") openRecentTab()
  else emit("select", Number(id))
}
</script>

<template>
  <div
    h-10
    border-b
    border-gray-800
    flex
    items-center
    px-4
    gap-5
    text-xs
    text-gray-400
    shrink-0
  >
    <Tabs
      class="-ml-2" size="sm" label="Result views" :items="tabItems" :active="activeTabId"
      @select="selectTab" @close="(id) => emit('close', Number(id))"
    >
      <template #tab="{ item }">
        <template v-if="item.entry">
          <span i-lucide-pin text="[10px]" shrink-0 />
          <span max-w-40 truncate font-mono>{{ oneLine(item.entry.sql) }}</span>
        </template>
        <template v-else-if="item.id === 'output'">
          Output
          <span v-if="outputCount" text="[10px]" text-gray-500>{{ outputCount }}</span>
        </template>
        <template v-else>Results</template>
      </template>
    </Tabs>

    <template v-if="view === 'output'">
      <div flex-1></div>
      <Button v-if="outputCount" size="sm" icon="i-lucide-trash-2" title="Clear this tab's output" @click="emit('clear-output')">
        Clear
      </Button>
    </template>

    <template v-else>
      <div v-if="isExecuting && !selected" flex shrink-0 items-center gap-1.5 text-yellow-500 font-medium>
        <div i-lucide-loader-2 text-xs class="animate-spin"></div>
        Running...
      </div>

      <div v-else-if="error" flex shrink-0 items-center gap-1.5 text-red-400 font-medium>
        <div i-lucide-x-circle text-xs></div>
        Error
      </div>

      <template v-else-if="results">
        <div flex shrink-0 items-center gap-1.5 text-emerald-500 font-medium>
          <div i-lucide-check-circle text-xs></div>
          Success
        </div>
        <div
          v-if="results.columns.length && results.rows.length < results.row_count" flex shrink-0 items-center gap-1.5 text-amber-400
          :title="`Only the first ${results.rows.length} rows are shown`"
        >
          <div i-lucide-align-justify text-xs></div>
          {{ results.rows.length }} of {{ results.row_count }} rows
        </div>
        <div v-else flex shrink-0 items-center gap-1.5>
          <div i-lucide-align-justify text-xs></div>
          {{ results.row_count }} rows
        </div>
        <div flex shrink-0 items-center gap-1.5>
          <div i-lucide-clock text-xs></div>
          {{ results.elapsed_ms }}ms
        </div>
        <div v-if="readOnlyReason" flex shrink-0 items-center gap-1.5 text-gray-500 :title="readOnlyReason">
          <div i-lucide-lock text-xs></div>
          Read-only
        </div>
      </template>

      <span v-else shrink-0 text-gray-600>Run a query to see results</span>

      <!-- Spacer to push the actions right -->
      <div flex-1></div>

      <ResultsHeaderPendingEdits v-if="results && !error" />

      <div flex shrink-0 items-center gap-1>
        <Button
          v-if="selected" size="sm" :icon="selected.pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'"
          :title="selected.pinned
            ? 'Unpin: the result goes back to the recent results, where newer runs replace it'
            : 'Pin: keep this result in its own tab instead of letting newer runs replace it'"
          @click="emit('pin', selected.id, !selected.pinned)"
        >{{ selected.pinned ? "Unpin" : "Pin" }}</Button>
        <Button
          v-if="recent.length" size="sm" icon="i-lucide-history"
          :title="`Recent results: the last ${MAX_RECENT_RESULTS} are kept until you pin them`"
          aria-label="Recent results"
          @click="openHistory"
        >{{ recent.length }}</Button>
      </div>

      <ResultsHeaderCopyToClipboard
        v-if="results && !error && results.row_count > 0 && results.columns.length > 0"
        :results="results"
      />
    </template>

    <ContextMenu
      v-if="historyMenu"
      :x="historyMenu.x"
      :y="historyMenu.y"
      :items="historyItems"
      @close="historyMenu = null"
    />
  </div>
</template>
