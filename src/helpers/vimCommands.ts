import type * as monaco from "monaco-editor"
import { VimMode } from "monaco-vim"

// The lines an ex command was given, counted from 1, as in `:3,7cmd` or the `:'<,'>` a visual selection fills in
export interface ExRange {
  start: number
  end: number
}

// Returns a message for the vim status bar, if any
export type ExCommandHandler = (argString: string, range: ExRange | null) => string | undefined

interface ExCommandContext {
  editor: monaco.editor.ICodeEditor
  openNotification(text: string): void
}

// The runtime API monaco-vim inherits from CodeMirror; its typings leave it out
const { Vim } = VimMode as unknown as {
  Vim: {
    // `line` and `lineEnd` count from 0
    defineEx(
      name: string,
      prefix: string,
      fn: (cm: ExCommandContext, params: { argString?: string; line?: number; lineEnd?: number }) => void,
    ): void
    handleKey(cm: VimAdapter, key: string, origin: string): boolean
  }
}

// The adapter returned by initVimMode, with the CodeMirror vim state its typings leave out
interface VimAdapter {
  state: { vim?: { insertMode?: boolean } }
}

// The accent an input method previews for each us(intl)-style dead key, and the key vim expects
const DEAD_KEYS: Record<string, string> = {
  "\u00b4": "'",
  "\u00a8": '"',
  "`": "`",
  "~": "~",
  "^": "^",
}

// The accent is sent when the composition starts, so only what combined with it is left: "á" gives
// "a", while a bare accent or apostrophe means nothing did
function remainingKeys(committed: string): string {
  if ([...committed].every((c) => c in DEAD_KEYS || c === "'" || c === '"')) return ""
  return committed.normalize("NFD").replace(/\p{M}/gu, "")
}

// Under WebKitGTK a dead key gives no key in its keydown: the input method composes it with the
// next key, and the result is typed into the buffer even in normal mode. Outside insert mode the
// composition is kept from Monaco and its keys go to vim instead.
export function forwardDeadKeys(editor: monaco.editor.ICodeEditor, getVim: () => unknown): () => void {
  const node = editor.getDomNode()
  if (!node) return () => {}
  let composing = false
  let forwarded = false

  const vim = () => getVim() as VimAdapter | null
  const send = (keys: string) => {
    for (const key of keys) {
      const adapter = vim()
      if (!adapter) return
      if (adapter.state.vim?.insertMode) editor.trigger("keyboard", "type", { text: key })
      else Vim.handleKey(adapter, key, "user")
    }
  }

  const onComposition = (event: Event) => {
    const { type, data } = event as CompositionEvent
    if (type === "compositionstart") {
      const adapter = vim()
      composing = !!adapter && !adapter.state.vim?.insertMode
      forwarded = false
    }
    if (!composing) return
    event.stopPropagation()
    if (type === "compositionupdate" && !forwarded && DEAD_KEYS[data]) {
      forwarded = true
      send(DEAD_KEYS[data])
    }
    // WebKitGTK clears the preview with an empty compositionend, then commits in a second one
    if (type === "compositionend" && data) {
      composing = false
      send(remainingKeys(data))
      // Monaco never saw the input method write to its textarea; refocusing makes it rewrite it
      setTimeout(() => {
        node.querySelector("textarea")?.blur()
        editor.focus()
      })
    }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // A key the input method doesn't hold means a cancelled composition left no commit behind
    if (event.keyCode !== 229) {
      composing = false
      return
    }
    // monaco-vim reads a held key as "Unidentified", which cancels a pending operator like ci
    const adapter = vim()
    if (composing || (adapter && !adapter.state.vim?.insertMode)) event.stopPropagation()
  }

  const types = ["compositionstart", "compositionupdate", "compositionend", "beforeinput", "input"]
  for (const type of types) node.addEventListener(type, onComposition, true)
  node.addEventListener("keydown", onKeyDown, true)
  return () => {
    for (const type of types) node.removeEventListener(type, onComposition, true)
    node.removeEventListener("keydown", onKeyDown, true)
  }
}

// Vim's ex commands are global, so each one dispatches to the handler of the editor that ran it
const handlers = new Map<string, WeakMap<monaco.editor.ICodeEditor, ExCommandHandler>>()

export function defineExCommand(
  editor: monaco.editor.ICodeEditor,
  name: string,
  prefix: string,
  handler: ExCommandHandler,
): () => void {
  let byEditor = handlers.get(name)
  if (!byEditor) {
    const registered = new WeakMap<monaco.editor.ICodeEditor, ExCommandHandler>()
    Vim.defineEx(name, prefix, (cm, params) => {
      const { line, lineEnd = line } = params
      // Vim asks before running a backwards range such as `:7,3cmd`; here it is simply turned around
      const range =
        line === undefined ? null : { start: Math.min(line, lineEnd!) + 1, end: Math.max(line, lineEnd!) + 1 }
      const message = registered.get(cm.editor)?.(params.argString?.trim() ?? "", range)
      if (message) cm.openNotification(message)
    })
    handlers.set(name, (byEditor = registered))
  }
  byEditor.set(editor, handler)
  return () => byEditor.delete(editor)
}
