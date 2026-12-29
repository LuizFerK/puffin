<script setup lang="ts">
import { ref, watch } from "vue"
import type { QueryResult, CellValue } from "../../types"
import { formatCellValue } from "../../helpers/cellHelpers"
import { formatMarkdownTable } from "../../helpers/clipboardHelpers"
import { useCopyFeedback } from "../../composables/useCopyFeedback"
import Button from "../Button.vue"
import Checkbox from "../Checkbox.vue"
import Modal from "../Modal.vue"

const props = defineProps<{
  results: QueryResult
}>()

const showCopyModal = ref(false)
const removeIndex = ref(false)
const removeColumnNames = ref(false)
const copyFormat = ref<"csv" | "pretty">("pretty")
const { copied, copy } = useCopyFeedback(500)

// The modal closes once the confirmation has shown
watch(copied, (now, before) => {
  if (before && !now) showCopyModal.value = false
})

function formatCsv(columns: string[], rows: CellValue[][], includeIndex: boolean, includeHeaders: boolean): string {
  const escapeCsv = (val: string) => {
    if (val.includes(",") || val.includes('"') || val.includes("\n")) {
      return `"${val.replace(/"/g, '""')}"`
    }
    return val
  }

  const lines: string[] = []

  if (includeHeaders) {
    const headerCells: string[] = []
    if (includeIndex) headerCells.push("#")
    headerCells.push(...columns)
    lines.push(headerCells.map(escapeCsv).join(","))
  }

  for (let i = 0; i < rows.length; i++) {
    const cells: string[] = []
    if (includeIndex) cells.push(String(i + 1))
    cells.push(...rows[i].map(formatCellValue))
    lines.push(cells.map(escapeCsv).join(","))
  }

  return lines.join("\n")
}

function copyToClipboard() {
  const { columns, rows } = props.results
  const includeIndex = !removeIndex.value
  const includeHeaders = !removeColumnNames.value

  const text =
    copyFormat.value === "csv"
      ? formatCsv(columns, rows, includeIndex, includeHeaders)
      : formatMarkdownTable(columns, rows, includeIndex, includeHeaders)

  void copy(text)
}
</script>

<template>
  <!-- Copy button -->
  <Button
    variant="secondary"
    size="26"
    icon="i-lucide-copy"
    title="Copy the rows to the clipboard"
    aria-haspopup="dialog"
    @click="showCopyModal = true"
  >
    Copy
    <span class="text-small" i-lucide-chevron-down />
  </Button>

  <!-- Copy Modal -->
  <Modal :open="showCopyModal" title="Copy to Clipboard" @close="showCopyModal = false">
    <div flex flex-col gap-5>
      <!-- Format selector -->
      <div flex flex-col gap-2>
        <span text-sm text-pf-muted font-medium>Format</span>
        <div flex gap-2>
          <button
            flex-1
            py-2
            rounded-lg
            text-sm
            font-medium
            cursor-pointer
            outline-none
            transition-colors
            duration-200
            :class="
              copyFormat === 'pretty'
                ? 'bg-pf-accent-bright/10 text-pf-accent-bright'
                : 'bg-transparent text-pf-muted hover:text-pf-text'
            "
            @click="copyFormat = 'pretty'"
          >
            Pretty
          </button>
          <button
            flex-1
            py-2
            rounded-lg
            text-sm
            font-medium
            cursor-pointer
            outline-none
            transition-colors
            duration-200
            :class="
              copyFormat === 'csv'
                ? 'bg-pf-accent-bright/10 text-pf-accent-bright'
                : 'bg-transparent text-pf-muted hover:text-pf-text'
            "
            @click="copyFormat = 'csv'"
          >
            CSV
          </button>
        </div>
      </div>

      <!-- Options -->
      <div flex flex-col gap-3>
        <span text-sm text-pf-muted font-medium>Options</span>
        <Checkbox v-model="removeIndex">Remove index column</Checkbox>
        <Checkbox v-model="removeColumnNames">Remove column names</Checkbox>
      </div>
    </div>

    <template #footer>
      <Button variant="ghost" @click="showCopyModal = false">Cancel</Button>
      <Button variant="solid" @click="copyToClipboard">
        <div v-if="copied" i-lucide-check text-xs></div>
        <div v-else i-lucide-copy text-xs></div>
        {{ copied ? "Copied!" : "Copy" }}
      </Button>
    </template>
  </Modal>
</template>
