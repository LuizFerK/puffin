import { describe, expect, it } from "vitest"
import {
  APP_THEMES,
  CUSTOM_THEME_ID,
  PUFFIN_THEME_ID,
  baseColors,
  cssVarName,
  deriveTokens,
  isLightTheme,
  mix,
  popoverShadow,
  themeCssVars,
  themeTokens,
} from "../../src/theme/appThemes"
import { CUSTOM_SYNTAX_ID, SYNTAX_THEMES, syntaxThemeColors } from "../../src/theme/syntaxThemes"
import { monacoTheme } from "../../src/theme/monacoTheme"

const puffin = themeTokens(PUFFIN_THEME_ID, null)

describe("mix", () => {
  it("keeps the first color at 0 and reaches the second at 1", () => {
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000")
    expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff")
  })

  it("blends each channel", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080")
    expect(mix("#ff0000", "#0000ff", 0.25)).toBe("#bf0040")
  })
})

describe("themeTokens", () => {
  it("keeps Puffin's colors from before themes existed", () => {
    expect(puffin).toMatchObject({
      chrome: "#030712",
      bg: "#050914",
      raised: "#111827",
      line: "#1f2937",
      edgeStrong: "#374151",
      text: "#d1d5db",
      accent: "#10b981",
      accentBright: "#34d399",
      lightest: "#ffffff",
      overlay: "#ffffff",
    })
  })

  it("falls back to Puffin for an unknown theme", () => {
    expect(themeTokens("gone", null)).toEqual(puffin)
  })

  it("derives every shade of a custom theme from its base colors", () => {
    const custom = { ...baseColors(puffin), accent: "#ff0000" }
    const tokens = themeTokens(CUSTOM_THEME_ID, custom)
    expect(tokens.accent).toBe("#ff0000")
    expect(tokens.accentBright).toBe(mix("#ff0000", "#ffffff", 0.2))
  })

  it("uses Puffin while the custom colors were never created", () => {
    expect(themeTokens(CUSTOM_THEME_ID, null)).toEqual(puffin)
  })

  it("gives every preset all the tokens", () => {
    for (const theme of APP_THEMES) {
      const tokens = deriveTokens(theme.colors, theme.overrides)
      expect(Object.values(tokens).every((value) => /^#[0-9a-f]{6}$/.test(value))).toBe(true)
    }
  })
})

describe("light themes", () => {
  const light = themeTokens("solarized-light", null)

  it("is detected from the background", () => {
    expect(isLightTheme(light)).toBe(true)
    expect(isLightTheme(puffin)).toBe(false)
  })

  it("darkens accents and tints hovers with black", () => {
    expect(light.overlay).toBe("#000000")
    expect(light.accentBright).toBe(mix(light.accent, "#000000", 0.2))
  })
})

describe("themeCssVars", () => {
  it("names variables in kebab case", () => {
    expect(cssVarName("edgeStrong")).toBe("--pf-edge-strong")
  })

  it("writes space separated channels so utilities can add opacity", () => {
    expect(themeCssVars(puffin)["--pf-bg"]).toBe("5 9 20")
  })
})

describe("popoverShadow", () => {
  it("keeps the dark shadow on dark themes and softens it on light ones", () => {
    expect(popoverShadow(puffin)).toBe("0 12px 32px rgba(0, 0, 0, 0.5)")
    expect(popoverShadow(themeTokens("solarized-light", null))).toBe("0 12px 32px rgba(0, 0, 0, 0.14)")
  })
})

describe("syntaxThemeColors", () => {
  it("uses the custom colors only when custom is selected", () => {
    const custom = { ...SYNTAX_THEMES[0].colors, keyword: "#ff0000" }
    expect(syntaxThemeColors(CUSTOM_SYNTAX_ID, custom).keyword).toBe("#ff0000")
    expect(syntaxThemeColors("dracula", custom)).toEqual(SYNTAX_THEMES.find((t) => t.id === "dracula")!.colors)
  })
})

describe("monacoTheme", () => {
  it("follows the app theme's lightness and colors", () => {
    const syntax = SYNTAX_THEMES[0].colors
    expect(monacoTheme(puffin, syntax).base).toBe("vs-dark")
    expect(monacoTheme(puffin, syntax).colors["editor.background"]).toBe("#050914")
    expect(monacoTheme(themeTokens("solarized-light", null), syntax).base).toBe("vs")
  })
})
