<script setup lang="ts">
import { ref } from "vue"
import type { QueryResult, CellValue } from "../../types"
import { formatCellValue } from "../../helpers/cellHelpers"
import { formatMarkdownTable } from "../../helpers/clipboardHelpers"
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
const copied = ref(false)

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

  navigator.clipboard.writeText(text)
  copied.value = true
  setTimeout(() => {
    copied.value = false
    showCopyModal.value = false
  }, 500)
}

function open() {
  copied.value = false
  showCopyModal.value = true
}
</script>

<template>
  <!-- Copy button -->
  <button
    class="h-[26px]"
    type="button"
    title="Copy the rows to the clipboard"
    aria-haspopup="dialog"
    flex
    shrink-0
    items-center
    gap-1.5
    px-2
    rounded-md
    border
    border-solid
    border-pf-edge
    bg-transparent
    text-pf-soft
    hover:bg-pf-hover
    hover:text-pf-strong
    transition-colors
    cursor-pointer
    outline-none
    @click="open"
  >
    <span class="text-[13px]" i-lucide-copy />
    Copy
    <span class="text-[11px]" i-lucide-chevron-down />
  </button>

  <!-- Copy Modal -->
  <Modal :open="showCopyModal" title="Copy to Clipboard" @close="showCopyModal = false">
    <div flex flex-col gap-5>
      <!-- Format selector -->
      <div flex flex-col gap-2>
        <span text-sm text-gray-400 font-medium>Format</span>
        <div flex gap-2>
          <button
            flex-1
            py-2
            rounded-lg
            text-sm
            font-medium
            cursor-pointer
            outline-none
            border
            transition-colors
            duration-200
            :class="
              copyFormat === 'pretty'
                ? 'bg-emerald-400/10 border-emerald-400/40 text-emerald-400'
                : 'bg-transparent border-pf-edge text-pf-muted hover:text-pf-text hover:border-pf-edge-strong'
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
            border
            transition-colors
            duration-200
            :class="
              copyFormat === 'csv'
                ? 'bg-emerald-400/10 border-emerald-400/40 text-emerald-400'
                : 'bg-transparent border-pf-edge text-pf-muted hover:text-pf-text hover:border-pf-edge-strong'
            "
            @click="copyFormat = 'csv'"
          >
            CSV
          </button>
        </div>
      </div>

      <!-- Options -->
      <div flex flex-col gap-3>
        <span text-sm text-gray-400 font-medium>Options</span>
        <Checkbox v-model="removeIndex">Remove index column</Checkbox>
        <Checkbox v-model="removeColumnNames">Remove column names</Checkbox>
      </div>
    </div>

    <template #footer>
      <Button variant="secondary" @click="showCopyModal = false">Cancel</Button>
      <Button variant="primary" @click="copyToClipboard">
        <div v-if="copied" i-lucide-check text-xs></div>
        <div v-else i-lucide-copy text-xs></div>
        {{ copied ? "Copied!" : "Copy" }}
      </Button>
    </template>
  </Modal>
</template>
