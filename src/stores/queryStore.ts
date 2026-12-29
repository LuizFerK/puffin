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

// Writes a list whole, so every mutator loads first to never overwrite it with an empty array.
// History changes on every run, so it is written alone instead of with the collection
async function persistSaved() {
  const s = await getStore()
  await Promise.all([s.set("savedQueries", savedQueries.value), s.set("lastSavedQueryId", lastSavedId)])
}

async function persistHistory() {
  const s = await getStore()
  await s.set("historyQueries", historyQueries.value)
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
  const [rawQueries, rawLastId, rawHistory] = await Promise.all([
    s.get<SavedQuery[]>("savedQueries"),
    s.get<number>("lastSavedQueryId"),
    s.get<HistoryQuery[]>("historyQueries"),
  ])

  if (rawQueries) savedQueries.value = rawQueries
  // Files written before the counter existed start it after their highest id
  lastSavedId = Math.max(Number.isInteger(rawLastId) ? rawLastId! : 0, ...savedQueries.value.map((q) => q.id))
  if (rawHistory) historyQueries.value = rawHistory

  loaded.value = true
}

async function addQuery(query: Omit<SavedQuery, "id">) {
  await loadQueries()
  const id = ++lastSavedId
  savedQueries.value.push({ id, ...query })
  await persistSaved()
  return id
}

// Replaces everything but the id, so whatever points at the entry keeps pointing at it
async function updateQuery(id: number, query: Omit<SavedQuery, "id">) {
  await loadQueries()
  if (!savedQueries.value.some((q) => q.id === id)) throw new Error("The saved query no longer exists")
  savedQueries.value = savedQueries.value.map((q) => (q.id === id ? { id, ...query } : q))
  await persistSaved()
}

async function removeQuery(id: number) {
  await loadQueries()
  savedQueries.value = savedQueries.value.filter((q) => q.id !== id)
  await persistSaved()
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
  await persistHistory()
}

async function removeHistoryQuery(id: number) {
  await loadQueries()
  historyQueries.value = historyQueries.value.filter((q) => q.id !== id)
  await persistHistory()
}

async function clearHistory() {
  await loadQueries()
  historyQueries.value = []
  await persistHistory()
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
