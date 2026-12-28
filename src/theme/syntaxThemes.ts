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

export interface SyntaxTheme {
  id: string
  name: string
  // The background the palette was designed for, used behind its preview card
  background: string
  colors: SyntaxColors
}

export const PUFFIN_SYNTAX_ID = "puffin"
export const CUSTOM_SYNTAX_ID = "custom"

export const SYNTAX_THEMES: SyntaxTheme[] = [
  {
    id: PUFFIN_SYNTAX_ID,
    name: "Puffin",
    background: "#050914",
    colors: {
      keyword: "#93c5fd",
      function: "#c4b5fd",
      string: "#fdba74",
      number: "#f9a8d4",
      comment: "#8590a0",
      type: "#c084fc",
      punct: "#9ca3af",
      ident: "#d1d5db",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    background: "#282a36",
    colors: {
      keyword: "#ff79c6",
      function: "#50fa7b",
      string: "#f1fa8c",
      number: "#bd93f9",
      comment: "#6272a4",
      type: "#8be9fd",
      punct: "#f8f8f2",
      ident: "#f8f8f2",
    },
  },
  {
    id: "nord",
    name: "Nord",
    background: "#2e3440",
    colors: {
      keyword: "#81a1c1",
      function: "#88c0d0",
      string: "#a3be8c",
      number: "#b48ead",
      comment: "#616e88",
      type: "#8fbcbb",
      punct: "#eceff4",
      ident: "#d8dee9",
    },
  },
  {
    id: "one-dark",
    name: "One Dark",
    background: "#282c34",
    colors: {
      keyword: "#c678dd",
      function: "#61afef",
      string: "#98c379",
      number: "#d19a66",
      comment: "#5c6370",
      type: "#e5c07b",
      punct: "#828997",
      ident: "#abb2bf",
    },
  },
  {
    id: "monokai",
    name: "Monokai",
    background: "#272822",
    colors: {
      keyword: "#f92672",
      function: "#a6e22e",
      string: "#e6db74",
      number: "#ae81ff",
      comment: "#75715e",
      type: "#66d9ef",
      punct: "#f8f8f2",
      ident: "#f8f8f2",
    },
  },
  {
    id: "gruvbox",
    name: "Gruvbox",
    background: "#282828",
    colors: {
      keyword: "#fb4934",
      function: "#fabd2f",
      string: "#b8bb26",
      number: "#d3869b",
      comment: "#928374",
      type: "#8ec07c",
      punct: "#a89984",
      ident: "#ebdbb2",
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    background: "#1a1b26",
    colors: {
      keyword: "#bb9af7",
      function: "#7aa2f7",
      string: "#9ece6a",
      number: "#ff9e64",
      comment: "#565f89",
      type: "#2ac3de",
      punct: "#89ddff",
      ident: "#c0caf5",
    },
  },
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    background: "#1e1e2e",
    colors: {
      keyword: "#cba6f7",
      function: "#89b4fa",
      string: "#a6e3a1",
      number: "#fab387",
      comment: "#7f849c",
      type: "#f9e2af",
      punct: "#9399b2",
      ident: "#cdd6f4",
    },
  },
  {
    id: "solarized",
    name: "Solarized",
    background: "#fdf6e3",
    colors: {
      keyword: "#859900",
      function: "#268bd2",
      string: "#2aa198",
      number: "#d33682",
      comment: "#93a1a1",
      type: "#b58900",
      punct: "#839496",
      ident: "#657b83",
    },
  },
]

export function findSyntaxTheme(id: string): SyntaxTheme | undefined {
  return SYNTAX_THEMES.find((theme) => theme.id === id)
}

export function syntaxThemeColors(id: string, custom: SyntaxColors | null): SyntaxColors {
  if (id === CUSTOM_SYNTAX_ID && custom) return custom
  return (findSyntaxTheme(id) ?? SYNTAX_THEMES[0]).colors
}
