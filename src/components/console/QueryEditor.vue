<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, onActivated, toRef, watch } from "vue"
import * as monaco from "monaco-editor"
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker"
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker"
import { conf as sqlConf, language as sqlLanguage } from "monaco-editor/esm/vs/basic-languages/sql/sql.js"
import type { DatabaseSchema, QueryRun } from "../../types"
import { useQuerySelector, type ActiveStatement } from "../../composables/useQuerySelector"
import { useSchemaCompletion } from "../../composables/useSchemaCompletion"
import { useSettingsStore } from "../../stores/settingsStore"
import { initVimMode, StatusBar } from "monaco-vim"
import VimStatusBar, { type VimModeState } from "./VimStatusBar.vue"
import { defineExCommand, forwardDeadKeys, type ExRange } from "../../helpers/vimCommands"
import { monacoTheme } from "../../theme/monacoTheme"

self.MonacoEnvironment = {
  // The cell viewer edits JSON, whose language service runs in its own worker
  getWorker(_, label) {
    return label === "json" ? new jsonWorker() : new editorWorker()
  },
}

// Monaco loads the SQL tokenizer lazily; a model created before it arrives (the first tab on startup) could stay
// uncolored, so the tokenizer is registered up front, before any model exists
monaco.languages.setMonarchTokensProvider("sql", sqlLanguage)
monaco.languages.setLanguageConfiguration("sql", sqlConf)

// A vim ex command run against the current tab; `prefix` is its shortest accepted abbreviation
export interface ConsoleExCommand {
  name: string
  prefix: string
  // Other full names it answers to; each must be typed out whole
  aliases?: string[]
  // The arguments it takes, as `:help` shows them
  args?: string
  description: string
  // `statements` gives the ones the command covers: those in its line range, as `:'<,'>` gives after a visual
  // selection, else the one under the cursor. Returns a message for the vim status bar, if any.
  run: (tabId: string, args: string, statements: () => string[]) => string | undefined
}

const props = defineProps<{
  tabId: string
  tabIds: string[]
  modelValue: string
  schema: DatabaseSchema | null
  height: number
  exCommands: ConsoleExCommand[]
  // Every statement of the current tab's last run, in order
  runs: QueryRun[]
}>()

const emit = defineEmits<{
  "update:modelValue": [tabId: string, value: string]
  formatQuery: [tabId: string]
  // The statements to run, top to bottom
  execute: [tabId: string, queries: string[]]
  // The statements to show the plan of, the way the last Explain or Analyze did
  explain: [tabId: string, queries: string[]]
}>()

const editorContainer = ref<HTMLElement | null>(null)
let editor: monaco.editor.IStandaloneCodeEditor | null = null

const models = new Map<
  string,
  {
    model: monaco.editor.ITextModel
    viewState: monaco.editor.ICodeEditorViewState | null
  }
>()
let currentId: string | null = null
let syncing = false
// The text the current model holds as of its last emit or sync, which spares reading it back to compare
let knownValue: string | null = null

function syncModel() {
  if (!editor) return
  syncing = true
  try {
    if (currentId !== props.tabId) {
      const previous = currentId && models.get(currentId)
      if (previous) previous.viewState = editor.saveViewState()
      let next = models.get(props.tabId)
      if (!next) {
        next = { model: monaco.editor.createModel(props.modelValue, "sql"), viewState: null }
        models.set(props.tabId, next)
      }
      currentId = props.tabId
      editor.setModel(next.model)
      if (next.viewState) editor.restoreViewState(next.viewState)
      knownValue = null
    }
    if (props.modelValue !== knownValue && editor.getValue() !== props.modelValue) {
      const model = editor.getModel()!
      editor.pushUndoStop()
      editor.executeEdits("console", [{ range: model.getFullModelRange(), text: props.modelValue }])
      editor.pushUndoStop()
    }
    knownValue = props.modelValue
    for (const [id, { model }] of models) {
      if (props.tabIds.includes(id)) continue
      model.dispose()
      models.delete(id)
      runMarkers.delete(id)
    }
  } finally {
    syncing = false
  }
  showRuns()
}

