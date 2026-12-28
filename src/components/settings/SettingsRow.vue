<script setup lang="ts">
defineProps<{
  label: string
  hint: string
  // Rows with a switch are labels, so a click anywhere in the row toggles it
  as?: "label" | "div"
}>()
</script>

<template>
  <component
    :is="as ?? 'div'"
    flex
    items-center
    gap-6
    px-4
    py-3.5
    border-t
    border-pf-line
    first:border-t-0
    :class="as === 'label' ? 'cursor-pointer select-none' : ''"
  >
    <div flex-1 min-w-0>
      <div text-pf-strong>{{ label }}</div>
      <div mt-1 text-pf-muted leading-normal class="text-[11.5px]">{{ hint }}</div>
    </div>
    <slot />
  </component>
</template>
