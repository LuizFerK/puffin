import { defineConfig, presetUno, presetAttributify, presetIcons, transformerDirectives } from "unocss"

const themed = (token: string) => `rgb(var(--pf-${token}) / %alpha)`

const PF_TOKENS = [
  "lightest",
  "chrome",
  "bg",
  "surface",
  "alt",
  "well",
  "raised",
  "hover",
  "line",
  "divider",
  "edge",
  "edge-strong",
  "title",
  "strong",
  "text",
  "soft",
  "muted",
  "label",
  "faint",
  "dim",
  "ink",
  "accent",
  "accent-soft",
  "accent-bright",
  "accent-deep",
  "overlay",
] as const

// Status colors stay the same in every theme; their channels live in App.vue so scoped CSS can read them too
const STATUS_SHADES = {
  warn: [200, 300, 400, 500],
  danger: [300, 400, 500, 950],
  info: [300, 400],
} as const

const status = Object.fromEntries(
  Object.entries(STATUS_SHADES).map(([name, shades]) => [
    name,
    Object.fromEntries(shades.map((shade) => [shade, `rgb(var(--pf-${name}-${shade}) / %alpha)`])),
  ]),
)

// The UI's type scale. text-<name> sets only the size, so line height keeps coming from the element; the preset's own
// rule would also set line-height: 1
const FONT_SIZES = {
  micro: "9.5px",
  tiny: "10px",
  caption: "10.5px",
  small: "11px",
  compact: "11.5px",
  ui: "12px",
  body: "12.5px",
  medium: "13px",
  lead: "14px",
  subtitle: "15px",
  heading: "18px",
  title: "22px",
}

export default defineConfig({
  rules: [
    [
      new RegExp(`^text-(${Object.keys(FONT_SIZES).join("|")})$`),
      ([, name]) => ({ "font-size": FONT_SIZES[name as keyof typeof FONT_SIZES] }),
      { autocomplete: `text-(${Object.keys(FONT_SIZES).join("|")})` },
    ],
  ],
  theme: {
    // Every color the theme owns reads a CSS variable set by the active theme (src/theme/appThemes.ts)
    colors: {
      pf: Object.fromEntries(PF_TOKENS.map((token) => [token, themed(token)])),
      ...status,
    },
    fontSize: FONT_SIZES,
    fontFamily: {
      sans: "'JetBrainsMono Nerd Font', 'JetBrains Mono', monospace",
      mono: "'JetBrainsMono Nerd Font', 'JetBrains Mono', monospace",
    },
  },
  presets: [
    presetUno(),
    presetAttributify(),
    presetIcons({
      collections: {
        lucide: () => import("@iconify-json/lucide/icons.json").then((i) => i.default),
      },
    }),
  ],
  // Lets CSS read the theme, e.g. theme("fontFamily.sans"), so values are defined once
  transformers: [transformerDirectives()],
})
