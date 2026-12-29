import { defineConfig, presetUno, presetAttributify, presetIcons } from "unocss"

const themed = (token: string) => `rgb(var(--pf-${token}) / %alpha)`

const PF_TOKENS = [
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

export default defineConfig({
  theme: {
    // Every color the theme owns reads a CSS variable set by the active theme (src/theme/appThemes.ts)
    colors: {
      pf: Object.fromEntries(PF_TOKENS.map((token) => [token, themed(token)])),
      gray: {
        50: themed("lightest"),
        100: themed("title"),
        200: themed("strong"),
        300: themed("text"),
        400: themed("muted"),
        500: themed("faint"),
        600: themed("dim"),
        700: themed("edge-strong"),
        800: themed("line"),
        900: themed("raised"),
        950: themed("chrome"),
      },
      emerald: {
        300: themed("accent-soft"),
        400: themed("accent-bright"),
        500: themed("accent"),
        600: themed("accent-deep"),
      },
    },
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
})
