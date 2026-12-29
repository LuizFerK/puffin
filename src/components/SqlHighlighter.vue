<script setup lang="ts">
import { computed } from "vue"
import { useSettingsStore } from "../stores/settingsStore"
import type { SyntaxColors } from "../theme/syntaxThemes"
import { highlightSql, type HighlightSegment } from "../sql/highlight"

const props = defineProps<{
  sql: string
  class?: string
  // Overrides the active syntax theme, for previews of other themes
  colors?: SyntaxColors
}>()

const { syntaxColors } = useSettingsStore()

type Category = HighlightSegment["category"]

const colorMap = computed<Record<Category, string>>(() => ({
  ...(props.colors ?? syntaxColors.value),
  ws: "transparent",
}))

function getTokenStyle(category: Category) {
  const color = colorMap.value[category] || colorMap.value.ident
  if (category === "comment") return { color, fontStyle: "italic" }
  if (category === "keyword") return { color, fontWeight: 600 }
  return { color }
}

// Tokens of a category share one style object
const styledTokens = computed(() => {
  const styles = new Map<Category, ReturnType<typeof getTokenStyle>>()
  return highlightSql(props.sql || "").map(({ category, text }) => {
    if (!styles.has(category)) styles.set(category, getTokenStyle(category))
    return { value: text, style: styles.get(category)! }
  })
})
</script>

<template>
  <pre
    :class="props.class"
    style="margin: 0"
  ><span v-for="(tok, i) in styledTokens" :key="i" :style="tok.style">{{ tok.value }}</span></pre>
</template>
