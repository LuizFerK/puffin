<script setup lang="ts">
import type { StatCell } from "../../../sql/explain/view"

defineProps<{ cells: StatCell[] }>()
</script>

<template>
  <div
    grid
    gap-px
    shrink-0
    bg-pf-line
    border-b
    border-pf-line
    :style="{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }"
  >
    <div v-for="cell in cells" :key="cell.label" px-4 py-3 bg-pf-surface min-w-0>
      <div text="[10.5px] pf-label" tracking="[0.06em]">{{ cell.label }}</div>
      <div mt-1 text="[17px] pf-title" font-semibold truncate :title="cell.value">{{ cell.value }}</div>
      <div mt-0.5 text="[11px] pf-muted" truncate :title="cell.note">{{ cell.note || " " }}</div>
    </div>
  </div>
</template>
