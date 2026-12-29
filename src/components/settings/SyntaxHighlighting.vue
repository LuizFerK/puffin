<script setup lang="ts">
import { computed } from "vue"
import SettingsSection from "./SettingsSection.vue"
import Button from "../Button.vue"
import ThemeCard from "./ThemeCard.vue"
import ColorField from "./ColorField.vue"
import SqlHighlighter from "../SqlHighlighter.vue"
import { useSettingsStore } from "../../stores/settingsStore"
import { CUSTOM_SYNTAX_ID, PUFFIN_SYNTAX_ID, SYNTAX_THEMES, type SyntaxColors } from "../../theme/syntaxThemes"

const { syntaxTheme, customSyntaxColors, syntaxColors, isSyntaxDefault, selectSyntaxTheme, updateSyntaxColor } =
  useSettingsStore()

const SAMPLE_SQL = `-- Top customers this year
SELECT c.name, sum(o.total_cents) AS spent
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'paid'
GROUP BY c.name
ORDER BY spent DESC LIMIT 10;`

const CARD_SQL = `SELECT name, count(*)
FROM users
WHERE plan = 'pro' -- 42`

const TOKENS: { key: keyof SyntaxColors; label: string }[] = [
  { key: "keyword", label: "Keywords" },
  { key: "function", label: "Functions" },
  { key: "string", label: "Strings" },
  { key: "number", label: "Numbers" },
  { key: "comment", label: "Comments" },
  { key: "type", label: "Types" },
  { key: "punct", label: "Punctuation" },
  { key: "ident", label: "Identifiers" },
]

const isCustom = computed(() => syntaxTheme.value === CUSTOM_SYNTAX_ID)
</script>

<template>
  <SettingsSection
    id="syntax"
    title="Syntax highlighting"
    description="Colors for SQL in the editor and previews. Pick a preset, or tune each token with Custom."
  >
    <template #actions>
      <Button
        v-if="!isSyntaxDefault"
        class="text-compact"
        variant="secondary"
        size="26"
        icon="i-lucide-rotate-ccw"
        @click="selectSyntaxTheme(PUFFIN_SYNTAX_ID)"
        >Reset</Button
      >
    </template>

    <div
      role="radiogroup"
      aria-label="Syntax theme"
      grid
      gap-2.5
      p-3
      style="grid-template-columns: repeat(auto-fill, minmax(150px, 1fr))"
    >
      <ThemeCard
        v-for="theme in SYNTAX_THEMES"
        :key="theme.id"
        :name="theme.name"
        :selected="syntaxTheme === theme.id"
        @select="selectSyntaxTheme(theme.id)"
      >
        <SqlHighlighter
          :sql="CARD_SQL"
          :colors="theme.colors"
          class="card-code"
          :style="{ background: theme.background }"
        />
      </ThemeCard>
      <ThemeCard name="Custom" :selected="isCustom" @select="selectSyntaxTheme(CUSTOM_SYNTAX_ID)">
        <SqlHighlighter v-if="customSyntaxColors" :sql="CARD_SQL" :colors="customSyntaxColors" class="card-code" />
        <div v-else h-full flex flex-col items-center justify-center gap-1 text-pf-faint bg-pf-bg class="text-small">
          <span i-lucide-palette text-base></span>
          Starts from the current colors
        </div>
      </ThemeCard>
    </div>

    <div border-t border-pf-line flex flex-wrap>
      <div v-if="isCustom" min-w-0 py-2 style="flex: 1 1 240px">
        <ColorField
          v-for="token in TOKENS"
          :key="token.key"
          :label="token.label"
          :color="syntaxColors[token.key]"
          @change="updateSyntaxColor(token.key, $event)"
        />
      </div>

      <div
        min-w-0
        flex
        flex-col
        bg-pf-bg
        :class="isCustom ? 'border-l border-pf-line rounded-br-10px' : 'rounded-b-10px'"
        style="flex: 999 1 320px"
      >
        <div px-3.5 py-2 border-b border-pf-line text-pf-label class="text-small">preview.sql</div>
        <SqlHighlighter :sql="SAMPLE_SQL" class="preview-code" />
      </div>
    </div>
  </SettingsSection>
</template>

<style scoped>
.preview-code {
  padding: 14px;
  font-size: theme("fontSize.body");
  line-height: 21px;
  overflow-x: auto;
  white-space: pre;
}

.card-code {
  height: 100%;
  padding: 7px 8px;
  font-size: theme("fontSize.micro");
  line-height: 15px;
  white-space: pre;
  overflow: hidden;
  background: rgb(var(--pf-bg));
}
</style>
