<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { isCancelled, type ChangeFate, type OutputEntry } from "../../composables/useConsoleOutput"
import { formatTime } from "../../helpers/dateHelpers"
import { capitalize } from "../../helpers/stringHelpers"

const props = defineProps<{ entries: OutputEntry[] }>()
const emit = defineEmits<{ "append-sql": [sql: string] }>()

const FATE_CLASS: Record<ChangeFate, string> = {
  uncommitted: "text-amber-400 bg-amber-500/10",
  aborted: "text-red-400 bg-red-500/10",
  committed: "text-emerald-400 bg-emerald-500/10",
  "rolled back": "text-gray-400 bg-white/5",
}

const FATE_TITLE: Record<ChangeFate, string> = {
  uncommitted: "Made inside the open transaction; it is only saved once the transaction commits",
  aborted: "The transaction failed, so this change can only be rolled back",
  committed: "Saved when its transaction committed",
  "rolled back": "Undone when its transaction rolled back",
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

function summary(entry: OutputEntry) {
  if (isCancelled(entry.error)) return "Cancelled"
  if (entry.error) return "Error"
  if (entry.rowCount === undefined) return ""
  return entry.shownRows === undefined ? plural(entry.rowCount, "row") : `${entry.shownRows} of ${plural(entry.rowCount, "row")}`
}

function summaryClass(entry: OutputEntry) {
  if (isCancelled(entry.error)) return "text-amber-400"
  if (entry.error) return "text-red-400"
  return entry.shownRows === undefined ? "text-gray-300" : "text-amber-400"
}

const oneLine = (sql: string) => sql.replace(/\s+/g, " ").trim()

const list = ref<HTMLElement | null>(null)
const copiedId = ref<number | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function copy(entry: OutputEntry) {
  await navigator.clipboard.writeText(entry.sql!)
  copiedId.value = entry.id
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copiedId.value = null }, 1500)
}

const scrollToEnd = () => list.value?.scrollTo({ top: list.value.scrollHeight })

// Follows new entries unless the user scrolled up to read older ones
watch(() => props.entries[props.entries.length - 1]?.id, async () => {
  const el = list.value
  const following = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 40
  await nextTick()
  if (following) scrollToEnd()
})

onMounted(scrollToEnd)
onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>

<template>
  <div ref="list" flex-1 min-h-0 overflow-y-auto py-2 font-mono text-xs leading-5 bg="[#0d1117]">
    <div v-if="!entries.length" h-full flex flex-col items-center justify-center gap-2 text-gray-600 font-sans>
      <div i-lucide-scroll-text text-3xl text-gray-800></div>
      <span text-sm>Statements run in this tab, their row counts and server messages show up here</span>
    </div>

    <template v-for="entry in entries" :key="entry.id">
      <div v-if="entry.kind === 'target'" flex items-center gap-2 px-4 pt-3 pb-1 text-gray-500>
        <div i-lucide-database shrink-0></div>
        <span shrink-0>{{ entry.text }}</span>
        <div flex-1 h-px bg-gray-800></div>
      </div>

      <div v-else-if="entry.kind === 'event'" flex gap-3 px-4 py-0.5 text-amber-400>
        <span text-gray-600 shrink-0>{{ formatTime(entry.at) }}</span>
        <span>{{ entry.text }}</span>
      </div>

      <div v-else class="group" flex gap-3 px-4 py-0.5 hover:bg-white="/3">
        <span text-gray-600 shrink-0>{{ formatTime(entry.at) }}</span>
        <div flex-1 min-w-0>
          <div flex items-center gap-2 min-w-0>
            <span font-semibold text-gray-200 shrink-0>{{ entry.command }}</span>
            <span v-if="summary(entry)" shrink-0 :class="summaryClass(entry)">{{ summary(entry) }}</span>
            <span v-if="entry.elapsedMs !== undefined" text-gray-600 shrink-0>{{ entry.elapsedMs }} ms</span>
            <span
              v-if="entry.fate" px-1.5 rounded text="[10px]" font-sans font-semibold shrink-0
              :class="FATE_CLASS[entry.fate]" :title="FATE_TITLE[entry.fate]"
            >{{ entry.fate }}</span>
            <span v-if="entry.text !== entry.command" text-gray-500 truncate :title="entry.text">{{ oneLine(entry.text) }}</span>
            <div v-if="entry.sql" ml-auto flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity>
              <button
                type="button" p-1 rounded text-gray-500 hover:text-gray-200 hover:bg-white="/5" cursor-pointer
                :title="copiedId === entry.id ? 'Copied!' : 'Copy the statement'" @click="copy(entry)"
              >
                <div :class="copiedId === entry.id ? 'i-lucide-check text-emerald-400' : 'i-lucide-copy'"></div>
              </button>
              <button
                type="button" p-1 rounded text-gray-500 hover:text-gray-200 hover:bg-white="/5" cursor-pointer
                title="Append the statement to the editor" @click="emit('append-sql', entry.sql!)"
              >
                <div i-lucide-text-cursor-input></div>
              </button>
            </div>
          </div>
          <template v-if="entry.error && !isCancelled(entry.error)">
            <div text-red-400 whitespace-pre-wrap>{{ capitalize(entry.error.detail) }}</div>
            <div v-if="entry.error.hint" text-red-500 opacity-70 whitespace-pre-wrap>{{ entry.error.hint }}</div>
          </template>
          <div
            v-for="(notice, i) in entry.notices" :key="i" whitespace-pre-wrap
            :class="notice.severity === 'WARNING' ? 'text-amber-400' : 'text-gray-400'"
          >
            {{ notice.severity }}: {{ notice.message }}<template v-if="notice.detail">
              <br>{{ notice.detail }}</template><template v-if="notice.hint">
              <br>Hint: {{ notice.hint }}</template>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
