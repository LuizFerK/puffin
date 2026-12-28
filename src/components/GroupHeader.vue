<script setup lang="ts">
withDefaults(
  defineProps<{
    name: string
    count: number | string
    // pill: the count in a rounded badge; text: plain dim text, e.g. "6 queries"
    countStyle?: "pill" | "text"
  }>(),
  { countStyle: "pill" },
)
</script>

<!-- Spacing comes from the caller so each list keeps its own rhythm -->
<template>
  <div flex items-center gap="[10px]">
    <span text-pf-soft font-semibold truncate>{{ name }}</span>
    <span
      v-if="countStyle === 'pill'"
      shrink-0
      px="[6px]"
      rounded="[8px]"
      bg-pf-hover
      text-pf-muted
      text="[10.5px]"
    >{{ count }}</span>
    <span v-else shrink-0 text-pf-faint text="[11px]">{{ count }}</span>
    <div flex-1 h-px bg-pf-line></div>
  </div>
</template>
