<script setup lang="ts">
defineProps<{
  name: string
  selected: boolean
}>()

defineEmits<{ select: [] }>()
</script>

<template>
  <button
    type="button"
    role="radio"
    :aria-checked="selected"
    flex
    flex-col
    gap-2
    p-2
    rounded-9px
    border
    text-left
    cursor-pointer
    transition-colors
    :class="
      selected
        ? 'border-pf-accent/60 bg-pf-accent/6'
        : 'border-pf-line bg-transparent hover:border-pf-edge hover:bg-pf-hover/50'
    "
    @click="$emit('select')"
  >
    <div w-full h-17 rounded-6px overflow-hidden border class="border-pf-overlay/6">
      <slot />
    </div>
    <div flex items-center gap-1.5 px-0.5 min-w-0>
      <span flex-1 truncate class="text-ui" :class="selected ? 'text-pf-title' : 'text-pf-text'">{{ name }}</span>
      <span v-if="selected" i-lucide-check text-pf-accent-bright class="text-medium" shrink-0></span>
    </div>
  </button>
</template>
