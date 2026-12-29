// The colors a theme is made of; every other shade the app uses is derived from these
export interface ThemeColors {
  chrome: string
  bg: string
  surface: string
  raised: string
  line: string
  edge: string
  title: string
  text: string
  muted: string
  faint: string
  accent: string
}

export interface ThemeTokens extends ThemeColors {
  alt: string
  well: string
  hover: string
  divider: string
  edgeStrong: string
  strong: string
  soft: string
  label: string
  dim: string
  lightest: string
  ink: string
  accentSoft: string
  accentBright: string
  accentDeep: string
  // Tints hovers and pressed states: white on dark themes, black on light ones
  overlay: string
}

export type TokenName = keyof ThemeTokens

export interface AppTheme {
  id: string
  name: string
  colors: ThemeColors
  // Exact values for derived shades, so a preset can keep colors it was tuned with
  overrides?: Partial<ThemeTokens>
}

export const THEME_COLOR_FIELDS: { key: keyof ThemeColors; label: string; hint: string }[] = [
  { key: "chrome", label: "Chrome", hint: "Sidebar, tab strip and status bars" },
  { key: "bg", label: "Background", hint: "Pages, editor and tables" },
  { key: "surface", label: "Surface", hint: "Panels and cards" },
  { key: "raised", label: "Raised", hint: "Menus, popovers and inputs" },
  { key: "line", label: "Lines", hint: "Dividers and table rules" },
  { key: "edge", label: "Borders", hint: "Buttons and fields" },
  { key: "title", label: "Headings", hint: "Titles and emphasized text" },
  { key: "text", label: "Text", hint: "Body text and values" },
  { key: "muted", label: "Secondary text", hint: "Descriptions and metadata" },
  { key: "faint", label: "Hints", hint: "Placeholders and quiet labels" },
  { key: "accent", label: "Accent", hint: "Primary actions and selection" },
]

function channels(hex: string): [number, number, number] {
  const value = hex.replace("#", "")
  const full = value.length === 3 ? [...value].map((c) => c + c).join("") : value
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number]
}

