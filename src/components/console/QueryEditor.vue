<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, toRef, watch } from "vue"
import * as monaco from "monaco-editor"
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker"
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker"
import type { DatabaseSchema, QueryRun } from "../../types"
import { useQuerySelector } from "../../composables/useQuerySelector"
import { useSchemaCompletion } from "../../composables/useSchemaCompletion"
import { useSettingsStore } from "../../stores/settingsStore"
import { initVimMode, StatusBar } from "monaco-vim"
import VimStatusBar, { type VimModeState } from "./VimStatusBar.vue"
import { defineExCommand, forwardDeadKeys } from "../../helpers/vimCommands"

self.MonacoEnvironment = {
  // The cell viewer edits JSON, whose language service runs in its own worker
  getWorker(_, label) {
    return label === "json" ? new jsonWorker() : new editorWorker()
  },
}

// A vim ex command run against the current tab; `prefix` is its shortest accepted abbreviation
export interface ConsoleExCommand {
  name: string
  prefix: string
  // Returns a message for the vim status bar, if any
  run: (tabId: string, args: string) => string | undefined
}

const props = defineProps<{
  tabId: string
  tabIds: string[]
  modelValue: string
  schema: DatabaseSchema | null
  height: number
  exCommands: ConsoleExCommand[]
  // The current tab's last run
  run: QueryRun | null
}>()

const emit = defineEmits<{
  "update:modelValue": [tabId: string, value: string]
  formatQuery: [tabId: string]
  execute: [tabId: string, query: string]
}>()

const editorContainer = ref<HTMLElement | null>(null)
let editor: monaco.editor.IStandaloneCodeEditor | null = null

const models = new Map<string, {
  model: monaco.editor.ITextModel
  viewState: monaco.editor.ICodeEditorViewState | null
}>()
let currentId: string | null = null
let syncing = false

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
    }
    if (editor.getValue() !== props.modelValue) {
      const model = editor.getModel()!
      editor.pushUndoStop()
      editor.executeEdits("console", [{ range: model.getFullModelRange(), text: props.modelValue }])
      editor.pushUndoStop()
    }
    for (const [id, { model }] of models) {
      if (props.tabIds.includes(id)) continue
      model.dispose()
      models.delete(id)
      runMarkers.delete(id)
    }
  } finally {
    syncing = false
  }
  showRun()
}

// A glyph on the first line of the statement each tab last ran, kept on the tab's model while it runs in the background
const runMarkers = new Map<string, { runId: number; decorations: string[] }>()

const RUN_GLYPHS: Record<QueryRun["status"], { className: string; hover: string }> = {
  running: { className: "i-lucide-loader-2 query-run--running", hover: "Running" },
  succeeded: { className: "i-lucide-circle-check query-run--succeeded", hover: "Succeeded" },
  failed: { className: "i-lucide-circle-x query-run--failed", hover: "Failed" },
  cancelled: { className: "i-lucide-circle-slash query-run--cancelled", hover: "Cancelled" },
}

function showRun() {
  const model = editor?.getModel()
  // During a tab switch the run can change before the model does
  if (!editor || !model || currentId !== props.tabId) return
  const { run } = props
  const marker = runMarkers.get(currentId)
  let position: monaco.IPosition | null = null
  if (run && marker?.runId === run.id) {
    position = model.getDecorationRange(marker.decorations[0] ?? "")?.getStartPosition() ?? null
  } else if (run) {
    // A new run: marked only if its text is still a statement of the editor, which also skips runs of the whole buffer
    const segment = querySelector?.findSegment(run.sql)
    position = segment ? model.getPositionAt(segment.start) : null
  }
  const glyph = run && RUN_GLYPHS[run.status]
  const decorations = model.deltaDecorations(marker?.decorations ?? [], position && glyph ? [{
    range: monaco.Range.fromPositions(position),
    options: {
      glyphMarginClassName: `query-run ${glyph.className}`,
      glyphMarginHoverMessage: { value: run.error ? `${glyph.hover}: ${run.error}` : glyph.hover },
      stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
    },
  }] : [])
  if (run) runMarkers.set(currentId, { runId: run.id, decorations })
  else runMarkers.delete(currentId)
}
const { syntaxColors, vimMode } = useSettingsStore()
let querySelector: ReturnType<typeof useQuerySelector> | null = null
let schemaCompletion: ReturnType<typeof useSchemaCompletion> | null = null

