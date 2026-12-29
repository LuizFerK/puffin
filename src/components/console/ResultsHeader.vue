<script setup lang="ts">
import { computed, ref } from "vue"
import type { QueryResult, PgError } from "../../types"
import { MAX_RECENT_RESULTS, type ResultEntry } from "../../stores/consoleStore"
import { formatTime } from "../../helpers/dateHelpers"
import ContextMenu, { type ContextMenuItem } from "../ContextMenu.vue"
import Tabs, { type TabItem } from "../Tabs.vue"
import ResultsHeaderCopyToClipboard from "./ResultsHeaderCopyToClipboard.vue"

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
  // The shown result is an EXPLAIN plan: the tab reads Plan and the #plan slot brings its controls
  showsPlan?: boolean
}>()

const emit = defineEmits<{
  "update:view": [view: ResultView]
  "clear-output": []
  select: [id: number | null]
  pin: [id: number, pinned: boolean]
  close: [id: number]
}>()

const pinned = computed(() => props.entries.filter((entry) => entry.pinned))
// The Results tab shows the selected entry when it isn't pinned, otherwise the latest one
const planEntry = computed(() =>
  props.selected && !props.selected.pinned ? props.selected : recent.value[recent.value.length - 1],
)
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
      icon:
        entry === props.selected
          ? "i-lucide-check"
          : entry.result.columns?.length
            ? "i-lucide-table-2"
            : "i-lucide-circle-check",
      action: () => emit("select", entry.id),
    }
  }),
)

// "recent" is the Results tab; pinned results are tabs of their own, by id
const tabItems = computed<(TabItem & { entry?: ResultEntry })[]>(() => [
  { id: "recent" },
  ...pinned.value.map((entry) => ({
    id: entry.id,
    entry,
    title: describe(entry),
    closable: true,
    closeLabel: "Close pinned result",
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
  <div class="text-[12.5px]" flex flex-wrap items-center gap-1 pt-2 px-3 border-b border-solid border-pf-line shrink-0>
    <Tabs
      size="sm"
      label="Result views"
      :items="tabItems"
      :active="activeTabId"
      @select="selectTab"
      @close="(id) => emit('close', Number(id))"
    >
      <template #tab="{ item }">
        <template v-if="item.entry">
          <span class="text-[13px]" i-lucide-pin text-emerald-400 shrink-0 />
          <span max-w-48 truncate>{{ oneLine(item.entry.sql) }}</span>
        </template>
        <template v-else-if="item.id === 'output'">
          <span class="text-[13px]" i-lucide-terminal shrink-0 />
          Output
          <span
            class="px-[5px] text-[10.5px]"
            v-if="outputCount"
            rounded-lg
            bg-pf-line
            text-pf-soft
            leading-4
            font-normal
            >{{ outputCount }}</span
          >
        </template>
        <template v-else-if="showsPlan">
          <span class="text-[13px]" i-lucide-list-tree shrink-0 />
          Plan
          <span
            v-if="planEntry?.rolledBack"
            class="px-1.5 text-[10.5px] bg-blue-400/12"
            rounded
            text-blue-300
            font-normal
            title="Analyze ran the statement inside a transaction and rolled it back after measuring it"
            >rolled back</span
          >
        </template>
        <template v-else>
          <span class="text-[13px]" i-lucide-table shrink-0 />
          Results
        </template>
      </template>
    </Tabs>

    <div flex-1 />

    <div class="text-[11.5px]" flex flex-wrap items-center justify-end gap-3 pb-1.5 text-pf-muted>
      <template v-if="view === 'output'">
        <button
          v-if="outputCount"
          type="button"
          class="header-button"
          title="Clear this tab's output"
          @click="emit('clear-output')"
        >
          <span class="text-[13px]" i-lucide-trash-2 />
          Clear
        </button>
      </template>

      <template v-else>
        <span v-if="isExecuting && !selected" flex shrink-0 items-center gap-1.5 text-amber-400>
          <span i-lucide-loader-circle class="animate-spin text-[13px]" />
          Running
        </span>

        <span v-else-if="error" flex shrink-0 items-center gap-1.5 text-red-400>
          <span w-1.5 h-1.5 rounded-full bg-red-400 />
          Error
        </span>

        <template v-else-if="results">
          <span flex shrink-0 items-center gap-1.5 text-emerald-400>
            <span w-1.5 h-1.5 rounded-full bg-emerald-400 />
            Success
          </span>
          <span
            v-if="results.columns.length && results.rows.length < results.row_count"
            shrink-0
            text-amber-400
            :title="`Only the first ${results.rows.length} rows are shown`"
            >{{ results.rows.length }} of {{ plural(results.row_count, "row") }}</span
          >
          <span v-else-if="!showsPlan" shrink-0>{{ plural(results.row_count, "row") }}</span>
          <span shrink-0>{{ results.elapsed_ms }} ms</span>
          <span v-if="readOnlyReason" flex shrink-0 items-center gap-1 text-pf-faint :title="readOnlyReason">
            <span class="text-[12px]" i-lucide-lock />
            Read-only
          </span>
        </template>

        <span v-else shrink-0 text-pf-faint>Run a query to see results</span>

        <button
          v-if="recent.length"
          type="button"
          class="header-button"
          :title="`Recent results: the last ${MAX_RECENT_RESULTS} are kept until you pin them`"
          aria-label="Recent results"
          @click="openHistory"
        >
          <span class="text-[13px]" i-lucide-history />
          Recent {{ recent.length }}
        </button>
        <button
          v-if="selected"
          type="button"
          class="header-button"
          :title="
            selected.pinned
              ? 'Unpin: the result goes back to the recent results, where newer runs replace it'
              : 'Pin: keep this result in its own tab instead of letting newer runs replace it'
          "
          @click="emit('pin', selected.id, !selected.pinned)"
        >
          <span class="text-[13px]" :class="selected.pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'" />
          {{ selected.pinned ? "Unpin" : "Pin" }}
        </button>

        <slot name="plan" />

        <ResultsHeaderCopyToClipboard
          v-if="!showsPlan && results && !error && results.row_count > 0 && results.columns.length > 0"
          :results="results"
        />
      </template>
    </div>

    <ContextMenu
      v-if="historyMenu"
      :x="historyMenu.x"
      :y="historyMenu.y"
      :items="historyItems"
      @close="historyMenu = null"
    />
  </div>
</template>

<style scoped>
.header-button {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 6px;
  background: transparent;
  color: rgb(var(--pf-soft));
  font: inherit;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.header-button:hover {
  background: rgb(var(--pf-hover));
  border-color: rgb(var(--pf-edge-strong));
  color: rgb(var(--pf-strong));
}
</style>
