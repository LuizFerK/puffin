import { ref, computed } from "vue"
import { lazyStore } from "../helpers/storeHelpers"
import { format } from "sql-formatter"
import type { SavedQuery, HistoryQuery } from "../types"
import { useSettingsStore, RETENTION_MS } from "./settingsStore"

const STORE_FILE = "queries.json"

const savedQueries = ref<SavedQuery[]>([])
const historyQueries = ref<HistoryQuery[]>([])
// Saved query ids are never reused: a console tab keeps the id of the entry it saves to, even once it is deleted
let lastSavedId = 0
const loaded = ref(false)

const getStore = lazyStore(STORE_FILE)

// Writes both lists whole, so every mutator loads first to never overwrite them with empty arrays
async function persist() {
  const s = await getStore()
  await s.set("savedQueries", savedQueries.value)
  await s.set("historyQueries", historyQueries.value)
  await s.set("lastSavedQueryId", lastSavedId)
}

// --- Public API ---

let loading: Promise<void> | undefined

function loadQueries() {
  if (loaded.value) return Promise.resolve()
  return (loading ??= readQueries().finally(() => {
    loading = undefined
  }))
}

async function readQueries() {
  const s = await getStore()

  const rawQueries = await s.get<SavedQuery[]>("savedQueries")
  if (rawQueries) {
    savedQueries.value = rawQueries
  }

  // Files written before the counter existed start it after their highest id
  const rawLastId = await s.get<number>("lastSavedQueryId")
  lastSavedId = Math.max(Number.isInteger(rawLastId) ? rawLastId! : 0, ...savedQueries.value.map((q) => q.id))

  const rawHistory = await s.get<HistoryQuery[]>("historyQueries")
  if (rawHistory) {
    historyQueries.value = rawHistory
  }

  loaded.value = true
}

async function addQuery(query: Omit<SavedQuery, "id">) {
  await loadQueries()
  const id = ++lastSavedId
  savedQueries.value.push({ id, ...query })
  await persist()
  return id
}

// Replaces everything but the id, so whatever points at the entry keeps pointing at it
async function updateQuery(id: number, query: Omit<SavedQuery, "id">) {
  await loadQueries()
  if (!savedQueries.value.some((q) => q.id === id)) throw new Error("The saved query no longer exists")
  savedQueries.value = savedQueries.value.map((q) => (q.id === id ? { id, ...query } : q))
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
    language: "postgresql",
    keywordCase: "upper",
    dataTypeCase: "upper",
    logicalOperatorNewline: "after",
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
    updateQuery,
    removeQuery,
    addHistoryQuery,
    removeHistoryQuery,
    pruneHistory,
    clearHistory,
    formatQuery,
  }
}
