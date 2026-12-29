<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { isCancelled, type ChangeFate, type OutputEntry } from "../../composables/useConsoleOutput"
import { formatTime } from "../../helpers/dateHelpers"
import { capitalize } from "../../helpers/stringHelpers"

const props = defineProps<{ entries: OutputEntry[] }>()
const emit = defineEmits<{ "append-sql": [sql: string] }>()

const FATE_CLASS: Record<ChangeFate, string> = {
  uncommitted: "text-amber-400",
  aborted: "text-red-400",
  committed: "text-emerald-400",
  "rolled back": "text-pf-muted",
}

const FATE_TITLE: Record<ChangeFate, string> = {
  uncommitted: "Made inside the open transaction; it is only saved once the transaction commits",
  aborted: "The transaction failed, so this change can only be rolled back",
  committed: "Saved when its transaction committed",
  "rolled back": "Undone when its transaction rolled back",
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

// The mark and color of a command: how it ended, or what became of its change
function status(entry: OutputEntry) {
  if (isCancelled(entry.error)) return { mark: "⊘", color: "text-amber-400" }
  if (entry.error) return { mark: "✕", color: "text-red-400" }
  if (entry.fate === "uncommitted") return { mark: "●", color: "text-amber-400" }
  if (entry.fate === "aborted") return { mark: "●", color: "text-red-400" }
  if (entry.fate === "rolled back") return { mark: "↺", color: "text-pf-muted" }
  return { mark: "✓", color: "text-emerald-400" }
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
  if (entry.shownRows !== undefined && !entry.error) return "text-amber-400"
  return status(entry).color
}

const oneLine = (sql: string) => sql.replace(/\s+/g, " ").trim()

const list = ref<HTMLElement | null>(null)
const copiedId = ref<number | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function copy(entry: OutputEntry) {
  await navigator.clipboard.writeText(entry.sql!)
  copiedId.value = entry.id
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copiedId.value = null
  }, 1500)
}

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
onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>

<template>
  <div class="text-[12px] leading-[18px]" ref="list" flex-1 min-h-0 overflow-y-auto py-2>
    <div v-if="!entries.length" h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-pf-faint>
      <div i-lucide-scroll-text text-2xl text-pf-dim></div>
      <span>Statements run in this tab, their row counts and server messages show up here</span>
    </div>

    <template v-for="entry in entries" :key="entry.id">
      <div class="text-[11px]" v-if="entry.kind === 'target'" flex items-center gap-2 px-4 pt-3 pb-1.5 text-pf-faint>
        <div i-lucide-database shrink-0></div>
        <span shrink-0>{{ entry.text }}</span>
        <div flex-1 h-px bg-pf-line></div>
      </div>

      <div v-else-if="entry.kind === 'event'" class="output-row" border-b border-solid border-b-pf-raised>
        <span text-pf-faint>{{ formatTime(entry.at) }}</span>
        <span text-amber-400>!</span>
        <span col-span-3 text-amber-400>{{ entry.text }}</span>
      </div>

      <div v-else class="group output-row" border-b border-solid border-b-pf-raised hover:bg-pf-hover>
        <span text-pf-faint>{{ formatTime(entry.at) }}</span>
        <span :class="status(entry).color">{{ status(entry).mark }}</span>
        <span min-w-0 truncate text-pf-text :title="entry.text">{{ oneLine(entry.text) }}</span>
        <span class="text-[11px]" flex items-center gap-1.5 whitespace-nowrap>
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
              @click="copy(entry)"
            >
              <div :class="copiedId === entry.id ? 'i-lucide-check text-emerald-400' : 'i-lucide-copy'"></div>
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
          <template v-if="entry.error && !isCancelled(entry.error)">
            <div text-red-400 whitespace-pre-wrap>{{ capitalize(entry.error.detail) }}</div>
            <div v-if="entry.error.hint" text-pf-muted whitespace-pre-wrap>Hint: {{ entry.error.hint }}</div>
          </template>
          <div
            v-for="(notice, i) in entry.notices"
            :key="i"
            whitespace-pre-wrap
            :class="notice.severity === 'WARNING' ? 'text-amber-400' : 'text-pf-muted'"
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
  border: none;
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
