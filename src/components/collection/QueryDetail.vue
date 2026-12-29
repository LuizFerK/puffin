<script setup lang="ts">
import { computed, ref } from "vue"
import SqlHighlighter from "../SqlHighlighter.vue"
import TargetChip from "../TargetChip.vue"
import { savedDate } from "../../helpers/historyHelpers"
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

const copied = ref(false)

async function copy() {
  await navigator.clipboard.writeText(props.query.code)
  copied.value = true
  setTimeout(() => (copied.value = false), 1200)
}
</script>

<template>
  <section flex-1 min-w-0 flex flex-col bg-pf-surface>
    <header flex flex-wrap items-center gap="[12px]" px="[28px]" py="[24px]" border-b border-b-solid border-pf-line>
      <div class="flex-[1_1_260px]" min-w-0>
        <div text-pf-label text="[10.5px]" tracking="[0.06em]">SAVED QUERY</div>
        <h2 m-0 mt="[6px]" text-pf-title text="[18px]" font-semibold truncate :title="query.name">{{ query.name }}</h2>
        <div flex flex-wrap items-center gap="[14px]" mt="[10px]" text-pf-muted text="[11.5px]">
          <TargetChip :connection-name="query.connectionName" :database="query.database" />
          <span>Saved {{ savedDate(query.date, true) }}</span>
          <span v-if="openTabs">Opened in {{ openTabs }} {{ openTabs === 1 ? "tab" : "tabs" }}</span>
        </div>
      </div>
      <button
        type="button"
        aria-label="Delete"
        title="Delete"
        w="[34px]"
        h="[34px]"
        grid
        place-items-center
        border
        border-solid
        border-pf-edge
        rounded="[7px]"
        bg-transparent
        text="[#F87171]"
        cursor-pointer
        class="hover:bg-[rgba(248,113,113,0.08)]"
        @click="$emit('delete')"
      >
        <span i-lucide-trash-2 w="[15px]" h="[15px]"></span>
      </button>
      <button
        type="button"
        flex
        items-center
        gap="[7px]"
        h="[34px]"
        px="[12px]"
        border
        border-solid
        border-pf-edge
        rounded="[7px]"
        bg-transparent
        text-pf-text
        text="[12.5px]"
        cursor-pointer
        hover:bg-pf-hover
        @click="copy"
      >
        <span :class="copied ? 'i-lucide-check' : 'i-lucide-copy'" w="[15px]" h="[15px]"></span
        >{{ copied ? "Copied" : "Copy SQL" }}
      </button>
      <button
        type="button"
        flex
        items-center
        gap="[7px]"
        h="[34px]"
        px="[14px]"
        border-none
        rounded="[7px]"
        bg="emerald-500/10 hover:emerald-500/20"
        text-emerald-400
        text="[12.5px]"
        font-medium
        cursor-pointer
        @click="$emit('open')"
      >
        <span i-lucide-terminal w="[15px]" h="[15px]"></span>Open in console
      </button>
    </header>

    <div flex-1 min-h-0 overflow-auto py="[20px]" bg-pf-bg text="[13px]" leading="[21px]">
      <div flex min-w-max>
        <div aria-hidden="true" w="[36px]" pr="[12px]" shrink-0 text-right text-pf-dim select-none>
          <div v-for="n in lineCount" :key="n">{{ n }}</div>
        </div>
        <SqlHighlighter :sql="code" class="whitespace-pre font-mono pr-7 [font-variant-ligatures:none]" />
      </div>
    </div>

    <footer
      flex
      flex-wrap
      gap="[16px]"
      px="[28px]"
      py="[12px]"
      border-t
      border-t-solid
      border-pf-line
      text-pf-label
      text="[11px]"
    >
      <span
        >{{ lineCount }} {{ lineCount === 1 ? "line" : "lines" }} · {{ statementCount }}
        {{ statementCount === 1 ? "statement" : "statements" }}</span
      >
      <div flex-1></div>
      <span>Saving from a console tab updates this query when the name is unchanged</span>
    </footer>
  </section>
</template>
