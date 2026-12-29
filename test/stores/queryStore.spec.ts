import { beforeEach, describe, expect, it, vi } from "vitest"

const { files } = vi.hoisted(() => ({ files: new Map<string, Map<string, unknown>>() }))
vi.mock("../../src/helpers/storeHelpers", () => ({
  lazyStore: (file: string) => async () => {
    if (!files.has(file)) files.set(file, new Map())
    const data = files.get(file)!
    // Serialized like the real store, which also turns Vue's proxies into plain values
    return {
      get: async (key: string) => (data.has(key) ? JSON.parse(JSON.stringify(data.get(key))) : undefined),
      set: async (key: string, value: unknown) => {
        data.set(key, JSON.parse(JSON.stringify(value)))
      },
    }
  },
}))

async function importStore() {
  return (await import("../../src/stores/queryStore")).useQueryStore()
}

const query = (name: string) => ({ name, connectionName: "Dev", date: "2026-12-08", code: "SELECT 1" })

beforeEach(() => {
  vi.resetModules()
  files.clear()
})

describe("saved queries", () => {
  it("never reuses the id of a deleted entry, also after a reload", async () => {
    const store = await importStore()
    expect(await store.addQuery(query("a"))).toBe(1)
    expect(await store.addQuery(query("b"))).toBe(2)
    await store.removeQuery(2)
    expect(await store.addQuery(query("c"))).toBe(3)
    await store.removeQuery(3)

    vi.resetModules()
    const reloaded = await importStore()
    expect(await reloaded.addQuery(query("d"))).toBe(4)
    expect(reloaded.savedQueries.value.map((q) => q.id)).toEqual([1, 4])
  })

  it("starts the counter after the highest id of files written before it existed", async () => {
    files.set("queries.json", new Map<string, unknown>([["savedQueries", [{ id: 5, ...query("old") }]]]))
    const store = await importStore()
    expect(await store.addQuery(query("new"))).toBe(6)
  })

  it("overwrites an entry in place and refuses one that was deleted", async () => {
    const store = await importStore()
    const id = await store.addQuery(query("a"))
    await store.addQuery(query("b"))
    await store.updateQuery(id, { ...query("renamed"), code: "SELECT 2", database: "analytics" })
    expect(store.savedQueries.value[0]).toEqual({ id, ...query("renamed"), code: "SELECT 2", database: "analytics" })
    await store.removeQuery(id)
    await expect(store.updateQuery(id, query("gone"))).rejects.toThrow("no longer exists")
  })
})
