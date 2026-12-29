import { computed, readonly, ref, shallowReactive, toRef } from "vue"
import { lazyStore } from "../helpers/storeHelpers"
import type { ExplainDefaults } from "../sql/explain/rewrite"
import {
  CUSTOM_THEME_ID,
  PUFFIN_THEME_ID,
  baseColors,
  findAppTheme,
  themeTokens,
  type ThemeColors,
} from "../theme/appThemes"
import {
  CUSTOM_SYNTAX_ID,
  PUFFIN_SYNTAX_ID,
  findSyntaxTheme,
  syntaxThemeColors,
  type SyntaxColors,
} from "../theme/syntaxThemes"

export type { SyntaxColors } from "../theme/syntaxThemes"

export type HistoryRetention = "1d" | "1w" | "2w" | "1m" | "1y" | "forever"

export const HISTORY_RETENTION_OPTIONS: {
  value: HistoryRetention
  label: string
}[] = [
  { value: "1d", label: "1 day" },
  { value: "1w", label: "1 week" },
  { value: "2w", label: "2 weeks" },
  { value: "1m", label: "1 month" },
  { value: "1y", label: "1 year" },
  { value: "forever", label: "Forever" },
]

export const RETENTION_MS: Record<HistoryRetention, number> = {
  "1d": 24 * 60 * 60 * 1000,
  "1w": 7 * 24 * 60 * 60 * 1000,
  "2w": 14 * 24 * 60 * 60 * 1000,
  "1m": 30 * 24 * 60 * 60 * 1000,
  "1y": 365 * 24 * 60 * 60 * 1000,
  forever: Infinity,
}

// The colors every install had before syntax themes existed; a stored copy of them is not a customization
const LEGACY_DEFAULT_SYNTAX_COLORS: SyntaxColors = {
  keyword: "#34d399",
  function: "#60a5fa",
  string: "#ffa348",
  number: "#eab308",
  comment: "#9ca3af",
  type: "#c084fc",
  punct: "#9ca3af",
  ident: "#d1d5db",
}

export interface ExplainSettings extends ExplainDefaults {
  // Adds FORMAT JSON to a typed EXPLAIN that doesn't pick a format, so it shows as a plan
  asPlan: boolean
}

export interface Settings {
  appTheme: string
  customThemeColors: ThemeColors | null
  syntaxTheme: string
  customSyntaxColors: SyntaxColors | null
  historyMaxCount: number
  historyRetention: HistoryRetention
  vimMode: boolean
  confirmDestructive: boolean
  explain: ExplainSettings
}

const DEFAULTS: Readonly<Settings> = {
  appTheme: PUFFIN_THEME_ID,
  customThemeColors: null,
  syntaxTheme: PUFFIN_SYNTAX_ID,
  customSyntaxColors: null,
  historyMaxCount: 50,
  historyRetention: "forever",
  vimMode: false,
  confirmDestructive: true,
  explain: Object.freeze({ asPlan: true, buffers: true, verbose: false, settings: false }),
}

const KEYS = Object.keys(DEFAULTS) as (keyof Settings)[]

// The file keeps the custom syntax colors under the name they had before syntax themes existed
const STORED_KEYS: Record<keyof Settings, string> = {
  ...(Object.fromEntries(KEYS.map((key) => [key, key])) as Record<keyof Settings, string>),
  customSyntaxColors: "syntaxColors",
}

// A reset keeps the custom colors, so picking Custom again brings them back
const RESET_KEYS = KEYS.filter((key) => key !== "customThemeColors" && key !== "customSyntaxColors")

/** What the settings file may hold: any key can be missing or null, and older files lack newer explain options. */
export type StoredSettings = {
  [K in keyof Settings]?: (K extends "explain" ? Partial<ExplainSettings> : Settings[K]) | null
}

const STORE_FILE = "settings.json"

// Every value is replaced whole, never mutated, so the state only tracks its top-level keys
const state = shallowReactive<Settings>({ ...DEFAULTS })
const loaded = ref(false)

const getStore = lazyStore(STORE_FILE)

async function persist() {
  const s = await getStore()
  await Promise.all(KEYS.map((key) => s.set(STORED_KEYS[key], state[key])))
}

// A color picker fires on every step of a drag; the colors apply at once, but the file is written once it settles
let persistTimer: ReturnType<typeof setTimeout> | undefined
function persistSoon() {
  clearTimeout(persistTimer)
  persistTimer = setTimeout(persist, 300)
}

async function readStored(): Promise<StoredSettings> {
  const s = await getStore()
  const values = await Promise.all(KEYS.map((key) => s.get(STORED_KEYS[key])))
  return Object.fromEntries(KEYS.map((key, i) => [key, values[i]])) as StoredSettings
}

async function loadSettings() {
  if (loaded.value) return
  Object.assign(state, resolveSettings(await readStored()))
  loaded.value = true
}

const present = (stored: StoredSettings) =>
  Object.fromEntries(Object.entries(stored).filter(([, value]) => value != null)) as Partial<Settings>

