<script setup lang="ts">
import SettingsSection from "./SettingsSection.vue"
import SettingsRow from "./SettingsRow.vue"
import SettingsSelect from "./SettingsSelect.vue"
import ResetButton from "./ResetButton.vue"
import { useSettingsStore, HISTORY_RETENTION_OPTIONS } from "../../stores/settingsStore"
import type { HistoryRetention } from "../../stores/settingsStore"

const {
  historyMaxCount,
  historyRetention,
  isHistoryDefault,
  updateHistoryMaxCount,
  updateHistoryRetention,
  resetHistorySettings,
} = useSettingsStore()

const countOptions = [10, 25, 50, 100, 200, 500].map((n) => ({ value: n, label: String(n) }))

const retentionOptions = HISTORY_RETENTION_OPTIONS.map((o) => ({ value: o.value as string | number, label: o.label }))
</script>

<template>
  <SettingsSection
    id="history"
    title="Query history"
    description="Older queries are removed when either limit is reached."
  >
    <template #actions>
      <ResetButton v-if="!isHistoryDefault" @click="resetHistorySettings" />
    </template>

    <SettingsRow label="Maximum queries" hint="The oldest queries go first once the list is full.">
      <SettingsSelect
        :model-value="historyMaxCount"
        :options="countOptions"
        label="Maximum queries"
        unit="queries"
        @update:model-value="updateHistoryMaxCount(Number($event))"
      />
    </SettingsRow>
    <SettingsRow label="Keep history for" hint="Queries older than this are removed automatically.">
      <SettingsSelect
        :model-value="historyRetention"
        :options="retentionOptions"
        label="Keep history for"
        @update:model-value="updateHistoryRetention($event as HistoryRetention)"
      />
    </SettingsRow>
  </SettingsSection>
</template>
