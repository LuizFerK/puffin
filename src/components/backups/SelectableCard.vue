<script setup lang="ts">
defineProps<{
  selected?: boolean
}>()
</script>

<template>
  <button
    flex
    gap-3
    px-3
    py-2.5
    rounded-lg
    text-left
    cursor-pointer
    outline-none
    transition-colors
    duration-150
    :class="selected ? 'bg-pf-accent/5' : 'bg-transparent hover:bg-pf-overlay/3'"
  >
    <slot />
  </button>
</template>