const vimStatusBar = ref<InstanceType<typeof VimStatusBar> | null>(null)
const vimModeState = ref<VimModeState>({ mode: "normal" })
let vim: { dispose(): void } | null = null
let disposeExCommands: (() => void)[] = []
let disposeDeadKeys: (() => void) | null = null

// The mode badge is rendered by VimStatusBar; the rest of monaco-vim's status bar stays as is
class ModeAwareStatusBar extends StatusBar {
  setMode(ev: VimModeState) {
    vimModeState.value = ev
  }

  // VimStatusBar's v-show already handles visibility, and monaco-vim's inline `display: block` would break its flex layout
  toggleVisibility() {}
}

function applyTheme() {
  const colors = syntaxColors.value
  monaco.editor.defineTheme("puffin-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword.sql", foreground: colors.keyword.replace("#", "") },
      { token: "operator.sql", foreground: colors.keyword.replace("#", "") },
      { token: "predefined.sql", foreground: colors.function.replace("#", "") },
      { token: "string.sql", foreground: colors.string.replace("#", "") },
      { token: "number.sql", foreground: colors.number.replace("#", "") },
      {
        token: "comment.sql",
        foreground: colors.comment.replace("#", ""),
        fontStyle: "italic",
      },
      { token: "type.sql", foreground: colors.type.replace("#", "") },
      { token: "delimiter.sql", foreground: colors.punct.replace("#", "") },
      { token: "identifier.sql", foreground: colors.ident.replace("#", "") },
    ],
    colors: {
      "editor.background": "#0d1117",
    },
  })
  monaco.editor.setTheme("puffin-dark")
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
    fontSize: 14,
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
  querySelector = useQuerySelector(editor)
  showRun()

  schemaCompletion = useSchemaCompletion(editor, toRef(props, "schema"))

  editor.onDidChangeModelContent(() => {
    if (!syncing && currentId && editor) emit("update:modelValue", currentId, editor.getValue())
  })

  // Bind Ctrl+Enter (Cmd+Enter on Mac) to execute
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
    const query = querySelector?.getQueryAtCursor()
    if (query && currentId) emit("execute", currentId, query)
  })

  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    if (currentId) emit("formatQuery", currentId)
  })

  disposeDeadKeys = forwardDeadKeys(editor, () => vim)

  disposeExCommands = props.exCommands.map(({ name, prefix, run }) =>
    defineExCommand(editor!, name, prefix, (args) => (currentId ? run(currentId, args) : undefined)),
  )
  setVimMode(vimMode.value)
})

// Re-apply theme whenever user changes syntax colors
watch(syntaxColors, () => applyTheme(), { deep: true })

watch(vimMode, setVimMode)

function getQueryAtCursor(): string | null {
  return querySelector?.getQueryAtCursor() ?? null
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

defineExpose({ getQueryAtCursor, appendText })

watch([() => props.tabId, () => props.tabIds, () => props.modelValue], syncModel)
watch(() => props.run, showRun)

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
})
</script>

<template>
  <div class="w-full flex flex-col" :style="{ height: height + 'px' }" bg="[#0d1117]">
    <div ref="editorContainer" class="w-full flex-1 min-h-0"></div>

    <VimStatusBar v-show="vimMode" ref="vimStatusBar" :mode="vimModeState" />
  </div>
</template>

<style>
/* Active query background highlight */
.active-query-highlight {
  background-color: rgba(30, 80, 60, 0.15);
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
.cgmr.query-run--running { color: #9ca3af; }
.cgmr.query-run--running::before { animation: query-run-spin 1s linear infinite; }
.cgmr.query-run--succeeded { color: #10b981; }
.cgmr.query-run--failed { color: #f87171; }
.cgmr.query-run--cancelled { color: #fbbf24; }

@keyframes query-run-spin {
  to { transform: rotate(360deg); }
}

/* Left gutter bar indicator */
.active-query-gutter {
  background-color: #10b981;
  width: 2px !important;
  margin-left: 3px;
}
</style>
