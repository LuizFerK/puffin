<script setup lang="ts">
import SettingsSection from "./SettingsSection.vue"
import SettingsRow from "./SettingsRow.vue"
import Switch from "../Switch.vue"
import { useSettingsStore } from "../../stores/settingsStore"

const { vimMode, updateVimMode, confirmDestructive, updateConfirmDestructive } = useSettingsStore()
</script>

<template>
  <SettingsSection id="editor" title="Editor" description="How the SQL editor behaves while you type and run.">
    <SettingsRow
      as="label"
      label="Vim mode"
      hint="Modal editing with :connect, :begin, :commit and :rollback commands."
    >
      <Switch :model-value="vimMode" aria-label="Vim mode" @update:model-value="updateVimMode" />
    </SettingsRow>
    <SettingsRow
      as="label"
      label="Confirm destructive queries"
      hint="Ask before an UPDATE or DELETE without WHERE, or a TRUNCATE, runs. Analyze asks too, since it runs the statement."
    >
      <Switch
        :model-value="confirmDestructive"
        aria-label="Confirm destructive queries"
        @update:model-value="updateConfirmDestructive"
      />
    </SettingsRow>
  </SettingsSection>
</template>
