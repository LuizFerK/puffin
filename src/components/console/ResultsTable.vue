<script setup lang="ts">
import { computed, inject, ref, shallowRef } from "vue"
import type { CellValue, ResultColumn } from "../../types"
import { compactViewerText, editorText, parseCellKey, previewCellValue, viewerText } from "../../helpers/cellHelpers"
import { RESULT_EDITS_KEY } from "../../composables/useResultEdits"
import { useScrollMemory } from "../../composables/useScrollMemory"
import ContextMenu, { type ContextMenuItem } from "../ContextMenu.vue"
import ResultsCellEditor from "./ResultsCellEditor.vue"
import ResultsCellViewer from "./ResultsCellViewer.vue"
import { useSettingsStore } from "../../stores/settingsStore"

const { syntaxColors } = useSettingsStore()

const props = defineProps<{
  columnMeta: ResultColumn[]
  rows: CellValue[][]
}>()

const emit = defineEmits<{
  "copy-cell": [e: MouseEvent, value: unknown]
}>()

const { pending, editing, readOnlyReasons, startEdit, cancelEdit, commit, setCell, setNull, revert } =
  inject(RESULT_EDITS_KEY)!

const scroller = ref<HTMLElement | null>(null)
useScrollMemory(scroller)

const menu = shallowRef<{ event: MouseEvent; row: number; col: number } | null>(null)
const viewing = shallowRef<{ row: number; col: number } | null>(null)

type RowEdits = Map<number, string | null>

const sameEdits = (a: RowEdits, b: RowEdits) =>
  a.size === b.size && [...a].every(([col, value]) => b.has(col) && b.get(col) === value)

// Pending edits indexed by row, so v-memo only re-renders the rows they touch: a row whose edits didn't change
// keeps its previous map
const pendingByRow = computed<Map<number, RowEdits>>((previous) => {
  const byRow = new Map<number, RowEdits>()
  for (const [key, value] of pending.value) {
    const [row, col] = parseCellKey(key)
    if (!byRow.has(row)) byRow.set(row, new Map())
    byRow.get(row)!.set(col, value)
  }
  for (const [row, edits] of byRow) {
    const before = previous?.get(row)
    if (before && sameEdits(before, edits)) byRow.set(row, before)
  }
  return byRow
})

const editingCol = (row: number) => (editing.value?.row === row ? editing.value.col : -1)
const isModified = (row: number, col: number) => pendingByRow.value.get(row)?.has(col) ?? false

function displayedValue(row: number, col: number): CellValue {
  return isModified(row, col) ? pendingByRow.value.get(row)!.get(col)! : props.rows[row][col]
}

const INTEGER_TYPES = new Set(["int2", "int4", "int8", "oid", "smallint", "integer", "bigint"])
const DECIMAL_TYPES = new Set(["numeric", "decimal", "float4", "float8", "real", "double precision", "money"])
const TEMPORAL_TYPES = new Set(["timestamptz", "timestamp", "date", "time", "timetz", "interval"])

function valueClass(type: string) {
  if (INTEGER_TYPES.has(type)) return "number-cell"
  if (TEMPORAL_TYPES.has(type)) return "text-pf-soft"
  return "text-pf-strong"
}

// Decimals line up on the right; integers keep the number color of the editor
const columnStyles = computed(() =>
  props.columnMeta.map(({ type_name }) => ({
    align: DECIMAL_TYPES.has(type_name) ? "text-right" : "",
    valueClass: valueClass(type_name),
  })),
)
const DEFAULT_COLUMN_STYLE = { align: "", valueClass: "text-pf-strong" }

function cellClass(row: number, col: number) {
  const isNull = displayedValue(row, col) === null
  const { align, valueClass } = columnStyles.value[col] ?? DEFAULT_COLUMN_STYLE
  if (!isModified(row, col)) return [align, isNull ? "text-pf-dim" : valueClass]
  return [align, "edited-cell", isNull ? "text-warn-300/60" : "text-warn-200"]
}

function initialEditorText(row: number, col: number) {
  if (isModified(row, col)) return pendingByRow.value.get(row)!.get(col) ?? ""
  return editorText(props.rows[row][col], props.columnMeta[col].type_name)
}

const menuItems = computed<ContextMenuItem[]>(() => {
  const target = menu.value
  if (!target) return []
  const { event, row, col } = target
  const readOnly = readOnlyReasons.value[col] ?? null
  const nullable = !props.columnMeta[col].source?.not_null
  const value = displayedValue(row, col)

  const items: ContextMenuItem[] = [
    {
      label: "Copy",
      icon: "i-lucide-copy",
      action: () => emit("copy-cell", event, value),
    },
    {
      label: readOnly ?? "Edit",
      icon: readOnly ? "i-lucide-lock" : "i-lucide-pencil",
      disabled: readOnly !== null,
      action: () => startEdit(row, col),
    },
  ]

  if (readOnly === null && nullable && value !== null) {
    items.push({
      label: "Set NULL",
      icon: "i-lucide-circle-slash",
      action: () => setNull(row, col),
    })
  }

  if (isModified(row, col)) {
    items.push({
      label: "Revert",
      icon: "i-lucide-undo-2",
      action: () => revert(row, col),
    })
  }

  items.push({
    label: readOnly ? "View" : "View and Edit",
    icon: "i-lucide-maximize-2",
    action: () => (viewing.value = { row, col }),
  })

  return items
})

