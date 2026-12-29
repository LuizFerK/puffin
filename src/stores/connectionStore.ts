import { ref, computed } from "vue"
import { lazyStore } from "../helpers/storeHelpers"
import { invoke } from "@tauri-apps/api/core"
import type { Connection } from "../types"
import { connectionColor } from "../helpers/connectionHelpers"

const STORE_FILE = "connections.json"

const connections = ref<Connection[]>([])
const activeConnectionId = ref<string | null>(null)
const loaded = ref(false)

const getStore = lazyStore(STORE_FILE)

// The stored ciphertext of each connection's password, so a persist only encrypts the ones that changed
const ciphertexts = new Map<string, { plaintext: string; ciphertext: string }>()

const cachedCiphertext = (conn: Connection) => {
  const cached = ciphertexts.get(conn.id)
  return cached && cached.plaintext === conn.password ? cached.ciphertext : undefined
}

async function encryptChanged(list: Connection[]) {
  const changed = list.filter((conn) => conn.password && !cachedCiphertext(conn))
  if (!changed.length) return
  const encrypted = await invoke<string[]>("encrypt_passwords", {
    plaintexts: changed.map((conn) => conn.password),
  })
  changed.forEach((conn, i) => ciphertexts.set(conn.id, { plaintext: conn.password!, ciphertext: encrypted[i] }))
}

async function persist() {
  const s = await getStore()
  const list = connections.value
  for (const id of ciphertexts.keys()) if (!list.some((conn) => conn.id === id)) ciphertexts.delete(id)
  await encryptChanged(list)
  const toSave = list.map((conn) => (conn.password ? { ...conn, password: cachedCiphertext(conn) } : { ...conn }))

  await s.set("connections", toSave)
  await s.set("activeConnectionId", activeConnectionId.value)
}

// --- Public API ---

const activeConnection = computed(() => connections.value.find((c) => c.id === activeConnectionId.value) ?? null)

// Keyed by position in the saved list, so a connection keeps its color on every screen
const connectionColors = computed(() => new Map(connections.value.map((c, i) => [c.id, connectionColor(i)])))

// Entries whose connection is gone get the dim color, so they still render
const colorOf = (conn: Connection | null | undefined) =>
  (conn && connectionColors.value.get(conn.id)) || "rgb(var(--pf-dim))"

const groupedConnections = computed(() => {
  const groups: Record<string, Connection[]> = {}

  connections.value.forEach((conn) => {
    const groupName = conn.group && conn.group.trim() !== "" ? conn.group : "Ungrouped"
    if (!groups[groupName]) {
      groups[groupName] = []
    }
    groups[groupName].push(conn)
  })

  const sortedKeys = Object.keys(groups).sort((a, b) => {
    if (a === "Ungrouped") return 1
    if (b === "Ungrouped") return -1
    return a.localeCompare(b)
  })

  const sorted: Record<string, Connection[]> = {}
  sortedKeys.forEach((k) => (sorted[k] = groups[k]))
  return sorted
})

let loading: Promise<void> | undefined

function loadConnections() {
  if (loaded.value) return Promise.resolve()
  return (loading ??= readConnections().finally(() => {
    loading = undefined
  }))
}

// Puts the decrypted passwords back in order; one that no longer decrypts is left empty
function withPasswords(stored: Connection[], decrypted: (string | null)[]) {
  const plaintexts = decrypted.values()
  return stored.map((conn) => {
    if (!conn.password) return conn
    const plaintext = plaintexts.next().value ?? ""
    if (plaintext) ciphertexts.set(conn.id, { plaintext, ciphertext: conn.password })
    return { ...conn, password: plaintext }
  })
}

async function readConnections() {
  const s = await getStore()

  const raw = await s.get<Connection[]>("connections")
  if (raw) {
    // Connections saved before TLS support have no ssl field
    const stored = raw.map((conn) => ({ ...conn, ssl: conn.ssl ?? false }))
    const encrypted = stored.flatMap((conn) => (conn.password ? [conn.password] : []))
    const decrypted = encrypted.length ? await invoke<(string | null)[]>("decrypt_passwords", { encrypted }) : []
    connections.value = withPasswords(stored, decrypted)
  }

  activeConnectionId.value = (await s.get<string>("activeConnectionId")) ?? null
  loaded.value = true
}

async function addConnection(data: Omit<Connection, "id">) {
  const conn: Connection = {
    id: Date.now().toString(),
    ...data,
    port: Number(data.port),
  }
  connections.value.push(conn)
  await persist()
}

async function removeConnection(id: string) {
  connections.value = connections.value.filter((c) => c.id !== id)
  if (activeConnectionId.value === id) {
    activeConnectionId.value = connections.value[0]?.id ?? null
  }
  await persist()
}

async function setActiveConnection(id: string | null) {
  activeConnectionId.value = id
  const s = await getStore()
  await s.set("activeConnectionId", id)
}

export function useConnectionStore() {
  return {
    connections,
    activeConnectionId,
    activeConnection,
    groupedConnections,
    colorOf,
    loaded,
    loadConnections,
    addConnection,
    removeConnection,
    setActiveConnection,
  }
}
