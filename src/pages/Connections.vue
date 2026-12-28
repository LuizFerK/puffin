<script setup lang="ts">
import { ref, computed, onMounted } from "vue"
import { useRouter } from "vue-router"
import { invoke } from "@tauri-apps/api/core"
import Button from "../components/Button.vue"
import Modal from "../components/Modal.vue"
import ContextMenu, { type ContextMenuItem } from "../components/ContextMenu.vue"
import ConnectionForm, { type FormStatus } from "../components/connections/ConnectionForm.vue"
import ConnectionCard from "../components/connections/ConnectionCard.vue"
import GroupHeader from "../components/GroupHeader.vue"
import PageHeader from "../components/PageHeader.vue"
import SearchInput from "../components/SearchInput.vue"
import { useConsoleStore } from "../stores/consoleStore"
import { useConnectionStore } from "../stores/connectionStore"
import { toConnectionParams } from "../helpers/connectionHelpers"
import type { Connection, PgError } from "../types"

const {
  connections,
  activeConnectionId,
  groupedConnections,
  colorOf,
  loaded,
  loadConnections,
  addConnection,
  removeConnection,
  setActiveConnection,
} = useConnectionStore()
const { tabs, loadWorkspace, openTab } = useConsoleStore()
const router = useRouter()

onMounted(async () => {
  await loadConnections()
  if (connections.value.length === 0) isFormVisible.value = true
  // Tab counts need the console workspace, which is otherwise only read on the console page
  void loadWorkspace()
})

const openTabCounts = computed(() =>
  tabs.value.reduce((counts, tab) => {
    const id = tab.connectionId.value
    return id ? counts.set(id, (counts.get(id) ?? 0) + 1) : counts
  }, new Map<string, number>()),
)

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

const subtitle = computed(() => {
  const groups = Object.keys(groupedConnections.value).length
  if (connections.value.length === 0) return "No PostgreSQL servers yet. Add one to start running queries."
  return `${plural(connections.value.length, "PostgreSQL server")} in ${plural(groups, "group")}. Click one to make it the default for new console tabs.`
})

const search = ref("")

const matches = (conn: Connection, term: string) =>
  [conn.name, conn.group ?? "", conn.host, conn.database].some((field) => field.toLowerCase().includes(term))

const visibleGroups = computed(() => {
  const term = search.value.trim().toLowerCase()
  return Object.entries(groupedConnections.value)
    .map(([name, conns]) => ({ name, conns: term ? conns.filter((conn) => matches(conn, term)) : conns }))
    .filter((group) => group.conns.length > 0)
})

async function openConsole(conn: Connection) {
  await loadWorkspace()
  openTab("", conn.id)
  router.push("/")
}

// More actions menu
const menu = ref<{ x: number; y: number; conn: Connection } | null>(null)

function openMenu(conn: Connection, event: MouseEvent) {
  menu.value = { x: event.clientX, y: event.clientY, conn }
}

const menuItems = computed<ContextMenuItem[]>(() => {
  const conn = menu.value?.conn
  if (!conn) return []
  return [
    { label: "Open console tab", icon: "i-lucide-terminal", action: () => openConsole(conn) },
    {
      label: "Make default",
      icon: "i-lucide-star",
      disabled: activeConnectionId.value === conn.id,
      action: () => setActiveConnection(conn.id),
    },
    { label: "Delete", icon: "i-lucide-trash", separated: true, action: () => openDeleteModal(conn) },
  ]
})

// Delete confirmation
const connectionToDelete = ref<Connection | null>(null)
const isDeleteModalOpen = ref(false)

function openDeleteModal(conn: Connection) {
  connectionToDelete.value = conn
  isDeleteModalOpen.value = true
}

async function confirmDelete() {
  if (connectionToDelete.value) {
    await removeConnection(connectionToDelete.value.id)
  }
  isDeleteModalOpen.value = false
  connectionToDelete.value = null
}

// Form
const isFormVisible = ref(false)

const emptyFormState = (): Omit<Connection, "id"> => ({
  name: "",
  group: "",
  host: "",
  port: 5432,
  database: "",
  username: "",
  password: "",
  ssl: false,
})

const formData = ref(emptyFormState())
const formStatus = ref<FormStatus>({ kind: "idle" })

