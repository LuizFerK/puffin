<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from "vue"
import { useRouter } from "vue-router"
import { getCurrentWindow } from "@tauri-apps/api/window"
import type { UnlistenFn } from "@tauri-apps/api/event"
import Navbar from "./components/Navbar.vue"
import { NAV_ITEMS, SETTINGS_ITEM } from "./navigation"
import { useSettingsStore } from "./stores/settingsStore"
import { useConsoleStore } from "./stores/consoleStore"
import Button from "./components/Button.vue"
import { zoomIn, zoomOut, resetZoom, toggleFullscreen } from "./helpers/windowHelpers"

const router = useRouter()
const navbarVisible = ref(true)
const { loadSettings } = useSettingsStore()
const { flushWorkspace, saveError, hasUnsavedDrafts } = useConsoleStore()
const closeError = ref(false)
let closeListener: Promise<UnlistenFn> | undefined
let checkingClose = false

watch(saveError, (error) => {
  if (!error) closeError.value = false
})

onMounted(() => {
  void loadSettings()
  closeListener = getCurrentWindow().onCloseRequested(async (event) => {
    if (checkingClose) {
      event.preventDefault()
      return
    }
    // Closing again after a failed save means quitting anyway; otherwise a persistent failure traps the window
    if (closeError.value) return
    checkingClose = true
    try {
      if (hasUnsavedDrafts() && !await flushWorkspace()) {
        closeError.value = true
        event.preventDefault()
      }
    } finally {
      checkingClose = false
    }
  })
})

function handleWindowShortcuts(e: KeyboardEvent) {
  if (e.key === "F11") {
    e.preventDefault()
    toggleFullscreen()
    return
  }

  if (!(e.ctrlKey || e.metaKey) || e.altKey) return

  const action = { "=": zoomIn, "+": zoomIn, "-": zoomOut, "0": resetZoom }[e.key]
  if (!action) return
  e.preventDefault()
  e.stopPropagation()
  action()
}

function handleShortcuts(e: KeyboardEvent) {
  // Ctrl+B -> toggle navbar
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === "b") {
    e.preventDefault()
    navbarVisible.value = !navbarVisible.value
    return
  }

  if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return

  // Also keeps Ctrl+Shift+R from hard-reloading the webview
  const key = e.key.toLowerCase()
  const item = [...NAV_ITEMS, SETTINGS_ITEM].find((i) => i.shortcut.toLowerCase() === key)
  if (!item) return
  e.preventDefault()
  router.push(item.path)
}

// Capture phase so Monaco can't swallow these before they reach us
onMounted(() => {
  document.addEventListener("keydown", handleWindowShortcuts, true)
  document.addEventListener("keydown", handleShortcuts)
})
onUnmounted(() => {
  void closeListener?.then((unlisten) => unlisten())
  document.removeEventListener("keydown", handleWindowShortcuts, true)
  document.removeEventListener("keydown", handleShortcuts)
})
</script>

<template>
  <div flex h-screen bg-gray-950 overflow-hidden>
    <aside
      :style="{ marginLeft: navbarVisible ? '0' : '-16rem' }"
      transition-all
      duration-200
      ease-in-out
      shrink-0
      flex
    >
      <Navbar />
    </aside>
    <div w-full min-w-0 flex flex-col overflow-hidden bg-gray="900/20">
      <div v-if="saveError" role="alert" flex items-center justify-between gap-2 px-4 py-2 bg-red-950 text-sm text-red-300>
        <span>
          Could not save console drafts. {{ closeError ? "Puffin stayed open so you can keep your drafts. Close it again to quit without saving them." : "Your edits are still in memory." }}
          {{ saveError }}
        </span>
        <Button variant="danger" @click="flushWorkspace">Retry</Button>
      </div>
      <div flex-1 min-h-0 overflow-hidden>
        <RouterView />
      </div>
    </div>
  </div>
</template>

<style>
body {
  margin: 0;
  font-family: 'JetBrainsMono Nerd Font', 'JetBrains Mono', monospace;
}
button {
  border: none;
  background: none;
}
</style>
