<script setup lang="ts">
import { onBeforeUnmount, provide, ref } from "vue"
import { RESULT_EDITS_KEY } from "../../composables/useResultEdits"
import { formatCellValue } from "../../helpers/cellHelpers"
import type { ConsoleTab } from "../../stores/consoleStore"
import type { CellValue } from "../../types"
import ResultsPanel from "./ResultsPanel.vue"

const { tab } = defineProps<{ tab: ConsoleTab }>()
defineEmits<{ "append-sql": [sql: string] }>()
const { results, queryError, isExecuting, edits, output, resultView } = tab
provide(RESULT_EDITS_KEY, edits)

const copyTooltip = ref<{ x: number; y: number } | null>(null)
let copyTimer: ReturnType<typeof setTimeout> | undefined

async function copyCell(e: MouseEvent, value: unknown) {
  const point = { x: e.clientX, y: e.clientY - 10 }
  await navigator.clipboard.writeText(formatCellValue(value as CellValue))
  copyTooltip.value = point
  clearTimeout(copyTimer)
  copyTimer = setTimeout(() => { copyTooltip.value = null }, 1500)
}

onBeforeUnmount(() => clearTimeout(copyTimer))
</script>

<template>
  <ResultsPanel
    :results="results"
    :error="queryError"
    :is-executing="isExecuting"
    :view="resultView"
    :output="output.entries.value"
    @copy-cell="copyCell"
    @update:view="(view) => { tab.resultView.value = view }"
    @clear-output="output.clear()"
    @append-sql="(sql) => $emit('append-sql', sql)"
  />
  <div
    v-if="copyTooltip"
    fixed z-60 px-2 py-1 rounded bg-gray-800 text-emerald-400 text-xs font-medium
    pointer-events-none shadow-lg
    :style="{ left: `${copyTooltip.x}px`, top: `${copyTooltip.y}px`, transform: 'translate(-50%, -100%)' }"
  >
    Copied!
  </div>
</template>
