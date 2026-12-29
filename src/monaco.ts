// What "monaco-editor" resolves to (see vite.config.ts): the editor core plus the only languages Puffin shows.
// The package's own entry also bundles the TypeScript, CSS and HTML services, about 9 MB the app never runs
import "monaco-editor/esm/vs/language/json/monaco.contribution.js"
import { languages } from "monaco-editor/esm/vs/editor/edcore.main.js"

// Only the id: QueryEditor registers the SQL tokenizer itself, up front
languages.register({ id: "sql", extensions: [".sql"], aliases: ["SQL"] })

export * from "monaco-editor/esm/vs/editor/edcore.main.js"
