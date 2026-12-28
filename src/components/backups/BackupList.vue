<script setup lang="ts">
import BackupListItem from "./BackupListItem.vue"
import type { Backup } from "../../types"

defineProps<{
  groups: { id: string; name: string; color: string; backups: Backup[] }[]
  total: number
  selectedId: string | null
}>()

defineEmits<{
  select: [id: string]
}>()
</script>

<template>
  <div min-w-0 max-w-115 p-4 border-r border-pf-line overflow-y-auto style="flex: 1 1 400px">
    <div v-if="total === 0" flex flex-col items-center gap-2 mt-16 text-center>
      <div i-lucide-archive text-2xl text-pf-dim mb-2></div>
      <p m-0 text-pf-soft>No backups yet</p>
      <p m-0 text-pf-faint class="text-[11.5px]">Click "New backup" to back up a connection.</p>
    </div>

    <section v-for="group in groups" :key="group.id">
      <h3 m-0 flex items-center gap-2 px-2 pt-2.5 pb-2 text-pf-soft font-semibold class="text-[12.5px]">
        <span w-1.75 h-1.75 shrink-0 rounded-full :style="{ background: group.color }"></span>
        <span truncate>{{ group.name }}</span>
        <span text-pf-faint font-normal class="text-[11px]">{{ group.backups.length }}</span>
      </h3>
      <BackupListItem
        v-for="backup in group.backups"
        :key="backup.id"
        :backup="backup"
        :is-active="selectedId === backup.id"
        @select="$emit('select', backup.id)"
      />
    </section>
  </div>
</template>
