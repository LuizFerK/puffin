<script setup lang="ts">
import Switch from "../Switch.vue"
import { useSettingsStore } from "../../stores/settingsStore"

const { explain, updateExplain } = useSettingsStore()
</script>

<template>
  <section>
    <div flex items-center gap-2 py-2 mb-4>
      <div i-lucide-list-tree text-emerald-500 text-lg></div>
      <h2 text-base font-semibold text-gray-200>Explain</h2>
    </div>

    <div rounded-xl border border-gray-800 bg="gray-900/30">
      <label flex items-center justify-between gap-4 px-5 py-4 cursor-pointer select-none>
        <div>
          <div text-sm font-medium text-gray-200 mb-1>Show EXPLAIN as a plan</div>
          <div text-xs text-gray-500>
            Add FORMAT JSON to an EXPLAIN that doesn't pick a format, and show the result as a plan tree.
            BUFFERS, VERBOSE and SETTINGS are set from the Explain button's menu in the console.
          </div>
        </div>
        <Switch :model-value="explain.asPlan" @update:model-value="(asPlan) => updateExplain({ asPlan })" />
      </label>
    </div>
  </section>
</template>
