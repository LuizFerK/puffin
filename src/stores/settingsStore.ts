import { ref, readonly, computed } from "vue"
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

const DEFAULT_EXPLAIN: ExplainSettings = { asPlan: true, buffers: true, verbose: false, settings: false }

const DEFAULT_HISTORY_MAX_COUNT = 50
const DEFAULT_HISTORY_RETENTION: HistoryRetention = "forever"
const DEFAULT_VIM_MODE = false
const DEFAULT_CONFIRM_DESTRUCTIVE = true

const STORE_FILE = "settings.json"

const appTheme = ref(PUFFIN_THEME_ID)
const customThemeColors = ref<ThemeColors | null>(null)
const syntaxTheme = ref(PUFFIN_SYNTAX_ID)
const customSyntaxColors = ref<SyntaxColors | null>(null)
const historyMaxCount = ref(DEFAULT_HISTORY_MAX_COUNT)
const historyRetention = ref<HistoryRetention>(DEFAULT_HISTORY_RETENTION)
const vimMode = ref(DEFAULT_VIM_MODE)
const confirmDestructive = ref(DEFAULT_CONFIRM_DESTRUCTIVE)
const explain = ref<ExplainSettings>({ ...DEFAULT_EXPLAIN })
const loaded = ref(false)

const getStore = lazyStore(STORE_FILE)

async function persist() {
  const s = await getStore()
  await s.set("appTheme", appTheme.value)
  await s.set("customThemeColors", customThemeColors.value)
  await s.set("syntaxTheme", syntaxTheme.value)
  await s.set("syntaxColors", customSyntaxColors.value)
  await s.set("historyMaxCount", historyMaxCount.value)
  await s.set("historyRetention", historyRetention.value)
  await s.set("vimMode", vimMode.value)
  await s.set("confirmDestructive", confirmDestructive.value)
  await s.set("explain", explain.value)
}

