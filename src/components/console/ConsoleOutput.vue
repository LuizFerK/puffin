<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from "vue"
import { isCancelled, type ChangeFate, type OutputEntry } from "../../composables/useConsoleOutput"
import { formatTime } from "../../helpers/dateHelpers"
import { oneLine } from "../../helpers/historyHelpers"
import { plural } from "../../helpers/stringHelpers"
import { useCopyFeedback } from "../../composables/useCopyFeedback"
import { useScrollMemory } from "../../composables/useScrollMemory"
import PgErrorMessage from "./PgErrorMessage.vue"

const props = defineProps<{ entries: OutputEntry[] }>()
const emit = defineEmits<{ "append-sql": [sql: string] }>()

const FATE_CLASS: Record<ChangeFate, string> = {
  uncommitted: "text-warn-400",
  aborted: "text-danger-400",
  committed: "text-pf-accent-bright",
  "rolled back": "text-pf-muted",
}

const FATE_TITLE: Record<ChangeFate, string> = {
  uncommitted: "Made inside the open transaction; it is only saved once the transaction commits",
  aborted: "The transaction failed, so this change can only be rolled back",
  committed: "Saved when its transaction committed",
  "rolled back": "Undone when its transaction rolled back",
}

// The mark and color of a command: how it ended, or what became of its change
function status(entry: OutputEntry) {
  if (isCancelled(entry.error)) return { mark: "⊘", color: "text-warn-400" }
  if (entry.error) return { mark: "✕", color: "text-danger-400" }
  if (entry.fate === "uncommitted") return { mark: "●", color: "text-warn-400" }
  if (entry.fate === "aborted") return { mark: "●", color: "text-danger-400" }
  if (entry.fate === "rolled back") return { mark: "↺", color: "text-pf-muted" }
  return { mark: "✓", color: "text-pf-accent-bright" }
}

function summary(entry: OutputEntry) {
  if (isCancelled(entry.error)) return "Cancelled"
  if (entry.error) return "Error"
  if (entry.rowCount === undefined) return ""
  return entry.shownRows === undefined
    ? plural(entry.rowCount, "row")
    : `${entry.shownRows} of ${plural(entry.rowCount, "row")}`
}

function summaryClass(entry: OutputEntry) {
  if (entry.shownRows !== undefined && !entry.error) return "text-warn-400"
  return status(entry).color
}

const list = ref<HTMLElement | null>(null)
useScrollMemory(list)
const { copied: copiedId, copy } = useCopyFeedback<number>()

const scrollToEnd = () => list.value?.scrollTo({ top: list.value.scrollHeight })

// Follows new entries unless the user scrolled up to read older ones
watch(
  () => props.entries[props.entries.length - 1]?.id,
  async () => {
    const el = list.value
    const following = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 40
    await nextTick()
    if (following) scrollToEnd()
  },
)

onMounted(scrollToEnd)
</script>

<template>
  <div class="text-ui leading-[18px]" ref="list" flex-1 min-h-0 overflow-y-auto py-2>
    <div v-if="!entries.length" h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-pf-faint>
      <div i-lucide-scroll-text text-2xl text-pf-dim></div>
      <span>Statements run in this tab, their row counts and server messages show up here</span>
    </div>

    <template v-for="entry in entries" :key="entry.id">
      <div class="text-small" v-if="entry.kind === 'target'" flex items-center gap-2 px-4 pt-3 pb-1.5 text-pf-faint>
        <div i-lucide-database shrink-0></div>
        <span shrink-0>{{ entry.text }}</span>
        <div flex-1 h-px bg-pf-line></div>
      </div>

      <div v-else-if="entry.kind === 'event'" class="output-row" border-b border-b-pf-raised>
        <span text-pf-faint>{{ formatTime(entry.at) }}</span>
        <span text-warn-400>!</span>
        <span col-span-3 text-warn-400>{{ entry.text }}</span>
      </div>

      <div v-else class="group output-row" border-b border-b-pf-raised hover:bg-pf-hover>
        <span text-pf-faint>{{ formatTime(entry.at) }}</span>
        <span :class="status(entry).color">{{ status(entry).mark }}</span>
        <span min-w-0 truncate text-pf-text :title="entry.text">{{ oneLine(entry.text) }}</span>
        <span class="text-small" flex items-center gap-1.5 whitespace-nowrap>
          <span v-if="summary(entry)" :class="summaryClass(entry)">{{ summary(entry) }}</span>
          <template v-if="entry.elapsedMs !== undefined">
            <span v-if="summary(entry)" text-pf-dim>·</span>
            <span text-pf-muted>{{ entry.elapsedMs }} ms</span>
          </template>
          <template v-if="entry.fate">
            <span v-if="summary(entry) || entry.elapsedMs !== undefined" text-pf-dim>·</span>
            <span :class="FATE_CLASS[entry.fate]" :title="FATE_TITLE[entry.fate]">{{ entry.fate }}</span>
          </template>
        </span>
        <span flex items-center gap-0.5 w-13 justify-end opacity-0 group-hover:opacity-100 transition-opacity>
          <template v-if="entry.sql">
            <button
              type="button"
              class="output-action"
              :title="copiedId === entry.id ? 'Copied!' : 'Copy the statement'"
              @click="copy(entry.sql!, entry.id)"
            >
              <div :class="copiedId === entry.id ? 'i-lucide-check text-pf-accent-bright' : 'i-lucide-copy'"></div>
            </button>
            <button
              type="button"
              class="output-action"
              title="Append the statement to the editor"
              @click="emit('append-sql', entry.sql!)"
            >
              <div i-lucide-text-cursor-input></div>
            </button>
          </template>
        </span>
        <div v-if="(entry.error && !isCancelled(entry.error)) || entry.notices?.length" col-start-3 col-span-3>
          <div v-if="entry.error && !isCancelled(entry.error)" flex flex-col>
            <PgErrorMessage :error="entry.error" compact />
          </div>
          <div
            v-for="(notice, i) in entry.notices"
            :key="i"
            whitespace-pre-wrap
            :class="notice.severity === 'WARNING' ? 'text-warn-400' : 'text-pf-muted'"
          >
            {{ notice.severity }}: {{ notice.message
            }}<template v-if="notice.detail"> <br />{{ notice.detail }}</template
            ><template v-if="notice.hint"> <br />Hint: {{ notice.hint }}</template>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.output-row {
  display: grid;
  grid-template-columns: 76px 22px minmax(0, 1fr) auto auto;
  column-gap: 8px;
  row-gap: 2px;
  align-items: baseline;
  padding: 7px 16px;
}

.output-action {
  display: grid;
  place-items: center;
  padding: 4px;
  border-radius: 4px;
  background: transparent;
  color: rgb(var(--pf-faint));
  cursor: pointer;
}

.output-action:hover {
  background: rgb(var(--pf-line));
  color: rgb(var(--pf-strong));
}
</style>
