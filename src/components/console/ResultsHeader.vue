<script setup lang="ts">
import { computed, ref } from "vue"
import type { QueryResult, PgError } from "../../types"
import { MAX_RECENT_RESULTS, type ResultEntry, type ResultView } from "../../stores/consoleStore"
import { oneLine } from "../../helpers/historyHelpers"
import { plural } from "../../helpers/stringHelpers"
import { formatTime } from "../../helpers/dateHelpers"
import Button from "../Button.vue"
import ContextMenu, { type ContextMenuItem } from "../ContextMenu.vue"
import Tabs, { type TabItem } from "../Tabs.vue"
import ResultsHeaderCopyToClipboard from "./ResultsHeaderCopyToClipboard.vue"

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

const describe = (entry: ResultEntry) =>
  `${formatTime(entry.at)} · ${entry.target} · ${plural(entry.result.row_count, "row")}\n${entry.sql}`

const historyMenu = ref<HTMLElement | null>(null)

function openHistory(e: MouseEvent) {
  historyMenu.value = e.currentTarget as HTMLElement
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
  <div class="text-body" flex flex-wrap items-center gap-1 pt-2 px-3 border-b border-pf-line shrink-0>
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
          <span class="text-medium" i-lucide-pin text-pf-accent-bright shrink-0 />
          <span max-w-48 truncate>{{ oneLine(item.entry.sql) }}</span>
        </template>
        <template v-else-if="item.id === 'output'">
          <span class="text-medium" i-lucide-terminal shrink-0 />
          Output
          <span
            class="px-[5px] text-caption"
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
          <span class="text-medium" i-lucide-list-tree shrink-0 />
          Plan
          <span
            v-if="planEntry?.rolledBack"
            class="px-1.5 text-caption bg-info-400/12"
            rounded
            text-info-300
            font-normal
            title="Analyze ran the statement inside a transaction and rolled it back after measuring it"
            >rolled back</span
          >
        </template>
        <template v-else>
          <span class="text-medium" i-lucide-table shrink-0 />
          Results
        </template>
      </template>
    </Tabs>

    <div flex-1 />

    <div class="text-compact" flex flex-wrap items-center justify-end gap-3 pb-1.5 text-pf-muted>
      <template v-if="view === 'output'">
        <Button
          v-if="outputCount"
          variant="secondary"
          size="26"
          icon="i-lucide-trash-2"
          title="Clear this tab's output"
          @click="emit('clear-output')"
        >
          Clear
        </Button>
      </template>

      <template v-else>
        <span v-if="isExecuting && !selected" flex shrink-0 items-center gap-1.5 text-warn-400>
          <span i-lucide-loader-circle class="animate-spin text-medium" />
          Running
        </span>

        <span v-else-if="error" flex shrink-0 items-center gap-1.5 text-danger-400>
          <span w-1.5 h-1.5 rounded-full bg-danger-400 />
          Error
        </span>

        <template v-else-if="results">
          <span flex shrink-0 items-center gap-1.5 text-pf-accent-bright>
            <span w-1.5 h-1.5 rounded-full bg-pf-accent-bright />
            Success
          </span>
          <span
            v-if="results.columns.length && results.rows.length < results.row_count"
            shrink-0
            text-warn-400
            :title="`Only the first ${results.rows.length} rows are shown`"
            >{{ results.rows.length }} of {{ plural(results.row_count, "row") }}</span
          >
          <span v-else-if="!showsPlan" shrink-0>{{ plural(results.row_count, "row") }}</span>
          <span shrink-0>{{ results.elapsed_ms }} ms</span>
          <span v-if="readOnlyReason" flex shrink-0 items-center gap-1 text-pf-faint :title="readOnlyReason">
            <span class="text-ui" i-lucide-lock />
            Read-only
          </span>
        </template>

        <span v-else shrink-0 text-pf-faint>Run a query to see results</span>

        <Button
          v-if="recent.length"
          variant="secondary"
          size="26"
          icon="i-lucide-history"
          :title="`Recent results: the last ${MAX_RECENT_RESULTS} are kept until you pin them`"
          aria-label="Recent results"
          @click="openHistory"
        >
          Recent {{ recent.length }}
        </Button>
        <Button
          v-if="selected"
          variant="secondary"
          size="26"
          :icon="selected.pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'"
          :title="
            selected.pinned
              ? 'Unpin: the result goes back to the recent results, where newer runs replace it'
              : 'Pin: keep this result in its own tab instead of letting newer runs replace it'
          "
          @click="emit('pin', selected.id, !selected.pinned)"
        >
          {{ selected.pinned ? "Unpin" : "Pin" }}
        </Button>

        <slot name="plan" />

        <ResultsHeaderCopyToClipboard
          v-if="!showsPlan && results && !error && results.row_count > 0 && results.columns.length > 0"
          :results="results"
        />
      </template>
    </div>

    <ContextMenu v-if="historyMenu" :anchor="historyMenu" :items="historyItems" @close="historyMenu = null" />
  </div>
</template>
