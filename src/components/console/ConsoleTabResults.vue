<script setup lang="ts">
import { onBeforeUnmount, provide, ref } from "vue"
import { RESULT_EDITS_KEY } from "../../composables/useResultEdits"
import { formatCellValue } from "../../helpers/cellHelpers"
import { useConsoleStore, type ConsoleTab } from "../../stores/consoleStore"
import type { CellValue } from "../../types"
import ResultsPanel from "./ResultsPanel.vue"

const { tab } = defineProps<{ tab: ConsoleTab }>()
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

const copyTooltip = ref<{ x: number; y: number } | null>(null)
let copyTimer: ReturnType<typeof setTimeout> | undefined

async function copyCell(e: MouseEvent, value: unknown) {
  const point = { x: e.clientX, y: e.clientY - 10 }
  await navigator.clipboard.writeText(formatCellValue(value as CellValue))
  copyTooltip.value = point
  clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copyTooltip.value = null
  }, 1500)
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
    :entries="resultEntries"
    :selected="selectedResult"
    :read-only-reason="resultReadOnly"
    :in-transaction="tab.transaction.value !== 'idle'"
    @copy-cell="copyCell"
    @update:view="
      (view) => {
        tab.resultView.value = view
      }
    "
    @clear-output="output.clear()"
    @append-sql="(sql) => $emit('append-sql', sql)"
    @select-result="(id) => $emit('select-result', id)"
    @pin-result="(id, pinned) => setResultPinned(tab, id, pinned)"
    @close-result="(id) => $emit('close-result', id)"
  />
  <div
    class="text-[11.5px]"
    v-if="copyTooltip"
    fixed
    z-60
    px-2
    py-1
    rounded-md
    border
    border-solid
    border-pf-edge
    bg-pf-raised
    text-emerald-400
    font-medium
    pointer-events-none
    shadow-lg
    :style="{ left: `${copyTooltip.x}px`, top: `${copyTooltip.y}px`, transform: 'translate(-50%, -100%)' }"
  >
    Copied!
  </div>
</template>
