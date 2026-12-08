<script setup lang="ts">
import type { QueryResult, PgError } from "../../types"
import Button from "../Button.vue"
import ResultsHeaderCopyToClipboard from "./ResultsHeaderCopyToClipboard.vue"
import ResultsHeaderPendingEdits from "./ResultsHeaderPendingEdits.vue"

export type ResultView = "results" | "output"

defineProps<{
  results: QueryResult | null
  error: PgError | null
  isExecuting: boolean
  view: ResultView
  // Commands logged in the output
  outputCount: number
}>()

const emit = defineEmits<{
  "update:view": [view: ResultView]
  "clear-output": []
}>()

const VIEWS: { value: ResultView; label: string }[] = [
  { value: "results", label: "Results" },
  { value: "output", label: "Output" },
]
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
    <div flex self-stretch -ml-2 role="tablist" aria-label="Result views">
      <button
        v-for="option in VIEWS"
        :key="option.value"
        type="button" role="tab" flex items-center gap-1.5 px-2 border-b-2 font-medium transition-colors cursor-pointer
        :aria-selected="view === option.value"
        :class="view === option.value ? 'border-emerald-500 text-gray-200' : 'border-transparent text-gray-500 hover:text-gray-300'"
        @click="emit('update:view', option.value)"
      >
        {{ option.label }}
        <span v-if="option.value === 'output' && outputCount" text="[10px]" text-gray-500>{{ outputCount }}</span>
      </button>
    </div>

    <template v-if="view === 'output'">
      <div flex-1></div>
      <Button v-if="outputCount" size="sm" icon="i-lucide-trash-2" title="Clear this tab's output" @click="emit('clear-output')">
        Clear
      </Button>
    </template>

    <template v-else-if="isExecuting">
      <div flex items-center gap-1.5 text-yellow-500 font-medium>
        <div i-lucide-loader-2 text-xs class="animate-spin"></div>
        Running...
      </div>
    </template>

    <template v-else-if="error">
      <div flex items-center gap-1.5 text-red-400 font-medium>
        <div i-lucide-x-circle text-xs></div>
        Error
      </div>
    </template>

    <template v-else-if="results">
      <div flex items-center gap-1.5 text-emerald-500 font-medium>
        <div i-lucide-check-circle text-xs></div>
        Success
      </div>
      <div
        v-if="results.columns.length && results.rows.length < results.row_count" flex items-center gap-1.5 text-amber-400
        :title="`Only the first ${results.rows.length} rows are shown`"
      >
        <div i-lucide-align-justify text-xs></div>
        {{ results.rows.length }} of {{ results.row_count }} rows
      </div>
      <div v-else flex items-center gap-1.5>
        <div i-lucide-align-justify text-xs></div>
        {{ results.row_count }} rows
      </div>
      <div flex items-center gap-1.5>
        <div i-lucide-clock text-xs></div>
        {{ results.elapsed_ms }}ms
      </div>

      <!-- Spacer to push copy button right -->
      <div flex-1></div>

      <ResultsHeaderPendingEdits />

      <ResultsHeaderCopyToClipboard
        v-if="results.row_count > 0 && results.columns.length > 0"
        :results="results"
      />
    </template>

    <template v-else>
      <span text-gray-600>Run a query to see results</span>
    </template>
  </div>
</template>
