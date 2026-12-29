<script setup lang="ts">
import type { ThemeTokens } from "../../theme/appThemes"

// A miniature of the app: sidebar, a heading, two lines of text and a primary button
defineProps<{ tokens: ThemeTokens }>()
</script>

<template>
  <div h-full flex :style="{ background: tokens.bg }">
    <div
      w-7
      h-full
      flex
      flex-col
      items-center
      gap-1.5
      pt-2
      :style="{ background: tokens.chrome, borderRight: `1px solid ${tokens.line}` }"
    >
      <span w-3 h-3 rounded-1 :style="{ background: tokens.accent }"></span>
      <span w-3.5 h-1 rounded-full :style="{ background: tokens.faint }"></span>
      <span w-3.5 h-1 rounded-full :style="{ background: tokens.faint }"></span>
    </div>
    <div flex-1 min-w-0 p-2 flex flex-col gap-1.5>
      <span w-14 h-1.5 rounded-full :style="{ background: tokens.title }"></span>
      <div
        flex-1
        rounded-1
        p-1.5
        flex
        flex-col
        gap-1
        :style="{ background: tokens.surface, border: `1px solid ${tokens.line}` }"
      >
        <span w-full h-1 rounded-full :style="{ background: tokens.text }"></span>
        <span class="w-3/5" h-1 rounded-full :style="{ background: tokens.muted }"></span>
      </div>
      <span self-end w-9 h-2.5 rounded-1 :style="{ background: tokens.accent }"></span>
    </div>
  </div>
</template>