// A glyph on the first line of every statement of each tab's last run, kept on the tab's model while it runs in the
// background. Keyed by run id, so a glyph stays on its statement as the text around it changes.
const runMarkers = new Map<
  string,
  {
    firstRunId: number
    decorations: Map<number, string>
    statuses: Map<number, QueryRun["status"]>
    // When each run's glyph last changed status
    changedAt: Map<number, number>
    // When the run started, which its glyphs slide in from
    startedAt: number
  }
>()

// Monaco reuses the margin's nodes by position and only swaps their classes, so an entrance animation kept on
// the status class would replay on every scroll. A new run's glyphs animate only while marked entering, and
// statuses that end a run only while marked fresh.
// The slide and the delay between one statement's glyph and the next, as in the styles below
const SLIDE_MS = 200
const STAGGER_MS = 40
const MAX_STAGGER = 8
const FRESH_MS = 600
const FINAL_STATUSES = new Set<QueryRun["status"]>(["succeeded", "failed", "cancelled", "skipped"])
let animationTimer: ReturnType<typeof setTimeout> | null = null

const RUN_GLYPHS: Record<QueryRun["status"], { className: string; hover: string }> = {
  pending: { className: "i-lucide-clock query-run--pending", hover: "Waiting for the statements above" },
  running: { className: "i-lucide-loader-2 query-run--running", hover: "Running" },
  succeeded: { className: "i-lucide-circle-check query-run--succeeded", hover: "Succeeded" },
  failed: { className: "i-lucide-circle-x query-run--failed", hover: "Failed" },
  cancelled: { className: "i-lucide-circle-slash query-run--cancelled", hover: "Cancelled" },
  skipped: { className: "i-lucide-circle-dashed query-run--skipped", hover: "Not run: the run stopped before it" },
}

