<script setup lang="ts">
import Select from "../Select.vue"

defineProps<{
  modelValue: string | number
  options: { value: string | number; label: string }[]
  label: string
  unit?: string
}>()

defineEmits<{
  "update:modelValue": [value: string | number]
}>()
</script>

<template>
  <Select
    variant="settings"
    :model-value="modelValue"
    :options="options"
    :aria-label="label"
    :suffix="unit"
    @update:model-value="$emit('update:modelValue', $event)"
  />
</template>
