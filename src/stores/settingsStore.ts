import { ref, readonly, computed } from "vue"
import { lazyStore } from "../helpers/storeHelpers"
import type { ExplainDefaults } from "../sql/explain/rewrite"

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

export interface SyntaxColors {
  keyword: string
  function: string
  string: string
  number: string
  comment: string
  type: string
  punct: string
  ident: string
}

const DEFAULT_SYNTAX_COLORS: SyntaxColors = {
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

const syntaxColors = ref<SyntaxColors>({ ...DEFAULT_SYNTAX_COLORS })
const historyMaxCount = ref(DEFAULT_HISTORY_MAX_COUNT)
const historyRetention = ref<HistoryRetention>(DEFAULT_HISTORY_RETENTION)
const vimMode = ref(DEFAULT_VIM_MODE)
const confirmDestructive = ref(DEFAULT_CONFIRM_DESTRUCTIVE)
const explain = ref<ExplainSettings>({ ...DEFAULT_EXPLAIN })
const loaded = ref(false)

const getStore = lazyStore(STORE_FILE)

async function persist() {
  const s = await getStore()
  await s.set("syntaxColors", syntaxColors.value)
  await s.set("historyMaxCount", historyMaxCount.value)
  await s.set("historyRetention", historyRetention.value)
  await s.set("vimMode", vimMode.value)
  await s.set("confirmDestructive", confirmDestructive.value)
  await s.set("explain", explain.value)
}

async function loadSettings() {
  if (loaded.value) return
  const s = await getStore()

  const raw = await s.get<SyntaxColors>("syntaxColors")
  if (raw) {
    syntaxColors.value = { ...DEFAULT_SYNTAX_COLORS, ...raw }
  }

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

async function updateSyntaxColor(token: keyof SyntaxColors, color: string) {
  syntaxColors.value = { ...syntaxColors.value, [token]: color }
  await persist()
}

async function resetSyntaxColors() {
  syntaxColors.value = { ...DEFAULT_SYNTAX_COLORS }
  await persist()
}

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
  syntaxColors.value = { ...DEFAULT_SYNTAX_COLORS }
  historyMaxCount.value = DEFAULT_HISTORY_MAX_COUNT
  historyRetention.value = DEFAULT_HISTORY_RETENTION
  vimMode.value = DEFAULT_VIM_MODE
  confirmDestructive.value = DEFAULT_CONFIRM_DESTRUCTIVE
  explain.value = { ...DEFAULT_EXPLAIN }
  await persist()
}

export function useSettingsStore() {
  return {
    syntaxColors,
    defaultSyntaxColors: readonly(ref(DEFAULT_SYNTAX_COLORS)),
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
    resetSyntaxColors,
    updateHistoryMaxCount,
    updateHistoryRetention,
    resetHistorySettings,
    updateVimMode,
    updateConfirmDestructive,
    updateExplain,
    resetAllSettings,
  }
}
