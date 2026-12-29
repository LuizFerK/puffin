<script setup lang="ts">
import type { QueryResult, PgError } from "../../types"
import PgErrorMessage from "./PgErrorMessage.vue"

defineProps<{
  results: QueryResult | null
  error: PgError | null
  isExecuting: boolean
}>()
</script>

<template>
  <div class="text-[12px]" flex-1 flex flex-col items-center justify-center gap-1 px-6 text-center text-pf-faint>
    <div v-if="isExecuting" i-lucide-loader-circle text-2xl text-pf-muted class="animate-spin"></div>

    <template v-else-if="error">
      <div i-lucide-circle-x text-2xl text-red-400 mb-2></div>
      <PgErrorMessage :error="error" />
    </template>

    <template v-else-if="results && results.columns.length === 0">
      <div i-lucide-circle-check text-2xl text-emerald-400 mb-2></div>
      <span text-pf-text>Query executed successfully</span>
      <span class="text-[11.5px]" text-pf-faint
        >{{ results.row_count }} {{ results.row_count === 1 ? "row" : "rows" }} affected</span
      >
    </template>

    <template v-else>
      <div i-lucide-terminal text-2xl text-pf-dim mb-2></div>
      <span>Run a query to see results here</span>
    </template>
  </div>
</template>
