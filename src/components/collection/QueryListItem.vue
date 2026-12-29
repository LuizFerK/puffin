<script setup lang="ts">
import { computed } from "vue"
import TargetChip from "../TargetChip.vue"
import { oneLine, savedDate } from "../../helpers/historyHelpers"
import type { SavedQuery } from "../../types"

const props = defineProps<{
  query: SavedQuery
  isActive: boolean
  color: string
}>()

defineEmits<{
  select: []
  open: []
}>()

const sql = computed(() => oneLine(props.query.code))
</script>

<template>
  <button
    type="button"
    block
    w-full
    text-left
    p="[12px]"
    mb="[4px]"
    rounded="[8px]"
    border
    border-solid
    cursor-pointer
    outline-none
    transition-colors
    focus-visible:border-emerald-500
    :class="
      isActive
        ? 'border-pf-accent-bright/35 bg-pf-accent-bright/5'
        : 'border-transparent bg-transparent hover:bg-pf-surface'
    "
    title="Double-click to open in the console"
    @click="$emit('select')"
    @dblclick="$emit('open')"
  >
    <span flex items-center gap="[8px]" min-w-0>
      <span w="[7px]" h="[7px]" rounded-full shrink-0 :style="{ background: color }"></span>
      <span flex-1 min-w-0 text-pf-title font-medium truncate>{{ query.name }}</span>
      <span shrink-0 text-pf-faint text="[11px]">{{ savedDate(query.date) }}</span>
    </span>
    <span block mt="[5px]" pl="[15px]" text-pf-muted text="[11.5px]" truncate>{{ sql }}</span>
    <TargetChip
      mt="[6px]"
      pl="[15px]"
      text-pf-faint
      text="[11px]"
      :dot="false"
      :connection-name="query.connectionName"
      :database="query.database"
    />
  </button>
</template>
