<script setup lang="ts">
import SettingsSection from "./SettingsSection.vue"
import SettingsRow from "./SettingsRow.vue"
import Switch from "../Switch.vue"
import { useSettingsStore } from "../../stores/settingsStore"
import type { ExplainSettings } from "../../stores/settingsStore"

const { explain, updateExplain } = useSettingsStore()

const ROWS: { key: keyof ExplainSettings; label: string; hint: string }[] = [
  {
    key: "asPlan",
    label: "Show EXPLAIN as a plan",
    hint: "A typed EXPLAIN gets FORMAT JSON, so it opens in the plan view instead of as text.",
  },
  { key: "buffers", label: "BUFFERS", hint: "Shared and local buffer usage. Only with Analyze." },
  { key: "verbose", label: "VERBOSE", hint: "Output columns and schema-qualified names for each node." },
  {
    key: "settings",
    label: "SETTINGS",
    hint: "Planner settings that differ from the defaults. PostgreSQL 12 and later.",
  },
]
</script>

<template>
  <SettingsSection
    id="explain"
    title="Explain"
    description="Options added to every EXPLAIN that does not set them itself."
  >
    <SettingsRow v-for="row in ROWS" :key="row.key" as="label" :label="row.label" :hint="row.hint">
      <Switch
        :model-value="explain[row.key]"
        :aria-label="row.label"
        @update:model-value="(on) => updateExplain({ [row.key]: on })"
      />
    </SettingsRow>
  </SettingsSection>
</template>