function toHex(rgb: number[]): string {
  return (
    "#" +
    rgb
      .map((c) =>
        Math.round(Math.min(255, Math.max(0, c)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  )
}

// Blends `from` toward `to`; amount 0 keeps `from`, 1 gives `to`
export function mix(from: string, to: string, amount: number): string {
  const a = channels(from)
  const b = channels(to)
  return toHex(a.map((c, i) => c + (b[i] - c) * amount))
}

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function isLightTheme(colors: Pick<ThemeColors, "bg">): boolean {
  return luminance(colors.bg) > 0.4
}

// Popovers float on a softer shadow on light themes, where the dark one reads as a smudge
export function popoverShadow(colors: Pick<ThemeColors, "bg">): string {
  return `0 12px 32px rgba(0, 0, 0, ${isLightTheme(colors) ? 0.14 : 0.5})`
}

export function deriveTokens(colors: ThemeColors, overrides: Partial<ThemeTokens> = {}): ThemeTokens {
  const light = isLightTheme(colors)
  // Lighter accents read on dark backgrounds, darker ones on light backgrounds
  const lift = light ? "#000000" : "#ffffff"
  const sink = light ? "#ffffff" : "#000000"
  return {
    ...colors,
    alt: mix(colors.surface, colors.raised, 0.25),
    well: mix(colors.surface, colors.raised, 0.7),
    hover: mix(colors.raised, colors.line, 0.45),
    divider: mix(colors.line, colors.edge, 0.5),
    edgeStrong: mix(colors.edge, colors.muted, 0.25),
    strong: mix(colors.title, colors.text, 0.5),
    soft: mix(colors.text, colors.muted, 0.5),
    label: mix(colors.muted, colors.faint, 0.5),
    dim: mix(colors.faint, colors.bg, 0.35),
    lightest: mix(colors.title, lift, 0.4),
    ink: mix(colors.accent, light ? "#ffffff" : "#000000", 0.88),
    accentSoft: mix(colors.accent, lift, 0.45),
    accentBright: mix(colors.accent, lift, 0.2),
    accentDeep: mix(colors.accent, sink, 0.2),
    overlay: light ? "#000000" : "#ffffff",
    ...overrides,
  }
}

export const PUFFIN_THEME_ID = "puffin-dark"
export const CUSTOM_THEME_ID = "custom"

export const APP_THEMES: AppTheme[] = [
  {
    id: PUFFIN_THEME_ID,
    name: "Puffin (dark)",
    colors: {
      chrome: "#030712",
      bg: "#050914",
      surface: "#0a0f1c",
      raised: "#111827",
      line: "#1f2937",
      edge: "#2b3646",
      title: "#f3f4f6",
      text: "#d1d5db",
      muted: "#9ca3af",
      faint: "#6b7280",
      accent: "#10b981",
    },
    overrides: {
      alt: "#0c111e",
      well: "#0f1522",
      hover: "#151c2b",
      divider: "#253041",
      edgeStrong: "#374151",
      strong: "#e5e7eb",
      soft: "#b0b7c3",
      label: "#8590a0",
      dim: "#4b5563",
      // The sidebar wordmark was plain white before themes
      lightest: "#ffffff",
      ink: "#03140d",
      accentSoft: "#6ee7b7",
      accentBright: "#34d399",
      accentDeep: "#059669",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    colors: {
      chrome: "#191a21",
      bg: "#21222c",
      surface: "#282a36",
      raised: "#303241",
      line: "#3a3c4e",
      edge: "#44475a",
      title: "#f8f8f2",
      text: "#e2e2dc",
      muted: "#a4a8c4",
      faint: "#6272a4",
      accent: "#bd93f9",
    },
  },
  {
    id: "nord",
    name: "Nord",
    colors: {
      chrome: "#242933",
      bg: "#2b303b",
      surface: "#2e3440",
      raised: "#3b4252",
      line: "#3b4252",
      edge: "#4c566a",
      title: "#eceff4",
      text: "#d8dee9",
      muted: "#a3abba",
      faint: "#7b88a1",
      accent: "#88c0d0",
    },
  },
  {
    id: "one-dark",
    name: "One Dark",
    colors: {
      chrome: "#1e2127",
      bg: "#21252b",
      surface: "#282c34",
      raised: "#2c313a",
      line: "#333842",
      edge: "#3e4451",
      title: "#e6e9ef",
      text: "#c3c9d4",
      muted: "#9199a6",
      faint: "#5c6370",
      accent: "#61afef",
    },
  },
  {
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    colors: {
      chrome: "#171a1b",
      bg: "#1d2021",
      surface: "#282828",
      raised: "#32302f",
      line: "#3c3836",
      edge: "#504945",
      title: "#fbf1c7",
      text: "#ebdbb2",
      muted: "#bdae93",
      faint: "#928374",
      accent: "#b8bb26",
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    colors: {
      chrome: "#16161e",
      bg: "#1a1b26",
      surface: "#1f2335",
      raised: "#24283b",
      line: "#292e42",
      edge: "#3b4261",
      title: "#e1e6ff",
      text: "#c0caf5",
      muted: "#9aa5ce",
      faint: "#565f89",
      accent: "#7aa2f7",
    },
  },
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    colors: {
      chrome: "#11111b",
      bg: "#181825",
      surface: "#1e1e2e",
      raised: "#262637",
      line: "#313244",
      edge: "#45475a",
      title: "#eef1fd",
      text: "#cdd6f4",
      muted: "#a6adc8",
      faint: "#7f849c",
      accent: "#cba6f7",
    },
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    colors: {
      chrome: "#00212b",
      bg: "#002b36",
      surface: "#04313d",
      raised: "#073642",
      line: "#0d3f4c",
      edge: "#1c4e5a",
      title: "#fdf6e3",
      text: "#c5ccc4",
      muted: "#93a1a1",
      faint: "#657b83",
      accent: "#2aa198",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    colors: {
      chrome: "#eee8d5",
      bg: "#fdf6e3",
      surface: "#f6efdb",
      raised: "#fffbef",
      line: "#e6dfc9",
      edge: "#d3cbb4",
      title: "#002b36",
      text: "#2f4a53",
      muted: "#586e75",
      faint: "#839496",
      accent: "#268bd2",
    },
  },
]

export function baseColors(tokens: ThemeTokens): ThemeColors {
  const { chrome, bg, surface, raised, line, edge, title, text, muted, faint, accent } = tokens
  return { chrome, bg, surface, raised, line, edge, title, text, muted, faint, accent }
}

export function findAppTheme(id: string): AppTheme | undefined {
  return APP_THEMES.find((theme) => theme.id === id)
}

export function themeTokens(id: string, custom: ThemeColors | null): ThemeTokens {
  if (id === CUSTOM_THEME_ID && custom) return deriveTokens(custom)
  const theme = findAppTheme(id) ?? APP_THEMES[0]
  return deriveTokens(theme.colors, theme.overrides)
}

export function cssVarName(token: TokenName): string {
  return "--pf-" + token.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())
}

// Space separated channels, so utilities can add opacity: rgb(var(--pf-bg) / 0.4)
export function themeCssVars(tokens: ThemeTokens): Record<string, string> {
  return Object.fromEntries(
    (Object.keys(tokens) as TokenName[]).map((token) => [cssVarName(token), channels(tokens[token]).join(" ")]),
  )
}
