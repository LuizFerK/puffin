<script setup lang="ts">
import { useRoute, useRouter } from "vue-router"
import { version } from "../../package.json"
import { NAV_ITEMS, SETTINGS_ITEM } from "../navigation"

const route = useRoute()
const router = useRouter()

function itemClass(path: string) {
  return route.path === path
    ? "bg-pf-accent/10 text-pf-accent hover:bg-pf-accent/20"
    : "text-pf-muted hover:text-pf-strong hover:bg-pf-overlay/5"
}

function navigate(path: string) {
  router.push(path)
}
</script>

<template>
  <aside w-64 bg-pf-chrome border-r border-pf-line flex flex-col flex-shrink-0>
    <!-- Logo area -->
    <div px-6 py-5 flex items-center justify-between mb-6 border-b border-pf-line>
      <div flex items-center gap-2>
        <img src="/logo.png" w-8 shadow-lg shadow-green="500/20" />
        <span text-pf-lightest font-semibold italic text-xl>Puffin</span>
      </div>
      <span px-1 pt-0.5 rounded bg-pf-line text="tiny" text-pf-muted border border-pf-edge-strong>v{{ version }}</span>
    </div>

    <!-- Navigation Middle -->
    <nav px-4 flex-1 flex flex-col gap-1>
      <button
        v-for="item in NAV_ITEMS"
        :key="item.path"
        type="button"
        flex
        items-center
        gap-2
        px-3
        py-3
        rounded-lg
        text-sm
        font-medium
        cursor-pointer
        outline-none
        transition-colors
        duration-200
        :class="itemClass(item.path)"
        @click="navigate(item.path)"
      >
        <div :class="item.icon" text-lg></div>
        {{ item.label }}
        <div flex-1></div>
        <span text-xs text-pf-dim w-9>⌘ + {{ item.shortcut }}</span>
      </button>
    </nav>

    <div flex p-7>
      <span text-xs text-pf-dim>Toggle sidebar</span>
      <div flex-1></div>
      <span text-xs text-pf-dim>Ctrl + B</span>
    </div>

    <!-- Bottom Actions -->
    <div mt-auto p-4 border-t border-gray="800/50">
      <button
        type="button"
        w-full
        flex
        items-center
        gap-2
        px-3
        py-2
        rounded-lg
        text-sm
        font-medium
        cursor-pointer
        outline-none
        transition-colors
        duration-200
        :class="itemClass(SETTINGS_ITEM.path)"
        @click="navigate(SETTINGS_ITEM.path)"
      >
        <div :class="SETTINGS_ITEM.icon" text-lg></div>
        {{ SETTINGS_ITEM.label }}
        <div flex-1></div>
        <span text-xs text-pf-dim w-9>⌘ + {{ SETTINGS_ITEM.shortcut }}</span>
      </button>
    </div>
  </aside>
</template>
