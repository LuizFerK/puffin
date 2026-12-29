/// <reference types="vite/client" />

declare module "*.vue" {
  import type { DefineComponent } from "vue"
  const component: DefineComponent<{}, {}, any>
  export default component
}

declare module "monaco-editor/esm/vs/basic-languages/sql/sql.js" {
  import type { languages } from "monaco-editor"
  export const conf: languages.LanguageConfiguration
  export const language: languages.IMonarchLanguage
}

declare module "monaco-editor/esm/vs/editor/edcore.main.js" {
  export * from "monaco-editor"
}

declare module "monaco-editor/esm/vs/language/json/monaco.contribution.js"
