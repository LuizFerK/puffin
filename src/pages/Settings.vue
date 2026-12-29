<script setup lang="ts">
import { onMounted, computed, ref } from "vue"
import Button from "../components/Button.vue"
import AppearanceSettings from "../components/settings/AppearanceSettings.vue"
import SyntaxHighlighting from "../components/settings/SyntaxHighlighting.vue"
import HistorySettings from "../components/settings/HistorySettings.vue"
import EditorSettings from "../components/settings/EditorSettings.vue"
import ExplainSettings from "../components/settings/ExplainSettings.vue"
import { useSettingsStore } from "../stores/settingsStore"

const {
  loadSettings,
  isAppearanceDefault,
  isSyntaxDefault,
  isHistoryDefault,
  isEditorDefault,
  isExplainDefault,
  resetAllSettings,
} = useSettingsStore()

onMounted(() => loadSettings())

const SECTIONS = [
  { id: "appearance", label: "Theme" },
  { id: "syntax", label: "Syntax highlighting" },
  { id: "editor", label: "Editor" },
  { id: "explain", label: "Explain" },
  { id: "history", label: "Query history" },
]

const content = ref<HTMLElement | null>(null)
const current = ref(SECTIONS[0].id)

function jumpTo(id: string) {
  current.value = id
  content.value?.querySelector(`#${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
}

// The last section whose top has scrolled past the top of the page is the one being read
function onScroll() {
  const root = content.value
  if (!root) return
  const top = root.getBoundingClientRect().top + 48
  const passed = SECTIONS.filter(
    ({ id }) => (root.querySelector(`#${id}`)?.getBoundingClientRect().top ?? Infinity) <= top,
  )
  current.value = passed[passed.length - 1]?.id ?? SECTIONS[0].id
}

const isAllDefault = computed(
  () =>
    isAppearanceDefault.value &&
    isSyntaxDefault.value &&
    isHistoryDefault.value &&
    isEditorDefault.value &&
    isExplainDefault.value,
)
</script>

<template>
  <div ref="content" h-full overflow-y-auto bg-pf-bg text-pf-text @scroll.passive="onScroll">
    <div flex gap-8 px-8 pt-7 pb-10>
      <nav aria-label="Settings sections" w-45 shrink-0 sticky top-7 self-start flex flex-col gap-0.5>
        <h1 m-0 mb-4.5 text-pf-title font-semibold class="text-title tracking-[-0.01em]">Settings</h1>
        <a
          v-for="section in SECTIONS"
          :key="section.id"
          :href="`#${section.id}`"
          h-8.5
          px-2.5
          rounded-7px
          flex
          items-center
          whitespace-nowrap
          no-underline
          transition-colors
          :class="
            current === section.id
              ? 'bg-pf-hover text-pf-title'
              : 'text-pf-soft hover:text-pf-title hover:bg-pf-hover/60'
          "
          :aria-current="current === section.id ? 'true' : undefined"
          @click.prevent="jumpTo(section.id)"
        >
          {{ section.label }}
        </a>
      </nav>

      <div flex-1 min-w-0 max-w-190 flex flex-col gap-7>
        <p m-0 mt-1.5 text-pf-muted>Customize how Puffin looks and behaves. Changes apply right away.</p>

        <!-- TODO: Shortcuts config -->
        <!-- TODO: Format query config (on save, on favorite) -->
        <!-- TODO: Formatter config (indentation, upper or lower cases) -->
        <AppearanceSettings />
        <SyntaxHighlighting />
        <EditorSettings />
        <ExplainSettings />
        <HistorySettings />

        <div v-if="!isAllDefault" flex justify-end>
          <Button
            class="text-compact"
            variant="secondary"
            size="26"
            icon="i-lucide-rotate-ccw"
            @click="resetAllSettings"
            >Reset all to defaults</Button
          >
        </div>
      </div>
    </div>
  </div>
</template>
