import type * as monaco from "monaco-editor"
import { VimMode } from "monaco-vim"

// Returns a message for the vim status bar, if any
export type ExCommandHandler = (argString: string) => string | undefined

interface ExCommandContext {
  editor: monaco.editor.ICodeEditor
  openNotification(text: string): void
}

// The runtime API monaco-vim inherits from CodeMirror; its typings leave it out
const { Vim } = VimMode as unknown as {
  Vim: {
    defineEx(name: string, prefix: string, fn: (cm: ExCommandContext, params: { argString?: string }) => void): void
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
      const message = registered.get(cm.editor)?.(params.argString?.trim() ?? "")
      if (message) cm.openNotification(message)
    })
    handlers.set(name, (byEditor = registered))
  }
  byEditor.set(editor, handler)
  return () => byEditor.delete(editor)
}
