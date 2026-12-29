import { beforeEach, describe, expect, it, vi } from "vitest"
import { PUFFIN_THEME_ID, CUSTOM_THEME_ID } from "../../src/theme/appThemes"
import { CUSTOM_SYNTAX_ID, PUFFIN_SYNTAX_ID, syntaxThemeColors } from "../../src/theme/syntaxThemes"

const { disk } = vi.hoisted(() => ({ disk: new Map<string, unknown>() }))
vi.mock("@tauri-apps/plugin-store", () => ({
  load: async () => ({
    get: async (key: string) => disk.get(key),
    set: async (key: string, value: unknown) => void disk.set(key, structuredClone(value)),
  }),
}))

async function importStore() {
  return (await import("../../src/stores/settingsStore")).useSettingsStore()
}

const LEGACY_COLORS = {
  keyword: "#34d399",
  function: "#60a5fa",
  string: "#ffa348",
  number: "#eab308",
  comment: "#9ca3af",
  type: "#c084fc",
  punct: "#9ca3af",
  ident: "#d1d5db",
}

beforeEach(() => {
  vi.resetModules()
  disk.clear()
})

describe("loadSettings", () => {
  it("falls back to the defaults on an empty file", async () => {
    const store = await importStore()
    await store.loadSettings()
    expect(store.appTheme.value).toBe(PUFFIN_THEME_ID)
    expect(store.syntaxTheme.value).toBe(PUFFIN_SYNTAX_ID)
    expect(store.historyMaxCount.value).toBe(50)
    expect(store.historyRetention.value).toBe("forever")
    expect(store.vimMode.value).toBe(false)
    expect(store.confirmDestructive.value).toBe(true)
    expect(store.explain.value).toEqual({ asPlan: true, buffers: true, verbose: false, settings: false })
    expect(store.isHistoryDefault.value && store.isEditorDefault.value && store.isExplainDefault.value).toBe(true)
  })

  it("reads stored values and fills explain options added later", async () => {
    disk.set("historyMaxCount", 10)
    disk.set("historyRetention", "1w")
    disk.set("vimMode", true)
    disk.set("confirmDestructive", false)
    disk.set("explain", { verbose: true })
    const store = await importStore()
    await store.loadSettings()
    expect(store.historyMaxCount.value).toBe(10)
    expect(store.historyRetention.value).toBe("1w")
    expect(store.vimMode.value).toBe(true)
    expect(store.confirmDestructive.value).toBe(false)
    expect(store.explain.value).toEqual({ asPlan: true, buffers: true, verbose: true, settings: false })
  })

  it("drops an unknown app theme, and Custom without its colors", async () => {
    disk.set("appTheme", "gone")
    const store = await importStore()
    await store.loadSettings()
    expect(store.appTheme.value).toBe(PUFFIN_THEME_ID)

    vi.resetModules()
    disk.set("appTheme", CUSTOM_THEME_ID)
    const custom = await importStore()
    await custom.loadSettings()
    expect(custom.appTheme.value).toBe(PUFFIN_THEME_ID)
  })

  it("migrates colors stored before syntax themes", async () => {
    disk.set("syntaxColors", LEGACY_COLORS)
    const legacy = await importStore()
    await legacy.loadSettings()
    expect(legacy.syntaxTheme.value).toBe(PUFFIN_SYNTAX_ID)

    vi.resetModules()
    disk.set("syntaxColors", { ...LEGACY_COLORS, keyword: "#ff0000" })
    const customized = await importStore()
    await customized.loadSettings()
    expect(customized.syntaxTheme.value).toBe(CUSTOM_SYNTAX_ID)
    expect(customized.syntaxColors.value.keyword).toBe("#ff0000")
  })

  it("fills custom syntax colors missing from the file", async () => {
    disk.set("syntaxTheme", CUSTOM_SYNTAX_ID)
    disk.set("syntaxColors", { keyword: "#ff0000" })
    const store = await importStore()
    await store.loadSettings()
    expect(store.customSyntaxColors.value).toEqual({ ...syntaxThemeColors(PUFFIN_SYNTAX_ID, null), keyword: "#ff0000" })
  })
})

describe("persisting", () => {
  it("writes every setting under its stored key", async () => {
    const store = await importStore()
    await store.loadSettings()
    await store.updateVimMode(true)
    expect(Object.fromEntries(disk)).toEqual({
      appTheme: PUFFIN_THEME_ID,
      customThemeColors: null,
      syntaxTheme: PUFFIN_SYNTAX_ID,
      syntaxColors: null,
      historyMaxCount: 50,
      historyRetention: "forever",
      vimMode: true,
      confirmDestructive: true,
      explain: { asPlan: true, buffers: true, verbose: false, settings: false },
    })
  })

  it("resets everything but the custom colors", async () => {
    const store = await importStore()
    await store.loadSettings()
    await store.updateSyntaxColor("keyword", "#ff0000")
    await store.updateHistoryMaxCount(5)
    await store.updateExplain({ verbose: true })
    await store.resetAllSettings()
    expect(store.syntaxTheme.value).toBe(PUFFIN_SYNTAX_ID)
    expect(store.customSyntaxColors.value?.keyword).toBe("#ff0000")
    expect(store.historyMaxCount.value).toBe(50)
    expect(store.isExplainDefault.value).toBe(true)
    expect(disk.get("syntaxColors")).toMatchObject({ keyword: "#ff0000" })
  })
})
