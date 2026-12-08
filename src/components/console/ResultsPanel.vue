<script setup lang="ts">
import { computed } from "vue"
import ConsoleOutput from "./ConsoleOutput.vue"
import ResultsFallback from "./ResultsFallback.vue"
import ResultsHeader, { type ResultView } from "./ResultsHeader.vue"
import ResultsTable from "./ResultsTable.vue"
import type { OutputEntry } from "../../composables/useConsoleOutput"
import type { QueryResult, PgError } from "../../types"

const props = defineProps<{
  results: QueryResult | null
  error: PgError | null
  isExecuting: boolean
  view: ResultView
  output: OutputEntry[]
}>()

defineEmits<{
  "copy-cell": [e: MouseEvent, value: unknown]
  "update:view": [view: ResultView]
  "clear-output": []
  "append-sql": [sql: string]
}>()

const outputCount = computed(() => props.output.filter((entry) => entry.kind === "command").length)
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
      @update:view="(next) => $emit('update:view', next)"
      @clear-output="$emit('clear-output')"
    />

    <ConsoleOutput
      v-if="view === 'output'"
      :entries="output"
      @append-sql="(sql) => $emit('append-sql', sql)"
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
