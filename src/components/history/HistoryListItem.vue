<script setup lang="ts">
import { computed } from "vue"
import Button from "../Button.vue"
import SqlHighlighter from "../SqlHighlighter.vue"
import TargetChip from "../TargetChip.vue"
import { useCopyFeedback } from "../../composables/useCopyFeedback"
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

const BLUE = "bg-info-400/12 text-info-300"
const AMBER = "bg-warn-400/12 text-warn-300"
const RED = "bg-danger-400/12 text-danger-300"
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

const { copied, copy } = useCopyFeedback(1200)
</script>

<template>
  <div
    class="group"
    py="[11px]"
    px="[16px]"
    border-b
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
      <span justify-self-start px="[7px]" py="[1px]" rounded="[4px]" text="caption" font-semibold :class="tone">{{
        keyword
      }}</span>
      <span text-pf-text truncate>{{ sql }}</span>
      <TargetChip
        text-pf-muted
        text="compact"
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
        <Button
          variant="ghost"
          size="26"
          :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
          :aria-label="copied ? 'Copied' : 'Copy SQL'"
          :title="copied ? 'Copied' : 'Copy SQL'"
          @click.stop="copy(query.code)"
        />
        <Button
          variant="ghost"
          danger
          size="26"
          icon="i-lucide-trash"
          aria-label="Delete"
          title="Delete"
          @click.stop="$emit('delete')"
        />
        <Button
          class="text-compact"
          variant="solid"
          size="26"
          title="Open in a new console tab"
          @click.stop="$emit('open')"
        >
          Open
        </Button>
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
      border-pf-line
      overflow-x-auto
    >
      <SqlHighlighter
        :sql="query.code.trim()"
        class="whitespace-pre-wrap break-words font-mono text-body leading-[21px] [font-variant-ligatures:none]"
      />
    </div>
  </div>
</template>