function openMenu(event: MouseEvent, row: number, col: number) {
  if (editingCol(row) === col) return
  menu.value = { event, row, col }
}

// Cmd on macOS, where ctrl+click is a right click and opens the context menu instead
function onCellClick(event: MouseEvent, row: number, col: number) {
  if (event.ctrlKey || event.metaKey) viewing.value = { row, col }
}

const viewer = computed(() => {
  const target = viewing.value
  if (!target) return null
  const { row, col } = target
  const { name, type_name } = props.columnMeta[col]
  const value = displayedValue(row, col)
  const text = viewerText(value, type_name, isModified(row, col))
  const readOnly = readOnlyReasons.value[col] ?? null
  const nullable = !props.columnMeta[col].source?.not_null
  return { row, col, name, type_name, value, text, readOnly, nullable }
})

function saveViewer(text: string) {
  const target = viewer.value
  if (!target) return
  setCell(target.row, target.col, compactViewerText(text, target.type_name))
  viewing.value = null
}

function setViewerNull() {
  const target = viewer.value
  if (!target) return
  setNull(target.row, target.col)
  viewing.value = null
}
</script>

<template>
  <div ref="scroller" flex-1 min-h-0 overflow-auto bg-pf-bg>
    <!-- Separate borders: WebKitGTK, the Linux webview, drops sticky headers on collapsed-border tables -->
    <table class="text-ui border-separate border-spacing-0" w-full text-left>
      <thead>
        <tr>
          <th class="head-cell" w-11 px-2.5 text-right text-pf-dim font-medium>#</th>
          <th
            v-for="(col, j) in columnMeta"
            :key="col.name"
            class="head-cell"
            px-3
            border-l
            border-l-pf-hover
            font-semibold
            text-pf-strong
            whitespace-nowrap
            :class="columnStyles[j].align"
          >
            {{ col.name }} <span text-pf-faint font-normal>{{ col.type_name }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, i) in rows"
          :key="i"
          v-memo="[row, editingCol(i), pendingByRow.get(i)]"
          class="body-row"
          hover:bg-pf-hover
          :class="i % 2 ? 'zebra-row' : ''"
        >
          <td py-1.5 px-2.5 text-right text-pf-dim>{{ i + 1 }}</td>
          <template v-for="(_, j) in row" :key="j">
            <td v-if="editingCol(i) === j" p-0 min-w-40 max-w-xs border-l border-l-pf-hover>
              <ResultsCellEditor
                :initial-text="initialEditorText(i, j)"
                :type-name="columnMeta[j].type_name"
                @commit="(text) => commit(i, j, text)"
                @cancel="cancelEdit(i, j)"
              />
            </td>
            <td
              v-else
              py-1.5
              px-3
              border-l
              border-l-pf-hover
              whitespace-nowrap
              :class="cellClass(i, j)"
              @click="onCellClick($event, i, j)"
              @contextmenu.prevent="openMenu($event, i, j)"
            >
              <!-- max-width is ignored on auto-layout table cells, so the wrapper caps the width -->
              <div max-w-xs truncate>{{ previewCellValue(displayedValue(i, j)) }}</div>
            </td>
          </template>
        </tr>
      </tbody>
    </table>

    <ContextMenu
      v-if="menu"
      :key="menu.event.timeStamp"
      :x="menu.event.clientX"
      :y="menu.event.clientY"
      :items="menuItems"
      @close="menu = null"
    />

    <ResultsCellViewer
      :open="viewer !== null"
      :column-name="viewer?.name ?? ''"
      :type-name="viewer?.type_name ?? ''"
      :initial-text="viewer?.text ?? ''"
      :is-null="viewer?.value === null"
      :nullable="viewer?.nullable ?? false"
      :read-only="viewer?.readOnly ?? null"
      @copy="(e) => emit('copy-cell', e, viewer?.value ?? null)"
      @save="saveViewer"
      @set-null="setViewerNull"
      @close="viewing = null"
    />
  </div>
</template>

<style scoped>
/* Sticks to the top while the rows scroll; the line is a shadow so it stays with the cell */
.head-cell {
  position: sticky;
  top: 0;
  z-index: 1;
  padding-top: 7px;
  padding-bottom: 7px;
  background: rgb(var(--pf-bg));
  box-shadow: inset 0 -1px 0 rgb(var(--pf-line));
}

/* Alternate rows sit barely above the background, so the table reads as dark as its header */
/* Integers take the syntax theme's number color, so they read on any background */
.number-cell {
  color: v-bind("syntaxColors.number");
}

.zebra-row {
  background: color-mix(in srgb, rgb(var(--pf-alt)) 43%, rgb(var(--pf-bg)));
}

/* Row lines go on the cells, as rows draw no borders with separate borders */
.body-row > td {
  border-bottom: 1px solid rgb(var(--pf-raised));
}

.edited-cell {
  background: rgb(var(--pf-warn-400) / 0.1);
  box-shadow: inset 0 0 0 1px rgb(var(--pf-warn-400) / 0.55);
}
</style>