async function loadSettings() {
  if (loaded.value) return
  const s = await getStore()

  const rawAppTheme = await s.get<string>("appTheme")
  const rawCustomTheme = await s.get<ThemeColors>("customThemeColors")
  if (rawCustomTheme) customThemeColors.value = rawCustomTheme
  if (rawAppTheme && (findAppTheme(rawAppTheme) || (rawAppTheme === CUSTOM_THEME_ID && rawCustomTheme))) {
    appTheme.value = rawAppTheme
  }

  const rawSyntaxTheme = await s.get<string>("syntaxTheme")
  const rawSyntaxColors = await s.get<SyntaxColors>("syntaxColors")
  if (rawSyntaxColors) customSyntaxColors.value = { ...syntaxThemeColors(PUFFIN_SYNTAX_ID, null), ...rawSyntaxColors }
  syntaxTheme.value = resolveSyntaxTheme(rawSyntaxTheme, customSyntaxColors.value)

  const rawMaxCount = await s.get<number>("historyMaxCount")
  if (rawMaxCount != null) {
    historyMaxCount.value = rawMaxCount
  }

  const rawRetention = await s.get<HistoryRetention>("historyRetention")
  if (rawRetention) {
    historyRetention.value = rawRetention
  }

  const rawVimMode = await s.get<boolean>("vimMode")
  if (rawVimMode != null) {
    vimMode.value = rawVimMode
  }

  const rawConfirmDestructive = await s.get<boolean>("confirmDestructive")
  if (rawConfirmDestructive != null) {
    confirmDestructive.value = rawConfirmDestructive
  }

  const rawExplain = await s.get<Partial<ExplainSettings>>("explain")
  if (rawExplain) {
    explain.value = { ...DEFAULT_EXPLAIN, ...rawExplain }
  }

  loaded.value = true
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

const themeColors = computed(() => themeTokens(appTheme.value, customThemeColors.value))
const syntaxColors = computed(() => syntaxThemeColors(syntaxTheme.value, customSyntaxColors.value))

// Custom starts as a copy of the theme in use, so it can be tweaked instead of built from scratch
async function selectAppTheme(id: string) {
  if (id === CUSTOM_THEME_ID && !customThemeColors.value) {
    customThemeColors.value = baseColors(themeColors.value)
  }
  appTheme.value = id
  await persist()
}

async function updateCustomThemeColor(key: keyof ThemeColors, color: string) {
  if (!customThemeColors.value) return
  customThemeColors.value = { ...customThemeColors.value, [key]: color }
  await persist()
}

async function selectSyntaxTheme(id: string) {
  if (id === CUSTOM_SYNTAX_ID && !customSyntaxColors.value) customSyntaxColors.value = { ...syntaxColors.value }
  syntaxTheme.value = id
  await persist()
}

async function updateSyntaxColor(token: keyof SyntaxColors, color: string) {
  customSyntaxColors.value = { ...(customSyntaxColors.value ?? syntaxColors.value), [token]: color }
  syntaxTheme.value = CUSTOM_SYNTAX_ID
  await persist()
}

const isAppearanceDefault = computed(() => appTheme.value === PUFFIN_THEME_ID)
const isSyntaxDefault = computed(() => syntaxTheme.value === PUFFIN_SYNTAX_ID)

async function updateHistoryMaxCount(count: number) {
  historyMaxCount.value = count
  await persist()
}

async function updateHistoryRetention(retention: HistoryRetention) {
  historyRetention.value = retention
  await persist()
}

const isHistoryDefault = computed(
  () =>
    historyMaxCount.value === DEFAULT_HISTORY_MAX_COUNT &&
    historyRetention.value === DEFAULT_HISTORY_RETENTION,
)

async function resetHistorySettings() {
  historyMaxCount.value = DEFAULT_HISTORY_MAX_COUNT
  historyRetention.value = DEFAULT_HISTORY_RETENTION
  await persist()
}

async function updateVimMode(enabled: boolean) {
  vimMode.value = enabled
  await persist()
}

async function updateConfirmDestructive(enabled: boolean) {
  confirmDestructive.value = enabled
  await persist()
}

async function updateExplain(changes: Partial<ExplainSettings>) {
  explain.value = { ...explain.value, ...changes }
  await persist()
}

const isExplainDefault = computed(() =>
  (Object.keys(DEFAULT_EXPLAIN) as (keyof ExplainSettings)[]).every((key) => explain.value[key] === DEFAULT_EXPLAIN[key]),
)

const isEditorDefault = computed(
  () =>
    vimMode.value === DEFAULT_VIM_MODE &&
    confirmDestructive.value === DEFAULT_CONFIRM_DESTRUCTIVE,
)

async function resetAllSettings() {
  appTheme.value = PUFFIN_THEME_ID
  syntaxTheme.value = PUFFIN_SYNTAX_ID
  historyMaxCount.value = DEFAULT_HISTORY_MAX_COUNT
  historyRetention.value = DEFAULT_HISTORY_RETENTION
  vimMode.value = DEFAULT_VIM_MODE
  confirmDestructive.value = DEFAULT_CONFIRM_DESTRUCTIVE
  explain.value = { ...DEFAULT_EXPLAIN }
  await persist()
}

export function useSettingsStore() {
  return {
    appTheme: readonly(appTheme),
    customThemeColors: readonly(customThemeColors),
    themeColors,
    isAppearanceDefault,
    selectAppTheme,
    updateCustomThemeColor,
    syntaxTheme: readonly(syntaxTheme),
    customSyntaxColors: readonly(customSyntaxColors),
    syntaxColors,
    isSyntaxDefault,
    selectSyntaxTheme,
    historyMaxCount,
    historyRetention,
    isHistoryDefault,
    vimMode,
    confirmDestructive,
    isEditorDefault,
    explain,
    isExplainDefault,
    loaded,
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
