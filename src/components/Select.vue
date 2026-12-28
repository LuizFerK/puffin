<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue"

interface Option {
  value: string | number
  label: string
  group?: string
  color?: string
}

const props = defineProps<{
  modelValue: string | number
  options: Option[]
  disabled?: boolean
  ariaLabel?: string
  compact?: boolean
  // Borderless trigger, for selects that sit inside a group that draws the border
  ghost?: boolean
  // Leaves the arrow out, e.g. for the first of two selects that read as one control
  noChevron?: boolean
}>()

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

function onClickOutside(e: MouseEvent) {
  if (selectRef.value && !selectRef.value.contains(e.target as Node)) {
    isOpen.value = false
  }
}

onMounted(() => document.addEventListener("mousedown", onClickOutside))
onBeforeUnmount(() => document.removeEventListener("mousedown", onClickOutside))
</script>

<template>
  <div ref="selectRef" class="select-root" :class="{ 'select--compact': compact, 'select--ghost': ghost }" relative>
    <!-- Trigger -->
    <button
      @click="toggle"
      :disabled="disabled"
      :aria-label="ariaLabel"
      :aria-expanded="isOpen && !disabled"
      class="select-trigger disabled:opacity-50"
      :class="{ 'select-trigger--open': isOpen }"
    >
      <span class="select-label">
        <span v-if="selectedOption()?.color" class="select-dot" :style="{ background: selectedOption()?.color }" />
        {{ selectedLabel() }}
      </span>
      <div
        v-if="!noChevron"
        i-lucide-chevron-down
        class="select-chevron"
        transition-transform
        duration-150
        :class="{ 'rotate-180': isOpen }"
      ></div>
    </button>

    <!-- Dropdown -->
    <Transition name="dropdown">
      <div v-if="isOpen && !disabled" class="select-dropdown">
        <template v-for="(opt, index) in options" :key="opt.value">
          <div v-if="opt.group && opt.group !== options[index - 1]?.group" class="select-group">
            {{ opt.group }}
          </div>
          <button
            class="select-option"
            :class="{ 'select-option--active': opt.value === modelValue }"
            @click="select(opt.value)"
          >
            <span flex items-center gap-2>
              <span v-if="opt.color" class="select-dot" :style="{ background: opt.color }" />
              {{ opt.label }}
            </span>
            <div
              v-if="opt.value === modelValue"
              i-lucide-check
              text-emerald-400
              text-xs
            ></div>
          </button>
        </template>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.select-root {
  flex-shrink: 0;
}

.select-trigger {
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
  font-size: 12.5px;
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

.select-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  min-width: 100%;
  background: rgb(var(--pf-raised));
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 8px;
  padding: 4px;
  z-index: 50;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
  max-height: min(20rem, 65vh);
  overflow-y: auto;
}

.select-group {
  border-top: 1px solid rgb(var(--pf-divider));
  margin-top: 4px;
  padding: 7px 10px 3px;
  color: rgb(var(--pf-faint));
  font-size: 11px;
  line-height: 16px;
  font-weight: 600;
}

.select-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 7px 10px;
  background: transparent;
  border: none;
  border-radius: 5px;
  color: rgb(var(--pf-soft));
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  transition:
    background-color 0.1s ease,
    color 0.1s ease;
  white-space: nowrap;
  outline: none;
}

.select-option:hover {
  background: rgb(var(--pf-hover));
  color: rgb(var(--pf-strong));
}

.select-option--active {
  color: rgb(var(--pf-strong));
}

.select--ghost .select-trigger {
  background: transparent;
  border-color: transparent;
}

.select--ghost .select-trigger:hover {
  background: rgb(var(--pf-overlay) / 0.04);
  border-color: transparent;
}

.select--compact .select-trigger {
  gap: 6px;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  min-width: 0;
}

.select--compact .select-label {
  gap: 8px;
  font-size: 12.5px;
}

.select--compact .select-option {
  padding: 6px 9px;
  font-size: 12px;
}

.select--compact .select-group {
  padding: 6px 9px 2px;
  font-size: 11px;
}

/* Transition */
.dropdown-enter-active,
.dropdown-leave-active {
  transition:
    opacity 0.12s ease,
    transform 0.12s ease;
}
.dropdown-enter-from,
.dropdown-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
