import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Connection } from "../../src/types"

const { invoke, disk } = vi.hoisted(() => ({ invoke: vi.fn(), disk: new Map<string, unknown>() }))
vi.mock("@tauri-apps/api/core", () => ({ invoke }))
vi.mock("../../src/helpers/storeHelpers", () => ({
  lazyStore: () => async () => ({
    get: async (key: string) => disk.get(key),
    set: async (key: string, value: unknown) => void disk.set(key, structuredClone(value)),
  }),
}))

let nonce = 0
beforeEach(() => {
  vi.resetModules()
  disk.clear()
  invoke.mockReset()
  invoke.mockImplementation(async (command: string, params: { plaintexts?: string[]; encrypted?: string[] }) => {
    if (command === "encrypt_passwords") return params.plaintexts!.map((p) => `enc${++nonce}:${p}`)
    if (command === "decrypt_passwords")
      return params.encrypted!.map((e) => (e.startsWith("enc") ? e.split(":")[1] : null))
    throw new Error(`Unexpected command: ${command}`)
  })
})

const conn = (id: string, password?: string) =>
  ({ name: id, host: "h", port: 5432, database: "d", username: "u", ssl: false, password }) as Omit<Connection, "id">

const saved = () => disk.get("connections") as Connection[]

describe("connection passwords", () => {
  it("encrypts only passwords that changed since they were last stored", async () => {
    const { useConnectionStore } = await import("../../src/stores/connectionStore")
    const store = useConnectionStore()
    await store.loadConnections()
    await store.addConnection(conn("a", "one"))
    const first = saved()[0].password
    await store.addConnection(conn("b", "two"))
    await store.addConnection(conn("c"))

    const encrypted = invoke.mock.calls.filter(([command]) => command === "encrypt_passwords")
    expect(encrypted.map(([, params]) => params.plaintexts)).toEqual([["one"], ["two"]])
    expect(saved()[0].password).toBe(first)
    expect(saved()[2].password).toBeUndefined()
  })

  it("decrypts in one call, keeps the stored ciphertext and empties a password that no longer decrypts", async () => {
    disk.set("connections", [
      { ...conn("a", "enc7:one"), id: "a" },
      { ...conn("b", "garbage"), id: "b" },
      { ...conn("c"), id: "c" },
    ])
    const { useConnectionStore } = await import("../../src/stores/connectionStore")
    const store = useConnectionStore()
    await store.loadConnections()
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(store.connections.value.map((c) => c.password)).toEqual(["one", "", undefined])

    await store.removeConnection("c")
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(saved().map((c) => c.password)).toEqual(["enc7:one", ""])
  })
})
