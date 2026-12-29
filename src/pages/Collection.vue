<script setup lang="ts">
import { ref, computed, onMounted } from "vue"
import { useRouter } from "vue-router"
import Button from "../components/Button.vue"
import Modal from "../components/Modal.vue"
import QueryList from "../components/collection/QueryList.vue"
import QueryDetail from "../components/collection/QueryDetail.vue"
import PageHeader from "../components/PageHeader.vue"
import SearchInput from "../components/SearchInput.vue"
import FilterChips, { type FilterChip } from "../components/FilterChips.vue"
import { connectionByLabel, shortName, usedConnectionLabels } from "../helpers/historyHelpers"
import { useQueryStore } from "../stores/queryStore"
import { useConnectionStore } from "../stores/connectionStore"
import { useConsoleStore } from "../stores/consoleStore"
import type { SavedQuery } from "../types"

const { savedQueries, loadQueries, removeQuery } = useQueryStore()
const { connections, colorOf, loadConnections } = useConnectionStore()
const { tabs, loadWorkspace, openQueryInConsole } = useConsoleStore()
const router = useRouter()

onMounted(() => {
  void loadConnections()
  void loadQueries()
  // "Opened in N tabs" needs the console workspace, which is otherwise only read on the console page
  void loadWorkspace()
})

const UNKNOWN_COLOR = "rgb(var(--pf-dim))"

function labelColor(label: string) {
  const conn = connectionByLabel(connections.value, label)
  return conn ? colorOf(conn) : UNKNOWN_COLOR
}

function labelName(label: string) {
  const conn = connectionByLabel(connections.value, label)
  return conn ? shortName(connections.value, conn) : label
}

const connectionFilter = ref<string | null>(null)

const filterOptions = computed<FilterChip[]>(() => [
  { value: null, label: "All" },
  ...usedConnectionLabels(savedQueries.value, connections.value).map((label) => ({
    value: label,
    label: labelName(label),
    color: labelColor(label),
  })),
])

// A filter whose entries are all gone (deleted, cleared, pruned) stops applying instead of hiding everything
const activeFilter = computed(() =>
  filterOptions.value.some((o) => o.value === connectionFilter.value) ? connectionFilter.value : null,
)

const search = ref("")

const visibleQueries = computed(() => {
  const term = search.value.trim().toLowerCase()
  return savedQueries.value
    .filter((q) => activeFilter.value === null || q.connectionName === activeFilter.value)
    .filter((q) => !term || `${q.name}\n${q.code}`.toLowerCase().includes(term))
})

const activeQueryId = ref<number | null>(null)

// Falls back to the first match so the detail is never empty while there is something to show
const activeQuery = computed(
  () => visibleQueries.value.find((q) => q.id === activeQueryId.value) ?? visibleQueries.value[0],
)

const openTabs = computed(() => tabs.value.filter((tab) => tab.savedQueryId.value === activeQuery.value?.id).length)

const subtitle = computed(() => {
  const count = savedQueries.value.length
  if (count === 0) return "Queries you save from a console tab show up here."
  return `${count} saved ${count === 1 ? "query" : "queries"}, ready to reopen in a console tab.`
})

async function openQuery(query: SavedQuery) {
  await openQueryInConsole(query.code, query.connectionName, query.database, query.id)
  router.push("/")
}

// Delete confirmation
const queryToDelete = ref<SavedQuery | null>(null)
const isDeleteModalOpen = ref(false)

function openDeleteModal(query: SavedQuery) {
  queryToDelete.value = query
  isDeleteModalOpen.value = true
}

async function confirmDelete() {
  if (queryToDelete.value) {
    await removeQuery(queryToDelete.value.id)
  }
  isDeleteModalOpen.value = false
  queryToDelete.value = null
}
</script>

<template>
  <div h-full flex bg-pf-bg text-pf-text text="[12.5px]">
    <div w="[420px]" shrink-0 flex flex-col border-r border-r-solid border-pf-line>
      <div px="[24px]" pt="[28px]" pb="[16px]">
        <PageHeader title="Collection" :subtitle="subtitle" />
        <SearchInput v-model="search" mt="[18px]" label="Search saved queries" placeholder="Search names and SQL" />
        <FilterChips
          v-if="filterOptions.length > 2"
          :model-value="activeFilter"
          @update:model-value="connectionFilter = $event"
          :options="filterOptions"
          mt="[12px]"
        />
      </div>
      <QueryList
        :queries="visibleQueries"
        :active-query-id="activeQuery?.id ?? null"
        :filtered="savedQueries.length > 0"
        :color-of="(query) => labelColor(query.connectionName)"
        @select="activeQueryId = $event"
        @open="openQuery"
      />
    </div>

    <QueryDetail
      v-if="activeQuery"
      :query="activeQuery"
      :open-tabs="openTabs"
      @open="openQuery(activeQuery)"
      @delete="openDeleteModal(activeQuery)"
    />
    <div v-else flex-1 flex flex-col items-center justify-center gap="[10px]" bg-pf-surface text-pf-faint>
      <span i-lucide-code-xml w="[28px]" h="[28px]" text-pf-dim></span>
      Saved queries show up here
    </div>

    <Modal :open="isDeleteModalOpen" title="Delete Query" @close="isDeleteModalOpen = false">
      <p text-sm text-gray-400>
        Are you sure you want to delete
        <span font-semibold text-gray-200>{{ queryToDelete?.name }}</span
        >? This action cannot be undone.
      </p>
      <template #footer>
        <Button variant="secondary" @click="isDeleteModalOpen = false">Cancel</Button>
        <Button variant="danger" @click="confirmDelete">Delete</Button>
      </template>
    </Modal>
  </div>
</template>