function showRuns() {
  const model = editor?.getModel()
  // During a tab switch the runs can change before the model does
  if (!editor || !model || currentId !== props.tabId) return
  const { runs } = props
  const marker = runMarkers.get(currentId)
  const sameRun = runs.length > 0 && marker?.firstRunId === runs[0].id
  const now = Date.now()
  const changedAt = new Map(
    runs.map((run) => [
      run.id,
      sameRun && marker!.statuses.get(run.id) === run.status ? marker!.changedAt.get(run.id)! : now,
    ]),
  )
  const isFresh = (run: QueryRun) => FINAL_STATUSES.has(run.status) && now - changedAt.get(run.id)! < FRESH_MS
  const startedAt = sameRun ? marker!.startedAt : now
  // Each glyph waits for the ones above it, up to MAX_STAGGER steps
  const stagger = (index: number) => Math.min(index, MAX_STAGGER)
  const enterMs = SLIDE_MS + STAGGER_MS * stagger(runs.length - 1)
  const entering = now - startedAt < enterMs
  const animationClasses = (run: QueryRun, index: number) =>
    [
      entering ? " query-run--enter" : "",
      entering && stagger(index) ? ` query-run--stagger-${stagger(index)}` : "",
      isFresh(run) ? " query-run--fresh" : "",
    ].join("")
  let positions: (monaco.IPosition | null)[]
  if (sameRun) {
    positions = runs.map((run) => {
      const decoration = marker!.decorations.get(run.id)
      return (decoration && model.getDecorationRange(decoration)?.getStartPosition()) || null
    })
  } else {
    // A new run: a statement is marked only if its text is still a statement of the editor,
    // which also skips runs of the whole buffer
    const segments = querySelector?.findSegments(runs.map((run) => run.sql)) ?? []
    positions = runs.map((_, i) => {
      const segment = segments[i]
      return segment ? model.getPositionAt(segment.start) : null
    })
  }
  const shown = runs.flatMap((run, index) => {
    const position = positions[index]
    return position ? [{ run, index, position }] : []
  })
  const ids = model.deltaDecorations(
    [...(marker?.decorations.values() ?? [])],
    shown.map(({ run, index, position }) => {
      const glyph = RUN_GLYPHS[run.status]
      return {
        range: monaco.Range.fromPositions(position),
        options: {
          glyphMarginClassName: `query-run ${glyph.className}${animationClasses(run, index)}`,
          glyphMarginHoverMessage: { value: run.error ? `${glyph.hover}: ${run.error}` : glyph.hover },
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      }
    }),
  )
  if (runs.length) {
    runMarkers.set(currentId, {
      firstRunId: runs[0].id,
      decorations: new Map(shown.map(({ run }, i) => [run.id, ids[i]])),
      statuses: new Map(runs.map((run) => [run.id, run.status])),
      changedAt,
      startedAt,
    })
  } else {
    runMarkers.delete(currentId)
  }
  // Drops the animation marks once their animations are over
  if (animationTimer) clearTimeout(animationTimer)
  const animating = shown.length > 0 && (entering || shown.some(({ run }) => isFresh(run)))
  animationTimer = animating ? setTimeout(showRuns, (entering ? enterMs - (now - startedAt) : FRESH_MS) + 50) : null
}
const { syntaxColors, themeColors, vimMode } = useSettingsStore()
let querySelector: ReturnType<typeof useQuerySelector> | null = null
let schemaCompletion: ReturnType<typeof useSchemaCompletion> | null = null

const vimStatusBar = ref<InstanceType<typeof VimStatusBar> | null>(null)
const vimModeState = ref<VimModeState>({ mode: "normal" })
const cursor = ref<{ line: number; column: number } | null>(null)
// Counted by the query selector, which waits for typing to pause as splitting the text is linear in its length
const statement = ref<ActiveStatement | null>(null)

function trackPosition() {
  const position = editor?.getPosition()
  cursor.value = position ? { line: position.lineNumber, column: position.column } : null
}
let vim: { dispose(): void } | null = null
let disposeExCommands: (() => void)[] = []
let disposeDeadKeys: (() => void) | null = null

// The mode badge is rendered by VimStatusBar; the rest of monaco-vim's status bar stays as is
class ModeAwareStatusBar extends StatusBar {
  setMode(ev: VimModeState) {
    vimModeState.value = ev
  }

  // The status line is always shown, and monaco-vim's inline `display: block` would break its flex layout
  toggleVisibility() {}
}

let appliedTheme = ""
let themeVersion = 0

// Redefining the active theme in place leaves rendered tokens on stale colors, so each change gets a new name
function applyTheme() {
  const data = monacoTheme(themeColors.value, syntaxColors.value)
  const key = JSON.stringify(data)
  if (key === appliedTheme) return
  appliedTheme = key
  const name = `puffin-${++themeVersion}`
  monaco.editor.defineTheme(name, data)
  monaco.editor.setTheme(name)
}

function setVimMode(enabled: boolean) {
  vim?.dispose()
  const container = vimStatusBar.value?.container
  vim = enabled && editor && container ? initVimMode(editor, container, ModeAwareStatusBar) : null
}

onMounted(() => {
  if (!editorContainer.value) return

  editor = monaco.editor.create(editorContainer.value, {
    model: null,
    automaticLayout: true,
    fontSize: 13,
    lineHeight: 21,
    padding: { top: 12, bottom: 12 },
    minimap: { enabled: false },
    lineNumbersMinChars: 3,
    renderLineHighlight: "line",
    overviewRulerLanes: 0,
    hideCursorInOverviewRuler: true,
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
    // Only schema-aware suggestions; words from the buffer are mostly noise in SQL
    wordBasedSuggestions: "off",
    quickSuggestions: { other: true, comments: false, strings: false },
    suggest: { showWords: false, insertMode: "replace" },
    fontFamily: "'JetBrainsMono Nerd Font', 'JetBrains Mono', monospace",
    scrollBeyondLastLine: false,
    // Holds the status of the last run statement
    glyphMargin: true,
  })

  applyTheme()

  // Monaco caches glyph widths at creation; if the font finishes loading later the cursor drifts.
  document.fonts.ready.then(() => monaco.editor.remeasureFonts())

  syncModel()

  // Set up query selector (highlight + cursor detection)
  querySelector = useQuerySelector(editor, (active) => {
    statement.value = active
  })
  showRuns()

  schemaCompletion = useSchemaCompletion(editor, toRef(props, "schema"))

  editor.onDidChangeCursorPosition(trackPosition)
  editor.onDidChangeModel(trackPosition)
  editor.onDidChangeModelContent(trackPosition)
  trackPosition()

  editor.onDidChangeModelContent(() => {
    if (syncing || !currentId || !editor) return
    knownValue = editor.getValue()
    emit("update:modelValue", currentId, knownValue)
  })

  // Bind Ctrl+Enter (Cmd+Enter on Mac) to execute the selected statements, or the one under the cursor
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
    const queries = getQueriesToRun()
    if (queries.length && currentId) emit("execute", currentId, queries)
  })

  // Ctrl+Shift+Enter repeats the last Explain or Analyze; Monaco's own binding inserts a line above
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => {
    const queries = getQueriesToRun()
    if (queries.length && currentId) emit("explain", currentId, queries)
  })

  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    if (currentId) emit("formatQuery", currentId)
  })

  disposeDeadKeys = forwardDeadKeys(editor, () => vim)

  disposeExCommands = props.exCommands.flatMap(({ name, prefix, aliases = [], run }) =>
    [{ name, prefix }, ...aliases.map((alias) => ({ name: alias, prefix: alias }))].map((command) =>
      defineExCommand(editor!, command.name, command.prefix, (args, range) =>
        currentId ? run(currentId, args, () => getQueriesToRun(range ?? undefined)) : undefined,
      ),
    ),
  )
  setVimMode(vimMode.value)
})

