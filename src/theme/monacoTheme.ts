import type { editor } from "monaco-editor"
import { isLightTheme, type ThemeTokens } from "./appThemes"
import type { SyntaxColors } from "./syntaxThemes"

const bare = (hex: string) => hex.replace("#", "")

// Monaco takes hex colors with an optional alpha byte appended
const alpha = (hex: string, opacity: number) =>
  hex +
  Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0")

export function monacoTheme(tokens: ThemeTokens, syntax: SyntaxColors): editor.IStandaloneThemeData {
  return {
    base: isLightTheme(tokens) ? "vs" : "vs-dark",
    inherit: true,
    rules: [
      { token: "", foreground: bare(syntax.ident) },
      { token: "keyword.sql", foreground: bare(syntax.keyword) },
      { token: "operator.sql", foreground: bare(syntax.keyword) },
      { token: "predefined.sql", foreground: bare(syntax.function) },
      { token: "string.sql", foreground: bare(syntax.string) },
      { token: "number.sql", foreground: bare(syntax.number) },
      { token: "comment.sql", foreground: bare(syntax.comment), fontStyle: "italic" },
      { token: "type.sql", foreground: bare(syntax.type) },
      { token: "delimiter.sql", foreground: bare(syntax.punct) },
      { token: "identifier.sql", foreground: bare(syntax.ident) },
    ],
    colors: {
      "editor.background": tokens.bg,
      "editor.foreground": syntax.ident,
      "editorGutter.background": tokens.bg,
      "editor.lineHighlightBackground": alpha(tokens.overlay, 0.02),
      "editor.lineHighlightBorder": "#00000000",
      "editorLineNumber.foreground": tokens.dim,
      "editorLineNumber.activeForeground": tokens.muted,
      "editorCursor.foreground": tokens.accentBright,
      "editor.selectionBackground": alpha(tokens.accentBright, 0.2),
      "editor.inactiveSelectionBackground": alpha(tokens.accentBright, 0.12),
      "editorIndentGuide.background1": tokens.hover,
      "editorIndentGuide.activeBackground1": tokens.edge,
      "editorWidget.background": tokens.raised,
      "editorWidget.border": tokens.edge,
      "editorSuggestWidget.background": tokens.raised,
      "editorSuggestWidget.border": tokens.edge,
      "editorSuggestWidget.foreground": tokens.text,
      "editorSuggestWidget.selectedBackground": tokens.hover,
      "editorHoverWidget.background": tokens.raised,
      "editorHoverWidget.border": tokens.edge,
      "scrollbarSlider.background": alpha(tokens.edge, 0.5),
      "scrollbarSlider.hoverBackground": alpha(tokens.edgeStrong, 0.63),
      "scrollbarSlider.activeBackground": alpha(tokens.dim, 0.75),
      "editorOverviewRuler.border": "#00000000",
    },
  }
}
