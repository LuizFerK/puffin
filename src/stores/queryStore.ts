import { ref, computed } from "vue"
import { lazyStore } from "../helpers/storeHelpers"
import { format } from 'sql-formatter'
import type { SavedQuery, HistoryQuery } from "../types"
import { useSettingsStore, RETENTION_MS } from "./settingsStore"

const STORE_FILE = "queries.json"

const savedQueries = ref<SavedQuery[]>([])
const historyQueries = ref<HistoryQuery[]>([])
const loaded = ref(false)

const getStore = lazyStore(STORE_FILE)

// Writes both lists whole, so every mutator loads first to never overwrite them with empty arrays
async function persist() {
  const s = await getStore()
  await s.set("savedQueries", savedQueries.value)
  await s.set("historyQueries", historyQueries.value)
}

// --- Public API ---

const nextId = computed(() => {
  const maxId = savedQueries.value.reduce((max, q) => Math.max(max, q.id), 0)
  return maxId + 1
})

let loading: Promise<void> | undefined

function loadQueries() {
  if (loaded.value) return Promise.resolve()
  return loading ??= readQueries().finally(() => { loading = undefined })
}

async function readQueries() {
  const s = await getStore()

  const rawQueries = await s.get<SavedQuery[]>("savedQueries")
  if (rawQueries) {
    savedQueries.value = rawQueries
  }

  const rawHistory = await s.get<HistoryQuery[]>("historyQueries")
  if (rawHistory) {
    historyQueries.value = rawHistory
  }

  loaded.value = true
}

async function addQuery(query: Omit<SavedQuery, "id">) {
  await loadQueries()
  savedQueries.value.push({ id: nextId.value, ...query })
  await persist()
}

async function removeQuery(id: number) {
  await loadQueries()
  savedQueries.value = savedQueries.value.filter((q) => q.id !== id)
  await persist()
}

const nextHistoryId = computed(() => {
  const maxId = historyQueries.value.reduce((max, q) => Math.max(max, q.id), 0)
  return maxId + 1
})

function pruneHistory() {
  const { historyMaxCount, historyRetention } = useSettingsStore()
  const maxCount = historyMaxCount.value
  const retentionMs = RETENTION_MS[historyRetention.value]

  let pruned = historyQueries.value

  // Prune by retention period
  if (retentionMs !== Infinity) {
    const cutoff = Date.now() - retentionMs
    pruned = pruned.filter((q) => q.timestamp >= cutoff)
  }

  // Prune by count
  if (pruned.length > maxCount) {
    pruned = pruned.slice(0, maxCount)
  }

  historyQueries.value = pruned
}

async function addHistoryQuery(query: Omit<HistoryQuery, "id">) {
  await loadQueries()
  historyQueries.value.unshift({ id: nextHistoryId.value, ...query })
  pruneHistory()
  await persist()
}

async function removeHistoryQuery(id: number) {
  await loadQueries()
  historyQueries.value = historyQueries.value.filter((q) => q.id !== id)
  await persist()
}

async function clearHistory() {
  await loadQueries()
  historyQueries.value = []
  await persist()
}

async function formatQuery(queryText: string) {
  const fomattedQuery = format(queryText, {
    language: 'postgresql',
    keywordCase: 'upper',
    dataTypeCase: 'upper',
    logicalOperatorNewline: 'after'
  })

  return fomattedQuery
}

export function useQueryStore() {
  return {
    savedQueries,
    historyQueries,
    loaded,
    loadQueries,
    addQuery,
    removeQuery,
    addHistoryQuery,
    removeHistoryQuery,
    pruneHistory,
    clearHistory,
    formatQuery,
  }
}
