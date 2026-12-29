<script setup lang="ts">
export interface FilterChip {
  value: string | null
  label: string
  color?: string
}

defineProps<{ options: FilterChip[] }>()
const model = defineModel<string | null>({ required: true })
</script>

<template>
  <div flex flex-wrap gap="[6px]" role="group">
    <button
      v-for="option in options"
      :key="option.value ?? ''"
      type="button"
      :aria-pressed="model === option.value"
      flex
      items-center
      gap="[6px]"
      h="[26px]"
      px="[9px]"
      rounded="[13px]"
      text="[11.5px]"
      border
      border-solid
      cursor-pointer
      transition-colors
      :class="
        model === option.value
          ? 'border-pf-accent-bright/40 bg-pf-accent-bright/10 text-pf-accent-soft'
          : 'border-pf-edge bg-transparent text-pf-soft hover:bg-pf-hover'
      "
      @click="model = option.value"
    >
      <span v-if="option.color" w="[6px]" h="[6px]" rounded-full shrink-0 :style="{ background: option.color }"></span>
      {{ option.label }}
    </button>
  </div>
</template>
