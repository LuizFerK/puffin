<script setup lang="ts">
import { computed, ref } from "vue"
import SqlHighlighter from "../SqlHighlighter.vue"
import TargetChip from "../TargetChip.vue"
import { clockTime, leadingKeyword, oneLine } from "../../helpers/historyHelpers"
import type { HistoryQuery } from "../../types"

const props = defineProps<{
  query: HistoryQuery
  expanded: boolean
}>()

defineEmits<{
  toggle: []
  open: []
  delete: []
}>()

const BLUE = "bg-[rgba(96,165,250,0.12)] text-[#93C5FD]"
const AMBER = "bg-[rgba(251,191,36,0.12)] text-[#FCD34D]"
const RED = "bg-[rgba(248,113,113,0.12)] text-[#FCA5A5]"
const GREEN = "bg-pf-accent-bright/12 text-pf-accent-soft"
const VIOLET = "bg-[rgba(192,132,252,0.12)] text-[#D8B4FE]"
const PINK = "bg-[rgba(244,114,182,0.12)] text-[#F9A8D4]"

const KEYWORD_TONES: Record<string, string> = {
  SELECT: BLUE,
  WITH: BLUE,
  TABLE: BLUE,
  VALUES: BLUE,
  SHOW: BLUE,
  UPDATE: AMBER,
  INSERT: AMBER,
  MERGE: AMBER,
  COPY: AMBER,
  DELETE: RED,
  TRUNCATE: RED,
  DROP: RED,
  COMMIT: GREEN,
  END: GREEN,
  EXPLAIN: VIOLET,
  ANALYZE: VIOLET,
  CREATE: PINK,
  ALTER: PINK,
}

const keyword = computed(() => leadingKeyword(props.query.code))
const tone = computed(() => KEYWORD_TONES[keyword.value] ?? "bg-pf-hover text-pf-soft")
const sql = computed(() => oneLine(props.query.code))

const copied = ref(false)

async function copy() {
  await navigator.clipboard.writeText(props.query.code)
  copied.value = true
  setTimeout(() => (copied.value = false), 1200)
}
</script>

<template>
  <div
    class="group"
    py="[11px]"
    px="[16px]"
    border-b
    border-b-solid
    border-pf-hover
    last:border-b-0
    transition-colors
    :class="expanded ? 'bg-pf-accent-bright/4' : 'hover:bg-pf-alt'"
  >
    <div
      grid
      class="grid-cols-[64px_86px_minmax(0,1fr)_200px_auto]"
      gap="[14px]"
      items-center
      cursor-pointer
      role="button"
      tabindex="0"
      :aria-expanded="expanded"
      outline-none
      @click="$emit('toggle')"
      @keydown.enter.self="$emit('toggle')"
      @dblclick="$emit('open')"
    >
      <span text-pf-label>{{ clockTime(query.timestamp) }}</span>
      <span justify-self-start px="[7px]" py="[1px]" rounded="[4px]" text="[10.5px]" font-semibold :class="tone">{{
        keyword
      }}</span>
      <span text-pf-text truncate>{{ sql }}</span>
      <TargetChip
        text-pf-muted
        text="[11.5px]"
        whitespace-nowrap
        :connection-name="query.connectionName"
        :database="query.database"
      />
      <span
        flex
        items-center
        gap="[2px]"
        transition-opacity
        :class="expanded ? 'opacity-100' : 'opacity-55 group-hover:opacity-100 group-focus-within:opacity-100'"
      >
        <button
          type="button"
          :aria-label="copied ? 'Copied' : 'Copy SQL'"
          :title="copied ? 'Copied' : 'Copy SQL'"
          w="[26px]"
          h="[26px]"
          grid
          place-items-center
          border-none
          rounded="[6px]"
          bg-transparent
          text-pf-muted
          cursor-pointer
          hover:bg-pf-hover
          hover:text-pf-text
          @click.stop="copy"
        >
          <span :class="copied ? 'i-lucide-check' : 'i-lucide-copy'" w="[13px]" h="[13px]"></span>
        </button>
        <button
          type="button"
          aria-label="Delete"
          title="Delete"
          w="[26px]"
          h="[26px]"
          grid
          place-items-center
          border-none
          rounded="[6px]"
          bg-transparent
          text-pf-muted
          cursor-pointer
          hover:bg-pf-hover
          class="hover:text-[#FCA5A5]"
          @click.stop="$emit('delete')"
        >
          <span i-lucide-trash w="[13px]" h="[13px]"></span>
        </button>
        <button
          type="button"
          title="Open in a new console tab"
          flex
          items-center
          h="[26px]"
          px="[9px]"
          border-none
          rounded="[6px]"
          bg="emerald-500/10 hover:emerald-500/20"
          text-emerald-400
          text="[11.5px]"
          font-medium
          cursor-pointer
          @click.stop="$emit('open')"
        >
          Open
        </button>
      </span>
    </div>
    <div
      v-if="expanded"
      mt="[12px]"
      mb="[2px]"
      ml="[164px]"
      py="[12px]"
      px="[14px]"
      rounded="[8px]"
      bg-pf-bg
      border
      border-solid
      border-pf-line
      overflow-x-auto
    >
      <SqlHighlighter
        :sql="query.code.trim()"
        class="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[21px] [font-variant-ligatures:none]"
      />
    </div>
  </div>
</template>
