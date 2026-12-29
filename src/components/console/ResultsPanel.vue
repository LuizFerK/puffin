<script setup lang="ts">
import { computed, provide, ref, watch } from "vue"
import { planFromResult } from "../../sql/explain/plan"
import { RESULT_EDITS_KEY } from "../../composables/useResultEdits"
import { useCopyFeedback } from "../../composables/useCopyFeedback"
import { formatCellValue } from "../../helpers/cellHelpers"
import { useConsoleStore, type Tab } from "../../stores/consoleStore"
import type { CellValue } from "../../types"
import ConsoleOutput from "./ConsoleOutput.vue"
import ExplainPlan from "./ExplainPlan.vue"
import PlanControls, { type PlanView } from "./explain/PlanControls.vue"
import ResultsFallback from "./ResultsFallback.vue"
import ResultsHeader from "./ResultsHeader.vue"
import ResultsHeaderPendingEdits from "./ResultsHeaderPendingEdits.vue"
import ResultsTable from "./ResultsTable.vue"

const { tab } = defineProps<{ tab: Tab }>()
// Moving away from the shown result may discard its pending edits, which the page confirms first
defineEmits<{
  "append-sql": [sql: string]
  "select-result": [id: number | null]
  "close-result": [id: number]
}>()
const { results, queryError, isExecuting, edits, output, resultView, resultEntries, selectedResult, resultReadOnly } =
  tab
const { setResultPinned } = useConsoleStore()
provide(RESULT_EDITS_KEY, edits)

const outputCount = computed(() => output.entries.value.filter((entry) => entry.kind === "command").length)

// EXPLAIN (FORMAT JSON) results show as a plan; text plans stay a table of lines
const plans = computed(() => (results.value ? planFromResult(results.value) : null))
const showsPlan = computed(() => resultView.value === "results" && Boolean(plans.value && results.value))

const planView = ref<PlanView>("tree")
const showDetails = ref(false)
watch(plans, () => {
  planView.value = "tree"
})

// The tooltip shows where the copied cell was clicked
const { copied: copyTooltip, copy } = useCopyFeedback<{ x: number; y: number }>()

function copyCell(e: MouseEvent, value: unknown) {
  return copy(formatCellValue(value as CellValue), { x: e.clientX, y: e.clientY - 10 })
}

function copyPlan(e: MouseEvent) {
  copyCell(e, JSON.stringify(results.value?.rows[0][0], null, 2))
}
</script>

<template>
  <section flex-1 flex flex-col min-h-0 bg-pf-surface>
    <!-- Results Header -->
    <ResultsHeader
      :results="results"
      :error="queryError"
      :isExecuting="isExecuting"
      :view="resultView"
      :output-count="outputCount"
      :entries="resultEntries"
      :selected="selectedResult"
      :read-only-reason="resultReadOnly"
      :shows-plan="showsPlan"
      @update:view="
        (next) => {
          tab.resultView.value = next
        }
      "
      @clear-output="output.clear()"
      @select="(id) => $emit('select-result', id)"
      @pin="(id, pinned) => setResultPinned(tab, id, pinned)"
      @close="(id) => $emit('close-result', id)"
    >
      <template v-if="showsPlan" #plan>
        <PlanControls v-model:view="planView" v-model:show-details="showDetails" @copy="copyPlan" />
      </template>
    </ResultsHeader>

    <ResultsHeaderPendingEdits
      v-if="resultView === 'results' && results && !queryError"
      :in-transaction="tab.transaction.value !== 'idle'"
    />

    <ConsoleOutput
      v-if="resultView === 'output'"
      :entries="output.entries.value"
      @append-sql="(sql) => $emit('append-sql', sql)"
    />

    <ExplainPlan
      v-else-if="plans && results"
      :queries="plans"
      :raw="results.rows[0][0]"
      :view="planView"
      :show-details="showDetails"
    />

    <ResultsTable
      v-else-if="results && results.columns.length > 0"
      :column-meta="results.column_meta"
      :rows="results.rows"
      @copy-cell="copyCell"
    />

    <ResultsFallback v-else :results="results" :error="queryError" :isExecuting="isExecuting" />
  </section>
  <div
    class="text-compact"
    v-if="copyTooltip"
    fixed
    z-60
    px-2
    py-1
    rounded-md
    border
    border-pf-edge
    bg-pf-raised
    text-pf-accent-bright
    font-medium
    pointer-events-none
    shadow-lg
    :style="{ left: `${copyTooltip.x}px`, top: `${copyTooltip.y}px`, transform: 'translate(-50%, -100%)' }"
  >
    Copied!
  </div>
</template>
