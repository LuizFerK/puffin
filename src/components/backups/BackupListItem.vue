<script setup lang="ts">
import { formatBytes, formatDuration } from "../../helpers/backupHelpers"
import { backupAge, formatBackupDate } from "./format"
import type { Backup } from "../../types"

defineProps<{
  backup: Backup
  isActive: boolean
}>()

defineEmits<{
  select: []
}>()
</script>

<template>
  <button
    type="button"
    w-full
    mb-1
    p-2.5
    flex
    items-center
    gap-3
    text-left
    rounded-lg
    border
    border-solid
    cursor-pointer
    transition-colors
    :class="isActive ? 'border-pf-accent-bright/35 bg-pf-accent-bright/5' : 'border-transparent hover:bg-pf-hover/60'"
    :aria-current="isActive ? 'true' : undefined"
    @click="$emit('select')"
  >
    <span w-8.5 h-8.5 shrink-0 grid place-items-center rounded-lg bg-pf-hover text-pf-muted>
      <span i-lucide-archive class="text-[15px]"></span>
    </span>
    <span flex-1 min-w-0>
      <span block truncate text-pf-title font-medium>{{ backup.database }}</span>
      <span block mt-0.75 truncate text-pf-muted class="text-[11.5px]">
        {{ formatBackupDate(backup.createdAt) }} · {{ formatDuration(backup.durationMs) }}
      </span>
    </span>
    <span shrink-0 text-right>
      <span block text-pf-text class="text-[11.5px]">{{ formatBytes(backup.sizeBytes) }}</span>
      <span block mt-0.75 text-pf-faint class="text-[11px]">{{ backupAge(backup.createdAt) }}</span>
    </span>
  </button>
</template>
