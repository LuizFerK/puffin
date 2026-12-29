<script setup lang="ts">
import { ref, computed, onMounted } from "vue"
import { useRouter } from "vue-router"
import Button from "../components/Button.vue"
import Modal from "../components/Modal.vue"
import HistoryList from "../components/history/HistoryList.vue"
import PageHeader from "../components/PageHeader.vue"
import SearchInput from "../components/SearchInput.vue"
import FilterChips, { type FilterChip } from "../components/FilterChips.vue"
import { connectionByLabel, groupByDay, shortName, usedConnectionLabels } from "../helpers/historyHelpers"
import { useQueryStore } from "../stores/queryStore"
import { useConnectionStore } from "../stores/connectionStore"
import { useSettingsStore, HISTORY_RETENTION_OPTIONS } from "../stores/settingsStore"
import { useConsoleStore } from "../stores/consoleStore"
import type { HistoryQuery } from "../types"

const { openQueryInConsole } = useConsoleStore()
const { historyQueries, loadQueries, removeHistoryQuery, pruneHistory, clearHistory } = useQueryStore()
const { connections, colorOf, loadConnections } = useConnectionStore()
const { loadSettings, historyMaxCount, historyRetention } = useSettingsStore()
const router = useRouter()

onMounted(async () => {
  void loadConnections()
  await loadSettings()
  await loadQueries()
  pruneHistory()
})

const retention = computed(() => {
  if (historyRetention.value === "forever") {
    return `Every statement you ran, up to the last ${historyMaxCount.value} queries.`
  }
  const age = HISTORY_RETENTION_OPTIONS.find((o) => o.value === historyRetention.value)?.label
  return `Every statement you ran, kept for ${age} or up to ${historyMaxCount.value} queries.`
})

const connectionFilter = ref<string | null>(null)

const filterOptions = computed<FilterChip[]>(() => [
  { value: null, label: "All connections" },
  ...usedConnectionLabels(historyQueries.value, connections.value).map((label) => {
    const conn = connectionByLabel(connections.value, label)
    return {
      value: label,
      label: conn ? shortName(connections.value, conn) : label,
      color: conn ? colorOf(conn) : "rgb(var(--pf-dim))",
    }
  }),
])

// A filter whose entries are all gone (deleted, cleared, pruned) stops applying instead of hiding everything
const activeFilter = computed(() =>
  filterOptions.value.some((o) => o.value === connectionFilter.value) ? connectionFilter.value : null,
)

const search = ref("")

const visibleQueries = computed(() => {
  const term = search.value.trim().toLowerCase()
  return historyQueries.value
    .filter((q) => activeFilter.value === null || q.connectionName === activeFilter.value)
    .filter((q) => !term || q.code.toLowerCase().includes(term))
})

const groups = computed(() => groupByDay(visibleQueries.value))

const expandedId = ref<number | null>(null)

function toggle(id: number) {
  expandedId.value = expandedId.value === id ? null : id
}

async function openQuery(query: HistoryQuery) {
  await openQueryInConsole(query.code, query.connectionName, query.database)
  router.push("/")
}

// Delete confirmation
const queryToDelete = ref<HistoryQuery | null>(null)
const isDeleteModalOpen = ref(false)

function openDeleteModal(query: HistoryQuery) {
  queryToDelete.value = query
  isDeleteModalOpen.value = true
}

async function confirmDelete() {
  if (queryToDelete.value) {
    await removeHistoryQuery(queryToDelete.value.id)
  }
  isDeleteModalOpen.value = false
  queryToDelete.value = null
}

// Clear all confirmation
const isClearModalOpen = ref(false)

async function confirmClear() {
  await clearHistory()
  expandedId.value = null
  isClearModalOpen.value = false
}
</script>

<template>
  <div h-full overflow-y-auto bg-pf-bg text-pf-text text="[12.5px]">
    <div max-w="[1080px]" mx-auto px="[32px]" py="[28px]">
      <PageHeader title="History">
        <template #subtitle>
          {{ retention }}
          <RouterLink to="/settings" text-emerald-400 no-underline hover:underline>Change</RouterLink>
        </template>
        <SearchInput v-model="search" w="[280px]" max-w-full label="Search history" placeholder="Search SQL" />
        <button
          v-if="historyQueries.length > 0"
          type="button"
          flex
          items-center
          gap="[7px]"
          h="[34px]"
          px="[12px]"
          border
          border-solid
          rounded="[7px]"
          bg-transparent
          text="[#FCA5A5] [12.5px]"
          cursor-pointer
          class="border-[#3B2326] hover:bg-[rgba(248,113,113,0.08)]"
          @click="isClearModalOpen = true"
        >
          <span i-lucide-trash-2 w="[15px]" h="[15px]"></span>Clear all
        </button>
      </PageHeader>

      <FilterChips
        v-if="filterOptions.length > 2"
        :model-value="activeFilter"
        @update:model-value="connectionFilter = $event"
        :options="filterOptions"
        mt="[20px]"
      />

      <div v-if="groups.length === 0" flex flex-col items-center gap="[6px]" mt="[64px]" text-center>
        <span
          :class="historyQueries.length > 0 ? 'i-lucide-search-x' : 'i-lucide-history'"
          w="[22px]"
          h="[22px]"
          text-pf-dim
          mb="[6px]"
        ></span>
        <span text-pf-soft>{{ historyQueries.length > 0 ? "No query matches" : "No query history yet" }}</span>
        <span text-pf-faint text="[11.5px]">
          {{
            historyQueries.length > 0
              ? "Try another SQL fragment or connection."
              : "Queries you run in the console show up here."
          }}
        </span>
      </div>

      <HistoryList
        :groups="groups"
        :expanded-id="expandedId"
        @toggle="toggle"
        @open="openQuery"
        @delete="openDeleteModal"
      />
    </div>

    <Modal :open="isDeleteModalOpen" title="Delete History Entry" @close="isDeleteModalOpen = false">
      <p text-sm text-gray-400>
        Are you sure you want to remove this query from history? This action cannot be undone.
      </p>
      <template #footer>
        <Button variant="secondary" @click="isDeleteModalOpen = false">Cancel</Button>
        <Button variant="danger" @click="confirmDelete">Delete</Button>
      </template>
    </Modal>

    <Modal :open="isClearModalOpen" title="Clear History" @close="isClearModalOpen = false">
      <p text-sm text-gray-400>
        Are you sure you want to clear all
        <span font-semibold text-gray-200>{{ historyQueries.length }} queries</span>
        from history? This action cannot be undone.
      </p>
      <template #footer>
        <Button variant="secondary" @click="isClearModalOpen = false">Cancel</Button>
        <Button variant="danger" @click="confirmClear">Clear All</Button>
      </template>
    </Modal>
  </div>
</template>