/** The settings a stored file stands for: defaults for what is missing, and themes that no longer exist dropped. */
export function resolveSettings(stored: StoredSettings): Settings {
  const customThemeColors = stored.customThemeColors ?? null
  const customSyntaxColors = stored.customSyntaxColors
    ? { ...syntaxThemeColors(PUFFIN_SYNTAX_ID, null), ...stored.customSyntaxColors }
    : null
  return {
    ...DEFAULTS,
    ...present(stored),
    customThemeColors,
    appTheme: resolveAppTheme(stored.appTheme, customThemeColors),
    customSyntaxColors,
    syntaxTheme: resolveSyntaxTheme(stored.syntaxTheme, customSyntaxColors),
    explain: { ...DEFAULTS.explain, ...stored.explain },
  }
}

function resolveAppTheme(stored: string | null | undefined, custom: ThemeColors | null) {
  if (stored && (findAppTheme(stored) || (stored === CUSTOM_THEME_ID && custom))) return stored
  return DEFAULTS.appTheme
}

function sameColors<T extends object>(a: T, b: T) {
  return (Object.keys(a) as (keyof T)[]).every((key) => String(a[key]).toLowerCase() === String(b[key]).toLowerCase())
}

// Installs from before syntax themes stored only colors: anything but the old defaults was a customization
function resolveSyntaxTheme(stored: string | null | undefined, custom: SyntaxColors | null) {
  if (stored === CUSTOM_SYNTAX_ID) return custom ? CUSTOM_SYNTAX_ID : PUFFIN_SYNTAX_ID
  if (stored) return findSyntaxTheme(stored) ? stored : PUFFIN_SYNTAX_ID
  return custom && !sameColors(custom, LEGACY_DEFAULT_SYNTAX_COLORS) ? CUSTOM_SYNTAX_ID : PUFFIN_SYNTAX_ID
}

async function update(changes: Partial<Settings>) {
  Object.assign(state, changes)
  await persist()
}

const isDefault = (key: keyof Settings) => state[key] === DEFAULTS[key]

const themeColors = computed(() => themeTokens(state.appTheme, state.customThemeColors))
const syntaxColors = computed(() => syntaxThemeColors(state.syntaxTheme, state.customSyntaxColors))

// Custom starts as a copy of the theme in use, so it can be tweaked instead of built from scratch
async function selectAppTheme(id: string) {
  if (id === CUSTOM_THEME_ID && !state.customThemeColors) state.customThemeColors = baseColors(themeColors.value)
  await update({ appTheme: id })
}

async function updateCustomThemeColor(key: keyof ThemeColors, color: string) {
  if (!state.customThemeColors) return
  state.customThemeColors = { ...state.customThemeColors, [key]: color }
  persistSoon()
}

async function selectSyntaxTheme(id: string) {
  if (id === CUSTOM_SYNTAX_ID && !state.customSyntaxColors) state.customSyntaxColors = { ...syntaxColors.value }
  await update({ syntaxTheme: id })
}

async function updateSyntaxColor(token: keyof SyntaxColors, color: string) {
  state.customSyntaxColors = { ...(state.customSyntaxColors ?? syntaxColors.value), [token]: color }
  state.syntaxTheme = CUSTOM_SYNTAX_ID
  persistSoon()
}

const isAppearanceDefault = computed(() => isDefault("appTheme"))
const isSyntaxDefault = computed(() => isDefault("syntaxTheme"))
const isHistoryDefault = computed(() => isDefault("historyMaxCount") && isDefault("historyRetention"))
const isEditorDefault = computed(() => isDefault("vimMode") && isDefault("confirmDestructive"))
const isExplainDefault = computed(() =>
  (Object.keys(DEFAULTS.explain) as (keyof ExplainSettings)[]).every(
    (key) => state.explain[key] === DEFAULTS.explain[key],
  ),
)

const updateHistoryMaxCount = (historyMaxCount: number) => update({ historyMaxCount })
const updateHistoryRetention = (historyRetention: HistoryRetention) => update({ historyRetention })
const resetHistorySettings = () =>
  update({ historyMaxCount: DEFAULTS.historyMaxCount, historyRetention: DEFAULTS.historyRetention })
const updateVimMode = (vimMode: boolean) => update({ vimMode })
const updateConfirmDestructive = (confirmDestructive: boolean) => update({ confirmDestructive })
const updateExplain = (changes: Partial<ExplainSettings>) => update({ explain: { ...state.explain, ...changes } })
const resetAllSettings = () => update(Object.fromEntries(RESET_KEYS.map((key) => [key, DEFAULTS[key]])))

export function useSettingsStore() {
  return {
    appTheme: readonly(toRef(state, "appTheme")),
    customThemeColors: readonly(toRef(state, "customThemeColors")),
    themeColors,
    isAppearanceDefault,
    selectAppTheme,
    updateCustomThemeColor,
    syntaxTheme: readonly(toRef(state, "syntaxTheme")),
    customSyntaxColors: readonly(toRef(state, "customSyntaxColors")),
    syntaxColors,
    isSyntaxDefault,
    selectSyntaxTheme,
    historyMaxCount: toRef(state, "historyMaxCount"),
    historyRetention: toRef(state, "historyRetention"),
    isHistoryDefault,
    vimMode: toRef(state, "vimMode"),
    confirmDestructive: toRef(state, "confirmDestructive"),
    isEditorDefault,
    explain: toRef(state, "explain"),
    isExplainDefault,
    loadSettings,
    updateSyntaxColor,
    updateHistoryMaxCount,
    updateHistoryRetention,
    resetHistorySettings,
    updateVimMode,
    updateConfirmDestructive,
    updateExplain,
    resetAllSettings,
  }
}
