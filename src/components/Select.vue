<script setup lang="ts">
import { ref } from "vue"
import Popover from "./Popover.vue"

interface Option {
  value: string | number
  label: string
  group?: string
  color?: string
}

// default: a bordered field. inline: borderless and smaller, for selects inside a group that draws the border.
// settings: the value box of a settings row
export type SelectVariant = "default" | "inline" | "settings"

const props = withDefaults(
  defineProps<{
    modelValue: string | number
    options: Option[]
    disabled?: boolean
    ariaLabel?: string
    variant?: SelectVariant
    // Dimmer value, for the secondary half of a two-part control
    muted?: boolean
    // Dim text by the arrow, e.g. the unit of the value
    suffix?: string
    // Gap between the trigger and the dropdown, in pixels
    offset?: number
    // Leaves the arrow out, e.g. for the first of two selects that read as one control
    noChevron?: boolean
  }>(),
  { variant: "default", offset: 4 },
)

const emit = defineEmits<{
  "update:modelValue": [value: string | number]
}>()

const isOpen = ref(false)
const selectRef = ref<HTMLElement | null>(null)

const selectedOption = () => props.options.find((o) => o.value === props.modelValue)
const selectedLabel = () => selectedOption()?.label ?? String(props.modelValue)

function toggle() {
  isOpen.value = !isOpen.value
}

function select(value: string | number) {
  emit("update:modelValue", value)
  isOpen.value = false
}
</script>

<template>
  <div ref="selectRef" class="select-root" :class="[`select--${variant}`, { 'select--muted': muted }]" relative>
    <button
      @click="toggle"
      :disabled="disabled"
      :aria-label="ariaLabel"
      :aria-expanded="isOpen && !disabled"
      class="select-trigger disabled:opacity-50"
      :class="{ 'select-trigger--open': isOpen }"
    >
      <span class="select-label" :class="{ 'select-label--suffixed': suffix }">
        <span v-if="selectedOption()?.color" class="select-dot" :style="{ background: selectedOption()?.color }" />
        {{ selectedLabel() }}
      </span>
      <span v-if="suffix" class="select-suffix">{{ suffix }}</span>
      <div
        v-if="!noChevron"
        i-lucide-chevron-down
        class="select-chevron"
        transition-transform
        duration-150
        :class="{ 'rotate-180': isOpen }"
      ></div>
    </button>

    <Popover
      :open="isOpen && !disabled"
      :anchor="selectRef"
      placement="bottom-end"
      :offset="offset"
      match-width
      :inside="[selectRef]"
      class="max-h-[min(20rem,65vh)] overflow-y-auto"
      @close="isOpen = false"
    >
      <template v-for="(opt, index) in options" :key="opt.value">
        <div
          v-if="opt.group && opt.group !== options[index - 1]?.group"
          class="select-group"
          :class="{ 'select-group--inline': variant === 'inline' }"
        >
          {{ opt.group }}
        </div>
        <button
          class="popover-item select-option"
          :class="{ 'select-option--active': opt.value === modelValue, 'select-option--inline': variant === 'inline' }"
          @click="select(opt.value)"
        >
          <span flex items-center gap-2>
            <span v-if="opt.color" class="select-dot" :style="{ background: opt.color }" />
            {{ opt.label }}
          </span>
          <div v-if="opt.value === modelValue" i-lucide-check text-pf-accent-bright text-xs></div>
        </button>
      </template>
    </Popover>
  </div>
</template>

<style scoped>
.select-root {
  flex-shrink: 0;
}

.select-trigger {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  background: rgb(var(--pf-bg));
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 7px;
  color: rgb(var(--pf-text));
  font: inherit;
  cursor: pointer;
  outline: none;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
  min-width: 100px;
  justify-content: space-between;
}

.select-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: theme("fontSize.body");
  white-space: nowrap;
}

.select-chevron {
  width: 13px;
  height: 13px;
  color: rgb(var(--pf-faint));
  flex-shrink: 0;
}

.select-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.select-trigger:hover {
  border-color: rgb(var(--pf-edge-strong));
  background: rgb(var(--pf-well));
}

.select-trigger--open {
  border-color: rgb(var(--pf-accent-bright) / 0.45);
}

/* Leaves room for the suffix, which sits over the end of the label */
.select-label--suffixed {
  padding-right: 64px;
}

.select-suffix {
  position: absolute;
  top: 50%;
  right: 29px;
  transform: translateY(-50%);
  color: rgb(var(--pf-faint));
  font-size: theme("fontSize.small");
  pointer-events: none;
}

.select--inline .select-trigger {
  gap: 6px;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  min-width: 0;
  background: transparent;
  border-color: transparent;
  color: rgb(var(--pf-strong));
}

.select--inline .select-trigger:hover {
  background: rgb(var(--pf-overlay) / 0.04);
  border-color: transparent;
}

.select--settings .select-trigger {
  min-width: 130px;
  gap: 10px;
  color: rgb(var(--pf-strong));
}

.select--settings .select-label {
  line-height: 1;
}

.select--settings .select-trigger:hover {
  background: rgb(var(--pf-bg));
}

.select--settings .select-trigger--open {
  border-color: rgb(var(--pf-accent-bright) / 0.5);
}

.select--muted .select-trigger {
  color: rgb(var(--pf-soft));
}

.select-group {
  border-top: 1px solid rgb(var(--pf-divider));
  margin-top: 4px;
  padding: 7px 10px 3px;
  color: rgb(var(--pf-faint));
  font-size: theme("fontSize.small");
  line-height: 16px;
  font-weight: 600;
}

.select-group--inline {
  padding: 6px 9px 2px;
}

.select-option {
  gap: 12px;
  padding: 7px 10px;
  color: rgb(var(--pf-soft));
}

.select-option:hover:not(:disabled),
.select-option--active {
  color: rgb(var(--pf-strong));
}

.select-option--inline {
  padding: 6px 9px;
  font-size: theme("fontSize.ui");
}
</style>
