<script setup lang="ts">
import { computed } from "vue"
import Button from "../Button.vue"
import SqlHighlighter from "../SqlHighlighter.vue"
import TargetChip from "../TargetChip.vue"
import { useCopyFeedback } from "../../composables/useCopyFeedback"
import { savedDate } from "../../helpers/historyHelpers"
import { plural } from "../../helpers/stringHelpers"
import { splitStatements } from "../../sql/completion/statement"
import type { SavedQuery } from "../../types"

const props = defineProps<{
  query: SavedQuery
  openTabs: number
}>()

defineEmits<{
  open: []
  delete: []
}>()

const code = computed(() => props.query.code.replace(/\s+$/, ""))
const lineCount = computed(() => code.value.split("\n").length)
const statementCount = computed(() => splitStatements(code.value).filter((s) => s.tokens.length > 0).length)

const { copied, copy } = useCopyFeedback(1200)
</script>

<template>
  <section flex-1 min-w-0 flex flex-col bg-pf-surface>
    <header flex flex-wrap items-center gap="[12px]" px="[28px]" py="[24px]" border-b border-pf-line>
      <div class="flex-[1_1_260px]" min-w-0>
        <div text-pf-label text="caption" tracking="[0.06em]">SAVED QUERY</div>
        <h2 m-0 mt="[6px]" text-pf-title text="heading" font-semibold truncate :title="query.name">{{ query.name }}</h2>
        <div flex flex-wrap items-center gap="[14px]" mt="[10px]" text-pf-muted text="compact">
          <TargetChip :connection-name="query.connectionName" :database="query.database" />
          <span>Saved {{ savedDate(query.date, true) }}</span>
          <span v-if="openTabs">Opened in {{ plural(openTabs, "tab") }}</span>
        </div>
      </div>
      <Button
        size="34"
        variant="secondary"
        danger
        icon="i-lucide-trash-2"
        aria-label="Delete"
        title="Delete"
        @click="$emit('delete')"
      />
      <Button size="34" variant="outline" :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" @click="copy(query.code)">
        {{ copied ? "Copied" : "Copy SQL" }}
      </Button>
      <Button size="34" variant="solid" icon="i-lucide-terminal" @click="$emit('open')">Open in console</Button>
    </header>

    <div flex-1 min-h-0 overflow-auto py="[20px]" bg-pf-bg text="medium" leading="[21px]">
      <div flex min-w-max>
        <div aria-hidden="true" w="[36px]" pr="[12px]" shrink-0 text-right text-pf-dim select-none>
          <div v-for="n in lineCount" :key="n">{{ n }}</div>
        </div>
        <SqlHighlighter :sql="code" class="whitespace-pre font-mono pr-7 [font-variant-ligatures:none]" />
      </div>
    </div>

    <footer flex flex-wrap gap="[16px]" px="[28px]" py="[12px]" border-t border-pf-line text-pf-label text="small">
      <span>{{ plural(lineCount, "line") }} · {{ plural(statementCount, "statement") }}</span>
      <div flex-1></div>
      <span>Saving from a console tab updates this query when the name is unchanged</span>
    </footer>
  </section>
</template>
