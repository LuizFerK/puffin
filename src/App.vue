<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from "vue"
import { useRouter } from "vue-router"
import { getCurrentWindow } from "@tauri-apps/api/window"
import type { UnlistenFn } from "@tauri-apps/api/event"
import Navbar from "./components/Navbar.vue"
import { NAV_ITEMS, SETTINGS_ITEM } from "./navigation"
import { useThemeVariables } from "./theme/useThemeVariables"
import { useSettingsStore } from "./stores/settingsStore"
import { useConsoleStore } from "./stores/consoleStore"
import Button from "./components/Button.vue"
import Modal from "./components/Modal.vue"
import { zoomIn, zoomOut, resetZoom, toggleFullscreen } from "./helpers/windowHelpers"

const router = useRouter()
const navbarVisible = ref(true)
const { loadSettings } = useSettingsStore()
useThemeVariables()
const { flushWorkspace, saveError, hasUnsavedDrafts, hasOpenTransactions } = useConsoleStore()
const closeError = ref(false)
const confirmRollback = ref(false)
let closeListener: Promise<UnlistenFn> | undefined
let checkingClose = false

watch(saveError, (error) => {
  if (!error) closeError.value = false
})

// Saves the console drafts first; false keeps the window open
async function saveBeforeClose() {
  // Closing again after a failed save means quitting anyway; otherwise a persistent failure traps the window
  if (closeError.value) return true
  checkingClose = true
  try {
    if (hasUnsavedDrafts() && !(await flushWorkspace())) {
      closeError.value = true
      return false
    }
    return true
  } finally {
    checkingClose = false
  }
}

onMounted(() => {
  void loadSettings()
  closeListener = getCurrentWindow().onCloseRequested(async (event) => {
    if (checkingClose || confirmRollback.value) {
      event.preventDefault()
      return
    }
    // Console sessions end with the app, so the server rolls back their open transactions
    if (hasOpenTransactions()) {
      event.preventDefault()
      confirmRollback.value = true
      return
    }
    if (!(await saveBeforeClose())) event.preventDefault()
  })
})

async function rollBackAndQuit() {
  confirmRollback.value = false
  if (await saveBeforeClose()) await getCurrentWindow().destroy()
}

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
  <div flex h-screen bg-pf-chrome overflow-hidden>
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
      <div
        v-if="saveError"
        role="alert"
        flex
        items-center
        justify-between
        gap-2
        px-4
        py-2
        bg-danger-950
        text-sm
        text-danger-300
      >
        <span>
          Could not save console drafts.
          {{
            closeError
              ? "Puffin stayed open so you can keep your drafts. Close it again to quit without saving them."
              : "Your edits are still in memory."
          }}
          {{ saveError }}
        </span>
        <Button variant="solid" danger @click="flushWorkspace">Retry</Button>
      </div>
      <div flex-1 min-h-0 overflow-hidden>
        <!-- The console stays alive across pages so its editors, undo history and results survive -->
        <RouterView v-slot="{ Component }">
          <KeepAlive include="QueryConsole">
            <component :is="Component" />
          </KeepAlive>
        </RouterView>
      </div>
    </div>

    <Modal :open="confirmRollback" title="Quit with open transactions?" @close="confirmRollback = false">
      <p text-sm text-pf-muted>
        Some console tabs have an open transaction. Quitting Puffin rolls back their uncommitted changes.
      </p>
      <template #footer>
        <Button variant="ghost" @click="confirmRollback = false">Cancel</Button>
        <Button variant="solid" danger @click="rollBackAndQuit">Roll Back and Quit</Button>
      </template>
    </Modal>
  </div>
</template>

<style>
/* Fixed status colors (Tailwind's amber, red and blue), as RGB channels for uno.config.ts and scoped CSS */
:root {
  --pf-warn-200: 253 230 138;
  --pf-warn-300: 252 211 77;
  --pf-warn-400: 251 191 36;
  --pf-warn-500: 245 158 11;
  --pf-danger-300: 252 165 165;
  --pf-danger-400: 248 113 113;
  --pf-danger-500: 239 68 68;
  --pf-danger-950: 69 10 10;
  --pf-info-300: 147 197 253;
  --pf-info-400: 96 165 250;
}

body {
  margin: 0;
  font-family: theme("fontFamily.sans");
  font-size: theme("fontSize.body");
}

/* Scrollbars match the editor's: a thin thumb on no track and no arrows */
::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}
::-webkit-scrollbar-track,
::-webkit-scrollbar-corner {
  background: transparent;
}
::-webkit-scrollbar-button {
  display: none;
}
::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 999px;
  background: rgb(var(--pf-edge)) padding-box;
}
::-webkit-scrollbar-thumb:hover {
  background: rgb(var(--pf-edge-strong)) padding-box;
}
::-webkit-scrollbar-thumb:active {
  background: rgb(var(--pf-dim)) padding-box;
}
</style>
