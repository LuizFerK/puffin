<script setup lang="ts">
import { computed } from "vue"
import SettingsSection from "./SettingsSection.vue"
import Button from "../Button.vue"
import ThemeCard from "./ThemeCard.vue"
import ThemePreview from "./ThemePreview.vue"
import ColorField from "./ColorField.vue"
import { useSettingsStore } from "../../stores/settingsStore"
import { APP_THEMES, CUSTOM_THEME_ID, PUFFIN_THEME_ID, THEME_COLOR_FIELDS, deriveTokens } from "../../theme/appThemes"

const { appTheme, customThemeColors, isAppearanceDefault, selectAppTheme, updateCustomThemeColor } = useSettingsStore()

const presets = APP_THEMES.map((theme) => ({ ...theme, tokens: deriveTokens(theme.colors, theme.overrides) }))
const customTokens = computed(() => (customThemeColors.value ? deriveTokens(customThemeColors.value) : null))
const isCustom = computed(() => appTheme.value === CUSTOM_THEME_ID)
</script>

<template>
  <SettingsSection
    id="appearance"
    title="Theme"
    description="Colors for the whole app. Pick one to apply it right away, or build your own with Custom."
  >
    <template #actions>
      <Button
        v-if="!isAppearanceDefault"
        class="text-compact"
        variant="secondary"
        size="26"
        icon="i-lucide-rotate-ccw"
        @click="selectAppTheme(PUFFIN_THEME_ID)"
        >Reset</Button
      >
    </template>

    <div
      role="radiogroup"
      aria-label="Theme"
      grid
      gap-2.5
      p-3
      style="grid-template-columns: repeat(auto-fill, minmax(150px, 1fr))"
    >
      <ThemeCard
        v-for="theme in presets"
        :key="theme.id"
        :name="theme.name"
        :selected="appTheme === theme.id"
        @select="selectAppTheme(theme.id)"
      >
        <ThemePreview :tokens="theme.tokens" />
      </ThemeCard>
      <ThemeCard name="Custom" :selected="isCustom" @select="selectAppTheme(CUSTOM_THEME_ID)">
        <ThemePreview v-if="customTokens" :tokens="customTokens" />
        <div v-else h-full flex flex-col items-center justify-center gap-1 text-pf-faint bg-pf-bg class="text-small">
          <span i-lucide-palette text-base></span>
          Starts from the current theme
        </div>
      </ThemeCard>
    </div>

    <div
      v-if="isCustom && customThemeColors"
      border-t
      border-pf-line
      py-2
      grid
      style="grid-template-columns: repeat(auto-fill, minmax(300px, 1fr))"
    >
      <ColorField
        v-for="field in THEME_COLOR_FIELDS"
        :key="field.key"
        :label="field.label"
        :hint="field.hint"
        :color="customThemeColors[field.key]"
        @change="updateCustomThemeColor(field.key, $event)"
      />
    </div>
  </SettingsSection>
</template>
