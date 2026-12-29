<script setup lang="ts">
import { ref, computed, onMounted } from "vue"
import { useRouter } from "vue-router"
import Button from "../components/Button.vue"
import Modal from "../components/Modal.vue"
import HistoryList from "../components/history/HistoryList.vue"
import PageHeader from "../components/PageHeader.vue"
import SearchInput from "../components/SearchInput.vue"
import FilterChips from "../components/FilterChips.vue"
import { groupByDay } from "../helpers/historyHelpers"
import { useConnectionFilter } from "../composables/useConnectionFilter"
import { useQueryStore } from "../stores/queryStore"
import { useConnectionStore } from "../stores/connectionStore"
import { useSettingsStore, HISTORY_RETENTION_OPTIONS } from "../stores/settingsStore"
import { useConsoleStore } from "../stores/consoleStore"
import type { HistoryQuery } from "../types"

const { openQueryInConsole } = useConsoleStore()
const { historyQueries, loadQueries, removeHistoryQuery, pruneHistory, clearHistory } = useQueryStore()
const { loadConnections } = useConnectionStore()
const { loadSettings, historyMaxCount, historyRetention } = useSettingsStore()
const router = useRouter()

onMounted(async () => {
  void loadConnections()
  await Promise.all([loadSettings(), loadQueries()])
  pruneHistory()
})

const retention = computed(() => {
  if (historyRetention.value === "forever") {
    return `Every statement you ran, up to the last ${historyMaxCount.value} queries.`
  }
  const age = HISTORY_RETENTION_OPTIONS.find((o) => o.value === historyRetention.value)?.label
  return `Every statement you ran, kept for ${age} or up to ${historyMaxCount.value} queries.`
})

const {
  connectionFilter,
  activeFilter,
  filterOptions,
  search,
  visibleEntries: visibleQueries,
} = useConnectionFilter(historyQueries, "All connections", (q) => q.code)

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

async function confirmDelete() {
  if (queryToDelete.value) await removeHistoryQuery(queryToDelete.value.id)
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
  <div h-full overflow-y-auto bg-pf-bg text-pf-text>
    <div max-w="[1080px]" mx-auto px="[32px]" py="[28px]">
      <PageHeader title="History">
        <template #subtitle>
          {{ retention }}
          <RouterLink to="/settings" text-pf-accent-bright no-underline hover:underline>Change</RouterLink>
        </template>
        <SearchInput v-model="search" w="[280px]" max-w-full label="Search history" placeholder="Search SQL" />
        <Button
          v-if="historyQueries.length > 0"
          size="34"
          variant="outline"
          danger
          icon="i-lucide-trash-2"
          @click="isClearModalOpen = true"
        >
          Clear all
        </Button>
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
        <span text-pf-faint text="compact">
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
        @delete="queryToDelete = $event"
      />
    </div>

    <Modal :open="queryToDelete !== null" title="Delete History Entry" @close="queryToDelete = null">
      <p text-sm text-pf-muted>
        Are you sure you want to remove this query from history? This action cannot be undone.
      </p>
      <template #footer>
        <Button variant="ghost" @click="queryToDelete = null">Cancel</Button>
        <Button variant="solid" danger @click="confirmDelete">Delete</Button>
      </template>
    </Modal>

    <Modal :open="isClearModalOpen" title="Clear History" @close="isClearModalOpen = false">
      <p text-sm text-pf-muted>
        Are you sure you want to clear all
        <span font-semibold text-pf-strong>{{ historyQueries.length }} queries</span>
        from history? This action cannot be undone.
      </p>
      <template #footer>
        <Button variant="ghost" @click="isClearModalOpen = false">Cancel</Button>
        <Button variant="solid" danger @click="confirmClear">Clear All</Button>
      </template>
    </Modal>
  </div>
</template>
