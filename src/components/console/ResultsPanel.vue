<script setup lang="ts">
import { computed } from "vue"
import { planFromResult } from "../../sql/explain/plan"
import ConsoleOutput from "./ConsoleOutput.vue"
import ExplainPlan from "./ExplainPlan.vue"
import ResultsFallback from "./ResultsFallback.vue"
import ResultsHeader, { type ResultView } from "./ResultsHeader.vue"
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
}>()

defineEmits<{
  "copy-cell": [e: MouseEvent, value: unknown]
  "update:view": [view: ResultView]
  "clear-output": []
  "append-sql": [sql: string]
  "select-result": [id: number | null]
  "pin-result": [id: number, pinned: boolean]
  "close-result": [id: number]
}>()

const outputCount = computed(() => props.output.filter((entry) => entry.kind === "command").length)

// EXPLAIN (FORMAT JSON) results show as a plan; text plans stay a table of lines
const plans = computed(() => (props.results ? planFromResult(props.results) : null))
</script>

<template>
  <div flex-1 flex flex-col min-h-0 bg-gray-950>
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
      @update:view="(next) => $emit('update:view', next)"
      @clear-output="$emit('clear-output')"
      @select="(id) => $emit('select-result', id)"
      @pin="(id, pinned) => $emit('pin-result', id, pinned)"
      @close="(id) => $emit('close-result', id)"
    />

    <ConsoleOutput
      v-if="view === 'output'"
      :entries="output"
      @append-sql="(sql) => $emit('append-sql', sql)"
    />

    <ExplainPlan
      v-else-if="plans && results"
      :queries="plans"
      :raw="results.rows[0][0]"
      @copy="(e, text) => $emit('copy-cell', e, text)"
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
  </div>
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
