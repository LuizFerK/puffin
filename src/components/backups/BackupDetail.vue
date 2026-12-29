<script setup lang="ts">
import { computed } from "vue"
import Button from "../Button.vue"
import { formatBytes, formatDuration } from "../../helpers/backupHelpers"
import { formatBackupCreated, formatBackupShortDate } from "./format"
import type { Backup } from "../../types"

const props = defineProps<{
  backup: Backup
  color: string
  isRunning: boolean
}>()

defineEmits<{
  restore: []
  delete: []
  reveal: []
}>()

const facts = computed(() => [
  { label: "SIZE", value: formatBytes(props.backup.sizeBytes) },
  { label: "DURATION", value: formatDuration(props.backup.durationMs) },
  { label: "CREATED", value: formatBackupCreated(props.backup.createdAt) },
])

const source = computed(
  () => `${props.backup.connectionName} · ${props.backup.host}:${props.backup.port}/${props.backup.database}`,
)
</script>

<template>
  <div flex flex-col gap-5 shrink-0>
    <div flex flex-wrap items-start gap-3>
      <div min-w-0 style="flex: 1 1 260px">
        <div text-pf-label class="text-caption tracking-[0.06em]">BACKUP</div>
        <h2 m-0 mt-1.5 truncate text-pf-title font-semibold class="text-heading">
          {{ backup.database }} · {{ formatBackupShortDate(backup.createdAt) }}
        </h2>
      </div>
      <Button
        size="34"
        variant="secondary"
        danger
        icon="i-lucide-trash-2"
        title="Delete backup"
        aria-label="Delete backup"
        :disabled="isRunning"
        @click="$emit('delete')"
      />
      <Button size="34" variant="solid" icon="i-lucide-rotate-ccw" :disabled="isRunning" @click="$emit('restore')">
        Restore…
      </Button>
    </div>

    <dl m-0 grid grid-cols-3 gap-px overflow-hidden rounded-10px border border-pf-line bg-pf-line>
      <div v-for="fact in facts" :key="fact.label" min-w-0 px-3.5 py-3 bg-pf-bg>
        <dt text-pf-label class="text-caption tracking-[0.06em]">{{ fact.label }}</dt>
        <dd m-0 mt-1.25 truncate text-pf-title font-semibold>{{ fact.value }}</dd>
      </div>
    </dl>

    <dl m-0 flex flex-col gap-2 text-pf-muted class="text-compact">
      <div flex gap-2.5 min-w-0>
        <dt w-22.5 shrink-0 text-pf-label>Source</dt>
        <dd m-0 min-w-0 flex items-center gap-1.5 text-pf-text>
          <span w-1.5 h-1.5 shrink-0 rounded-full :style="{ background: color }"></span>
          <span truncate :title="source">{{ source }}</span>
        </dd>
      </div>
      <div flex gap-2.5 min-w-0>
        <dt w-22.5 shrink-0 text-pf-label>Format</dt>
        <dd m-0 text-pf-text>pg_dump custom archive</dd>
      </div>
      <div flex gap-2.5 min-w-0>
        <dt w-22.5 shrink-0 text-pf-label>File</dt>
        <dd m-0 min-w-0>
          <button
            type="button"
            max-w-full
            p-0
            flex
            items-center
            gap-1.5
            text-left
            text-pf-text
            cursor-pointer
            hover:text-pf-title
            :title="`Show ${backup.path} in the file manager`"
            @click="$emit('reveal')"
          >
            <span truncate>{{ backup.path }}</span>
            <span i-lucide-external-link shrink-0 text-pf-faint class="text-small"></span>
          </button>
        </dd>
      </div>
    </dl>
  </div>
</template>
