<script setup lang="ts">
import { computed, ref } from "vue"

export interface VimModeState {
  mode: string
  subMode?: string
}

const props = defineProps<{
  mode: VimModeState
  vim: boolean
  // The statement under the cursor, counted from 1, among the editor's statements
  statement: { index: number; total: number } | null
  cursor: { line: number; column: number } | null
}>()

// Full class strings so UnoCSS can extract them
const MODE_STYLES: Record<string, { label: string; classes: string }> = {
  normal: { label: "NORMAL", classes: "bg-emerald-500 text-pf-ink" },
  insert: { label: "INSERT", classes: "bg-blue-400 text-[#06121F]" },
  visual: { label: "VISUAL", classes: "bg-violet-400 text-[#120A1F]" },
  replace: { label: "REPLACE", classes: "bg-red-400 text-[#1F0707]" },
}

const VISUAL_LABELS: Record<string, string> = {
  linewise: "V-LINE",
  blockwise: "V-BLOCK",
}

const modeStyle = computed(() => {
  const style = MODE_STYLES[props.mode.mode] ?? {
    label: props.mode.mode.toUpperCase(),
    classes: "bg-pf-edge text-pf-soft",
  }
  const label =
    props.mode.mode === "visual" && props.mode.subMode
      ? (VISUAL_LABELS[props.mode.subMode] ?? style.label)
      : style.label
  return { ...style, label }
})

// monaco-vim renders the ex command input, notifications and key buffer in here
const container = ref<HTMLElement | null>(null)

defineExpose({ container })
</script>

<template>
  <div
    class="vim-status-bar h-[26px] shrink-0 flex items-center gap-[14px] px-4 border-b border-solid border-pf-line bg-pf-surface text-[11px] text-pf-label"
  >
    <span
      v-if="vim"
      class="shrink-0 px-1.5 py-px rounded-[3px] text-[10px] leading-[14px] font-bold transition-colors duration-100"
      :class="modeStyle.classes"
    >
      {{ modeStyle.label }}
    </span>
    <span v-if="statement" shrink-0>Statement {{ statement.index }} of {{ statement.total }}</span>
    <!-- monaco-vim renders its ex prompt and messages here -->
    <div
      ref="container"
      class="vim-status-content flex-1 min-w-0 h-full flex items-center whitespace-pre overflow-hidden text-pf-soft"
    ></div>
    <span v-if="cursor" shrink-0>Ln {{ cursor.line }}, Col {{ cursor.column }}</span>
    <span v-if="vim" shrink-0>vim</span>
    <span shrink-0>PostgreSQL</span>
  </div>
</template>

<style scoped>
/* The ex command prompt (a span holding ":" and the input) takes the rest of the line */
.vim-status-content :deep(span:has(input)) {
  display: flex;
  flex: 1;
  min-width: 0;
}

.vim-status-content :deep(input) {
  flex: 1;
  min-width: 0;
}

/* monaco-vim floats the key buffer right, which flex ignores */
.vim-status-content > :deep(span:last-child) {
  margin-left: auto;
}

.vim-status-bar :deep(input) {
  background: transparent;
  border: none;
  outline: none;
  color: inherit;
  font: inherit;
  padding: 0;
}
</style>
