<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { planFromResult } from "../../sql/explain/plan"
import ConsoleOutput from "./ConsoleOutput.vue"
import ExplainPlan from "./ExplainPlan.vue"
import PlanControls, { type PlanView } from "./explain/PlanControls.vue"
import ResultsFallback from "./ResultsFallback.vue"
import ResultsHeader, { type ResultView } from "./ResultsHeader.vue"
import ResultsHeaderPendingEdits from "./ResultsHeaderPendingEdits.vue"
import ResultsTable from "./ResultsTable.vue"
import type { OutputEntry } from "../../composables/useConsoleOutput"
import type { ResultEntry } from "../../stores/consoleStore"
import type { QueryResult, PgError } from "../../types"

const props = defineProps<{
  results: QueryResult | null
  error: PgError | null
  isExecuting: boolean
  view: ResultView
  output: OutputEntry[]
  entries: ResultEntry[]
  selected: ResultEntry | null
  readOnlyReason: string | null
  inTransaction: boolean
}>()

const outputCount = computed(() => props.output.filter((entry) => entry.kind === "command").length)

// EXPLAIN (FORMAT JSON) results show as a plan; text plans stay a table of lines
const plans = computed(() => (props.results ? planFromResult(props.results) : null))
const showsPlan = computed(() => props.view === "results" && Boolean(plans.value && props.results))

const planView = ref<PlanView>("tree")
const showDetails = ref(false)
watch(plans, () => { planView.value = "tree" })

const emit = defineEmits<{
  "copy-cell": [e: MouseEvent, value: unknown]
  "update:view": [view: ResultView]
  "clear-output": []
  "append-sql": [sql: string]
  "select-result": [id: number | null]
  "pin-result": [id: number, pinned: boolean]
  "close-result": [id: number]
}>()

function copyPlan(e: MouseEvent) {
  emit("copy-cell", e, JSON.stringify(props.results?.rows[0][0], null, 2))
}
</script>

<template>
  <section flex-1 flex flex-col min-h-0 bg-pf-surface>
    <!-- Results Header -->
    <ResultsHeader
      :results="results"
      :error="error"
      :isExecuting="isExecuting"
      :view="view"
      :output-count="outputCount"
      :entries="entries"
      :selected="selected"
      :read-only-reason="readOnlyReason"
      :shows-plan="showsPlan"
      @update:view="(next) => $emit('update:view', next)"
      @clear-output="$emit('clear-output')"
      @select="(id) => $emit('select-result', id)"
      @pin="(id, pinned) => $emit('pin-result', id, pinned)"
      @close="(id) => $emit('close-result', id)"
    >
      <template v-if="showsPlan" #plan>
        <PlanControls v-model:view="planView" v-model:show-details="showDetails" @copy="copyPlan" />
      </template>
    </ResultsHeader>

    <ResultsHeaderPendingEdits v-if="view === 'results' && results && !error" :in-transaction="inTransaction" />

    <ConsoleOutput
      v-if="view === 'output'"
      :entries="output"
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
      @copy-cell="(e, val) => $emit('copy-cell', e, val)"
    />

    <ResultsFallback
      v-else
      :results="results"
      :error="error"
      :isExecuting="isExecuting"
    />
  </section>
</template>

<style scoped>
@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
.animate-spin {
  animation: spin 1s linear infinite;
}
</style>
