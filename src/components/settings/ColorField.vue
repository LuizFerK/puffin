<script setup lang="ts">
import ColorPicker from "../ColorPicker.vue"

defineProps<{
  label: string
  hint?: string
  color: string
}>()

defineEmits<{ change: [color: string] }>()
</script>

<template>
  <div flex items-center gap-3 px-4 py-2 min-w-0>
    <ColorPicker :model-value="color" :aria-label="`${label} color`" @update:model-value="$emit('change', $event)" />
    <div flex-1 min-w-0>
      <div text-pf-strong truncate>{{ label }}</div>
      <div v-if="hint" text-pf-faint truncate class="text-[11px]">{{ hint }}</div>
    </div>
    <span text-pf-label class="text-[11px]">{{ color.toUpperCase() }}</span>
  </div>
</template>