// Re-apply theme whenever user changes syntax colors
watch([syntaxColors, themeColors], applyTheme)

watch(vimMode, setVimMode)

function getQueriesToRun(lines?: ExRange): string[] {
  return querySelector?.getSegmentsToRun(lines).map((segment) => segment.text) ?? []
}

// Adds `text` after a blank line, which makes it a statement of its own, and puts the cursor on it
function appendText(text: string) {
  const model = editor?.getModel()
  if (!editor || !model) return
  const end = model.getFullModelRange().getEndPosition()
  const separator = model.getValueLength() ? "\n\n" : ""
  editor.executeEdits("append", [{ range: monaco.Range.fromPositions(end), text: separator + text }])
  const start = { lineNumber: end.lineNumber + (separator ? 2 : 0), column: separator ? 1 : end.column }
  editor.setPosition(start)
  editor.revealPositionInCenter(start)
  editor.focus()
}

defineExpose({ getQueriesToRun, appendText, focus: () => editor?.focus() })

// The kept-alive console leaves the document while another page shows, and Monaco measured it as empty then
onActivated(() => editor?.layout())

watch([() => props.tabId, () => props.tabIds, () => props.modelValue], syncModel)
watch(() => props.runs, showRuns)

onBeforeUnmount(() => {
  // vim hooks into the editor's listeners, so it goes before the editor
  vim?.dispose()
  for (const dispose of disposeExCommands) dispose()
  disposeDeadKeys?.()
  querySelector?.dispose()
  schemaCompletion?.dispose()
  editor?.dispose()
  for (const { model } of models.values()) model.dispose()
  models.clear()
  runMarkers.clear()
  if (animationTimer) clearTimeout(animationTimer)
})
</script>

<template>
  <div class="w-full flex flex-col bg-pf-bg" :style="{ height: height + 'px' }">
    <div relative flex-1 min-h-0>
      <div ref="editorContainer" class="absolute inset-0"></div>
      <div absolute right-4 top-3 z-1 pointer-events-none>
        <slot name="overlay" />
      </div>
    </div>
    <slot name="divider" />
    <VimStatusBar ref="vimStatusBar" :vim="vimMode" :mode="vimModeState" :statement="statement" :cursor="cursor" />
  </div>
</template>

<style>
/* Active query background highlight */
.active-query-highlight {
  background-color: rgb(var(--pf-accent-bright) / 0.045);
}

