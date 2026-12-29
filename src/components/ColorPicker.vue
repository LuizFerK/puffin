<script setup lang="ts">
import { ref, watch } from "vue"
import Popover from "./Popover.vue"

const props = defineProps<{
  modelValue: string
  ariaLabel?: string
}>()

const emit = defineEmits<{
  "update:modelValue": [value: string]
}>()

const isOpen = ref(false)
const pickerRef = ref<HTMLElement | null>(null)
const hexInput = ref(props.modelValue)

watch(
  () => props.modelValue,
  (v) => (hexInput.value = v),
)

// Preset palette
const presets = [
  "rgb(var(--pf-danger-500))",
  "#f97316",
  "rgb(var(--pf-warn-500))",
  "#eab308",
  "#84cc16",
  "#22c55e",
  "#10b981",
  "#14b8a6",
  "#06b6d4",
  "#0ea5e9",
  "#3b82f6",
  "#6366f1",
  "#8b5cf6",
  "#a855f7",
  "#c084fc",
  "#d946ef",
  "#ec4899",
  "#f43f5e",
  "#fb7185",
  "#fda4af",
  "rgb(var(--pf-warn-400))",
  "#34d399",
  "rgb(var(--pf-info-400))",
  "#9ca3af",
  "#6ee7b7",
  "#ffa348",
  "#d1d5db",
  "#f3f4f6",
]

function selectPreset(color: string) {
  hexInput.value = color
  emit("update:modelValue", color)
}

function handleHexInput() {
  const v = hexInput.value.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(v)) {
    emit("update:modelValue", v)
  }
}

function handleNativeInput(e: Event) {
  const val = (e.target as HTMLInputElement).value
  hexInput.value = val
  emit("update:modelValue", val)
}

function togglePicker() {
  isOpen.value = !isOpen.value
}
</script>

<template>
  <div ref="pickerRef" class="picker-root" relative>
    <!-- Swatch trigger -->
    <button
      type="button"
      class="picker-swatch"
      :style="{ backgroundColor: modelValue }"
      :aria-label="ariaLabel"
      :aria-expanded="isOpen"
      @click="togglePicker"
    >
      <div class="picker-swatch-inner" :class="{ 'picker-swatch-inner--open': isOpen }"></div>
    </button>

    <!-- The native color dialog blurs the window, so blurring mustn't close the popup under it -->
    <Popover
      :open="isOpen"
      :anchor="pickerRef"
      :offset="6"
      panel
      :inside="[pickerRef]"
      :dismiss-on-blur="false"
      @close="isOpen = false"
    >
      <!-- Preset grid -->
      <div class="picker-presets">
        <button
          type="button"
          v-for="color in presets"
          :key="color"
          class="picker-preset"
          :class="{ 'picker-preset--active': color === modelValue }"
          :style="{ backgroundColor: color }"
          @click="selectPreset(color)"
        >
          <div
            v-if="color === modelValue"
            i-lucide-check
            text-white
            text-xs
            style="filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6))"
          ></div>
        </button>
      </div>

      <!-- Divider -->
      <div h-px bg-pf-line my-2></div>

      <!-- Custom color row -->
      <div flex items-center gap-2>
        <!-- Native picker (hidden behind swatch) -->
        <label class="picker-custom-swatch" :style="{ backgroundColor: modelValue }">
          <input type="color" :value="modelValue" @input="handleNativeInput" class="picker-native" />
        </label>
        <input
          v-model="hexInput"
          @change="handleHexInput"
          @keyup.enter="handleHexInput"
          class="picker-hex-input"
          maxlength="7"
          spellcheck="false"
        />
      </div>
    </Popover>
  </div>
</template>

<style scoped>
.picker-root {
  flex-shrink: 0;
}

.picker-swatch {
  display: block;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid rgb(var(--pf-edge));
  cursor: pointer;
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
  transition:
    border-color 0.15s ease,
    transform 0.15s ease;
  outline: none;
  padding: 0;
}

.picker-swatch:hover {
  border-color: rgb(var(--pf-dim));
}

.picker-swatch:focus-visible {
  outline: 2px solid rgb(var(--pf-accent-bright) / 0.6);
  outline-offset: 2px;
}

.picker-presets {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}

.picker-preset {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: 2px solid transparent;
  cursor: pointer;
  transition:
    transform 0.1s ease,
    border-color 0.1s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  outline: none;
}

.picker-preset:hover {
  transform: scale(1.15);
  border-color: rgb(var(--pf-overlay) / 0.2);
}

.picker-preset--active {
  border-color: rgb(var(--pf-overlay) / 0.5);
}

.picker-custom-swatch {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: 1px solid rgb(var(--pf-edge));
  cursor: pointer;
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
}

.picker-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
  border: none;
  padding: 0;
}

.picker-hex-input {
  flex: 1;
  background: rgb(var(--pf-bg));
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 6px;
  color: rgb(var(--pf-strong));
  font-family: inherit;
  font-size: theme("fontSize.ui");
  padding: 6px 10px;
  outline: none;
  transition: border-color 0.15s ease;
  min-width: 0;
}

.picker-hex-input:focus {
  border-color: rgb(var(--pf-accent-bright) / 0.5);
}
</style>
