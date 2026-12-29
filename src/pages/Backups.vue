<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue"
import { revealItemInDir } from "@tauri-apps/plugin-opener"
import Button from "../components/Button.vue"
import Modal from "../components/Modal.vue"
import PageHeader from "../components/PageHeader.vue"
import BackupList from "../components/backups/BackupList.vue"
import BackupDetail from "../components/backups/BackupDetail.vue"
import JobPanel from "../components/backups/JobPanel.vue"
import NewBackupModal from "../components/backups/NewBackupModal.vue"
import RestoreModal from "../components/backups/RestoreModal.vue"
import { formatDateTime } from "../helpers/dateHelpers"
import { useConnectionStore } from "../stores/connectionStore"
import { useBackupStore } from "../stores/backupStore"
import type { Connection, Backup, RestoreMode } from "../types"

const { connections, groupedConnections, loadConnections, colorOf } = useConnectionStore()
const {
  backups,
  groupedBackups,
  job,
  isRunning,
  loadBackups,
  createBackup,
  restoreBackup,
  deleteBackup,
  dismissJob,
  getBackupsDir,
} = useBackupStore()

onMounted(() => Promise.all([loadConnections(), loadBackups()]))

// A backup of a since-deleted connection has no color of its own
const colorFor = (connectionId: string) => colorOf(connections.value.find((c) => c.id === connectionId))

const groups = computed(() => groupedBackups.value.map((group) => ({ ...group, color: colorFor(group.id) })))

const selectedId = ref<string | null>(null)
const selectedBackup = computed(() => backups.value.find((d) => d.id === selectedId.value) ?? null)

// Keep something selected so the detail pane is never blank while backups exist
watch(
  backups,
  (list) => {
    if (!list.some((d) => d.id === selectedId.value)) selectedId.value = list[0]?.id ?? null
  },
  { immediate: true },
)

const isNewBackupOpen = ref(false)
const isRestoreOpen = ref(false)
// Bumped on every open so each modal remounts with fresh state
const modalKey = ref(0)

function openNewBackup() {
  modalKey.value++
  isNewBackupOpen.value = true
}

function openRestore() {
  modalKey.value++
  isRestoreOpen.value = true
}
const backupToDelete = ref<Backup | null>(null)

async function startBackup(conn: Connection) {
  isNewBackupOpen.value = false
  const backup = await createBackup(conn)
  if (backup) selectedId.value = backup.id
}

function startRestore(target: Connection, mode: RestoreMode) {
  isRestoreOpen.value = false
  if (selectedBackup.value) restoreBackup(selectedBackup.value, target, mode)
}

async function confirmDelete() {
  if (backupToDelete.value) await deleteBackup(backupToDelete.value)
  backupToDelete.value = null
}

async function openFolder() {
  await revealItemInDir(await getBackupsDir())
}
</script>

<template>
  <div w-full h-full flex flex-col bg-pf-bg text-pf-text>
    <PageHeader
      title="Backup & restore"
      subtitle="Back up a connection to restore it anywhere later."
      shrink-0
      px-8
      pt-7
      pb-5
      border-b
      border-pf-line
    >
      <Button size="34" variant="outline" icon="i-lucide-folder" @click="openFolder">Backups folder</Button>
      <Button size="34" variant="solid" icon="i-lucide-plus" :disabled="isRunning" @click="openNewBackup"
        >New backup</Button
      >
    </PageHeader>

    <div flex-1 min-h-0 flex>
      <BackupList :groups="groups" :total="backups.length" :selected-id="selectedId" @select="selectedId = $event" />

      <section min-w-0 min-h-0 flex flex-col gap-5 px-7 py-6 overflow-y-auto bg-pf-surface style="flex: 999 1 480px">
        <BackupDetail
          v-if="selectedBackup"
          :backup="selectedBackup"
          :color="colorFor(selectedBackup.connectionId)"
          :is-running="isRunning"
          @restore="openRestore"
          @delete="backupToDelete = selectedBackup"
          @reveal="revealItemInDir(selectedBackup.path)"
        />

        <JobPanel v-if="job" :job="job" @dismiss="dismissJob" />

        <div v-if="!selectedBackup && !job" flex-1 flex flex-col items-center justify-center gap-3>
          <div i-lucide-archive text-3xl text-pf-dim></div>
          <p m-0 text-pf-muted>Select a backup to restore it, or start a new one</p>
        </div>
      </section>
    </div>

    <NewBackupModal
      :key="`new-${modalKey}`"
      :open="isNewBackupOpen"
      :groups="groupedConnections"
      @close="isNewBackupOpen = false"
      @start="startBackup"
    />

    <RestoreModal
      :key="`restore-${modalKey}`"
      :open="isRestoreOpen"
      :backup="selectedBackup"
      :connections="connections"
      @close="isRestoreOpen = false"
      @confirm="startRestore"
    />

    <Modal :open="backupToDelete !== null" title="Delete backup" @close="backupToDelete = null">
      <p text-sm text-pf-muted>
        Delete the backup of
        <span font-semibold text-pf-strong>{{ backupToDelete?.connectionName }}</span>
        taken on {{ backupToDelete && formatDateTime(backupToDelete.createdAt) }}? The file is removed from disk and
        cannot be recovered.
      </p>
      <template #footer>
        <Button variant="ghost" @click="backupToDelete = null">Cancel</Button>
        <Button variant="solid" danger @click="confirmDelete">Delete</Button>
      </template>
    </Modal>
  </div>
</template>