/*
  Last run status, in the glyph margin. Monaco sizes the margin cell to the margin width by the line height,
  so the icon class only supplies --un-icon and a centered square draws it, which also spins around its own center.
*/
.cgmr.query-run {
  -webkit-mask: none;
  mask: none;
  background: none;
}
.cgmr.query-run::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  -webkit-mask: var(--un-icon) no-repeat center / 100% 100%;
  mask: var(--un-icon) no-repeat center / 100% 100%;
  background-color: currentColor;
}
.cgmr.query-run--pending {
  color: rgb(var(--pf-muted));
}
.cgmr.query-run--running {
  color: rgb(var(--pf-info-400));
}
.cgmr.query-run--succeeded {
  color: rgb(var(--pf-accent-bright));
}
.cgmr.query-run--failed {
  color: rgb(var(--pf-danger-400));
}
.cgmr.query-run--cancelled {
  color: rgb(var(--pf-warn-400));
}
.cgmr.query-run--skipped {
  color: #eab308;
}

/* Running: spins and glows; the glow sits on the cell, since a filter on the masked icon is masked away */
.cgmr.query-run--running::before {
  animation: query-run-spin 1s linear infinite;
}
.cgmr.query-run--running {
  animation: query-run-glow 1.2s ease-in-out infinite;
}

/* A new run's glyphs slide in from the left; on the cell, since the icon itself spins or pops */
.cgmr.query-run--enter {
  animation: query-run-slide 200ms ease-out backwards;
}
.cgmr.query-run--enter.query-run--running {
  animation:
    query-run-slide 200ms ease-out backwards,
    query-run-glow 1.2s ease-in-out infinite;
}
/* One step (STAGGER_MS) per statement above, hidden until its turn */
.cgmr.query-run--enter.query-run--stagger-1 {
  animation-delay: 40ms;
}
.cgmr.query-run--enter.query-run--stagger-2 {
  animation-delay: 80ms;
}
.cgmr.query-run--enter.query-run--stagger-3 {
  animation-delay: 120ms;
}
.cgmr.query-run--enter.query-run--stagger-4 {
  animation-delay: 160ms;
}
.cgmr.query-run--enter.query-run--stagger-5 {
  animation-delay: 200ms;
}
.cgmr.query-run--enter.query-run--stagger-6 {
  animation-delay: 240ms;
}
.cgmr.query-run--enter.query-run--stagger-7 {
  animation-delay: 280ms;
}
.cgmr.query-run--enter.query-run--stagger-8 {
  animation-delay: 320ms;
}

/* A status that ends the run makes an entrance */
.cgmr.query-run--fresh.query-run--succeeded::before {
  animation: query-run-pop 450ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.cgmr.query-run--fresh.query-run--failed::before {
  animation: query-run-shake 450ms ease-in-out;
}
.cgmr.query-run--fresh.query-run--cancelled::before {
  animation: query-run-twist 450ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.cgmr.query-run--fresh.query-run--skipped::before {
  animation: query-run-fade 320ms ease-out;
}

@keyframes query-run-spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes query-run-slide {
  from {
    transform: translateX(-8px);
    opacity: 0;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes query-run-glow {
  0%,
  100% {
    filter: drop-shadow(0 0 0 transparent);
  }
  50% {
    filter: drop-shadow(0 0 3px currentColor);
  }
}
@keyframes query-run-pop {
  from {
    transform: scale(0.3) rotate(-30deg);
    opacity: 0;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes query-run-shake {
  0% {
    transform: scale(0.6);
    opacity: 0;
  }
  30% {
    transform: scale(1.1) translateX(-2px);
    opacity: 1;
  }
  50% {
    transform: translateX(2px);
  }
  70% {
    transform: translateX(-1.5px);
  }
  85% {
    transform: translateX(1px);
  }
  100% {
    transform: none;
  }
}
@keyframes query-run-twist {
  from {
    transform: rotate(-120deg) scale(0.5);
    opacity: 0;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes query-run-fade {
  from {
    transform: scale(0.7);
    opacity: 0;
  }
  to {
    transform: none;
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cgmr.query-run,
  .cgmr.query-run::before {
    animation: none !important;
  }
}

/* Left gutter bar indicator */
.active-query-gutter {
  background-color: rgb(var(--pf-accent-bright));
  width: 2px !important;
  margin-left: 3px;
}
</style>
