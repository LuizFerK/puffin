<script setup lang="ts">
import Button from "../Button.vue"
import { connectionLabel } from "../../helpers/connectionHelpers"
import type { Connection } from "../../types"

defineProps<{
  connection: Connection
  isActive: boolean
  color: string
  indented: boolean
}>()

defineEmits<{
  select: []
  delete: []
}>()
</script>

<template>
  <div
    class="group"
    p-4
    py-2
    rounded-xl
    border
    transition-all
    cursor-pointer
    flex
    items-center
    gap-4
    @click="$emit('select')"
    :title="isActive
      ? 'Default connection for new console tabs'
      : 'Make this the default connection for new console tabs. Open tabs keep their own connection.'"
    :class="{
      'ml-4': indented,
      'bg-emerald-500/5 border-emerald-500/30 shadow-[0_0_15px_rgba(16,185,129,0.05)]':
        isActive,
      'bg-transparent border-gray-800/60 hover:bg-gray-800/30 hover:border-gray-700':
        !isActive,
    }"
  >
    <div
      min-w-10
      h-10
      rounded-lg
      flex
      items-center
      justify-center
      :style="{ color: color, backgroundColor: color + '1a' }"
    >
      <div i-lucide-server></div>
    </div>

    <div flex-1 flex flex-col w-10>
      <span font-medium text-gray-200 text-base flex items-center gap-1.5
        >{{ connectionLabel(connection) }}
        <span
          v-if="connection.ssl"
          i-lucide-lock
          text-xs
          text-gray-500
          title="Requires TLS"
        ></span
      ></span>
      <span text-sm text-gray-500 font-mono mt-0.5 truncate
        >{{ connection.host }}:{{ connection.port }}/{{
          connection.database
        }}</span
      >
    </div>

    <div flex items-center gap-3 mr-2>
      <div opacity-0 group-hover:opacity-100 transition-opacity>
        <Button
          icon="i-lucide-trash"
          variant="ghost-danger"
          class="px-2!"
          @click.stop="$emit('delete')"
        />
      </div>
      <span v-if="isActive" text-xs text-emerald-500>Default</span>
      <div
        transition-colors
        :class="
          isActive
            ? 'text-emerald-500'
            : 'text-emerald-600/60 group-hover:text-emerald-500/80'
        "
      >
        <div i-lucide-plug text-sm></div>
      </div>
    </div>
  </div>
</template>
