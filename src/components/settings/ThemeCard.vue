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
    border-solid
    text-left
    cursor-pointer
    transition-colors
    :class="
      selected
        ? 'border-emerald-500/60 bg-emerald-500/6'
        : 'border-pf-line bg-transparent hover:border-pf-edge hover:bg-pf-hover/50'
    "
    @click="$emit('select')"
  >
    <div w-full h-17 rounded-6px overflow-hidden border border-solid class="border-pf-overlay/6">
      <slot />
    </div>
    <div flex items-center gap-1.5 px-0.5 min-w-0>
      <span flex-1 truncate class="text-[12px]" :class="selected ? 'text-pf-title' : 'text-pf-text'">{{ name }}</span>
      <span v-if="selected" i-lucide-check text-emerald-400 class="text-[13px]" shrink-0></span>
    </div>
  </button>
</template>
