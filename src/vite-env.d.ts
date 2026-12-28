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
