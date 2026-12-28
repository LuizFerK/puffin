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

<!-- Dresses the shared Select as the settings value box: value on the left, unit on the right -->
<template>
  <div class="settings-select" :class="{ 'settings-select--unit': unit }" relative shrink-0>
    <Select
      :model-value="modelValue"
      :options="options"
      :aria-label="label"
      @update:model-value="$emit('update:modelValue', $event)"
    />
    <span v-if="unit" class="settings-select-unit">{{ unit }}</span>
  </div>
</template>

<style scoped>
.settings-select :deep(.select-trigger) {
  min-width: 130px;
  height: 32px;
  padding: 0 10px;
  gap: 10px;
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 7px;
  background: rgb(var(--pf-bg));
  color: rgb(var(--pf-strong));
}

.settings-select :deep(.select-trigger > span) {
  font-size: 12.5px;
  line-height: 1;
}

.settings-select :deep(.select-trigger:hover) {
  border-color: rgb(var(--pf-edge-strong));
  background: rgb(var(--pf-bg));
}

.settings-select :deep(.select-trigger--open) {
  border-color: rgb(var(--pf-accent-bright) / 0.5);
}

.settings-select--unit :deep(.select-trigger) {
  padding-right: 10px;
}

.settings-select--unit :deep(.select-trigger > span) {
  padding-right: 64px;
}

.settings-select-unit {
  position: absolute;
  top: 50%;
  right: 30px;
  transform: translateY(-50%);
  color: rgb(var(--pf-faint));
  font-size: 11px;
  pointer-events: none;
}
</style>
