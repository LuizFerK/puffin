import { watchEffect } from "vue"
import { useSettingsStore } from "../stores/settingsStore"
import { isLightTheme, themeCssVars } from "./appThemes"

// Mirrors the active theme onto the root element; runs once right away so the first paint is themed
export function useThemeVariables() {
  const { themeColors } = useSettingsStore()
  watchEffect(() => {
    const root = document.documentElement.style
    for (const [name, value] of Object.entries(themeCssVars(themeColors.value))) root.setProperty(name, value)
    root.colorScheme = isLightTheme(themeColors.value) ? "light" : "dark"
  })
}