function missingFields() {
  const { name, host, port } = formData.value
  return !name.trim() || !host.trim() || port === ""
}

async function testConnection() {
  if (!formData.value.host.trim() || formData.value.port === "") {
    formStatus.value = { kind: "error", message: "Fill in the Host and Port first." }
    return
  }
  formStatus.value = { kind: "testing" }
  const started = performance.now()
  try {
    const databases = await invoke<string[]>("list_databases", {
      connection: toConnectionParams({ id: "", ...formData.value }),
    })
    const ms = Math.round(performance.now() - started)
    formStatus.value = { kind: "ok", message: `Connected in ${ms} ms · ${plural(databases.length, "database")}` }
  } catch (error) {
    formStatus.value = { kind: "error", message: (error as PgError)?.detail ?? String(error) }
  }
}

async function submitForm() {
  if (missingFields()) {
    formStatus.value = { kind: "error", message: "Fill in at least the Name, Host and Port." }
    return
  }
  await addConnection(formData.value)
  closeForm()
}

function openForm() {
  isFormVisible.value = true
}

function closeForm() {
  formData.value = emptyFormState()
  formStatus.value = { kind: "idle" }
  isFormVisible.value = false
}
</script>

<template>
  <div h-full flex bg-pf-bg text-pf-text text="[12.5px]">
    <div flex-1 min-w-0 overflow-y-auto px="[32px]" py="[28px]">
      <PageHeader title="Connections" :subtitle="loaded ? subtitle : ''">
        <SearchInput
          v-if="connections.length > 0"
          v-model="search"
          w="[260px]"
          max-w-full
          tone="base"
          label="Filter connections"
          placeholder="Filter by name or host"
        />
        <button
          type="button"
          flex
          items-center
          gap="[7px]"
          h="[34px]"
          px="[14px]"
          border-none
          rounded="[7px]"
          bg="emerald-500/10 hover:emerald-500/20"
          text-emerald-400
          text="[12.5px]"
          font-medium
          cursor-pointer
          @click="openForm"
        >
          <span i-lucide-plus w="[15px]" h="[15px]"></span>New connection
        </button>
      </PageHeader>

      <div
        v-if="loaded && connections.length > 0 && visibleGroups.length === 0"
        mt="[64px]"
        flex
        flex-col
        items-center
        gap="[6px]"
        text-center
      >
        <span i-lucide-search-x w="[22px]" h="[22px]" text-pf-dim mb="[6px]"></span>
        <span text-pf-soft>No connection matches</span>
        <span text-pf-faint text="[11.5px]">Try another name or host.</span>
      </div>

      <section v-for="group in visibleGroups" :key="group.name" mt="[28px]">
        <GroupHeader :name="group.name" :count="group.conns.length" mb="[12px]" />
        <div grid class="grid-cols-[repeat(auto-fill,minmax(280px,1fr))]" gap="[12px]">
          <ConnectionCard
            v-for="conn in group.conns"
            :key="conn.id"
            :connection="conn"
            :is-default="activeConnectionId === conn.id"
            :color="colorOf(conn)"
            :open-tabs="openTabCounts.get(conn.id) ?? 0"
            @select="setActiveConnection(conn.id)"
            @open="openConsole(conn)"
            @menu="openMenu(conn, $event)"
          />
        </div>
      </section>
    </div>

    <ConnectionForm
      v-if="isFormVisible"
      v-model="formData"
      :status="formStatus"
      @submit="submitForm"
      @test="testConnection"
      @close="closeForm"
    />

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menuItems" @close="menu = null" />

    <Modal
      :open="isDeleteModalOpen"
      title="Delete Connection"
      @close="isDeleteModalOpen = false"
    >
      <p text-sm text-gray-400>
        Are you sure you want to delete
        <span font-semibold text-gray-200>{{ connectionToDelete?.name }}</span
        >? This action cannot be undone. Console tabs keep their SQL but lose their results,
        unapplied cell edits and open transactions (rolled back) for this connection.
      </p>
      <template #footer>
        <Button variant="secondary" @click="isDeleteModalOpen = false">Cancel</Button>
        <Button variant="danger" @click="confirmDelete">Delete</Button>
      </template>
    </Modal>
  </div>
</template>
