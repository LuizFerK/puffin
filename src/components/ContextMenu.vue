<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, nextTick } from "vue"

export interface ContextMenuItem {
  label: string
  // Needed when labels can repeat
  key?: string | number
  // Not shown on toggles, which show whether they are on instead
  icon?: string
  action: () => void
  disabled?: boolean
  // Makes the item a toggle: it shows a check box and leaves the menu open, so several can be flipped
  checked?: boolean
  // Dim text after the label, e.g. what the item does
  hint?: string
  // Draws a line above the item, setting it apart from the ones before
  separated?: boolean
}

const props = defineProps<{
  x: number
  y: number
  items: ContextMenuItem[]
}>()

const emit = defineEmits<{
  close: []
}>()

const menuRef = ref<HTMLElement | null>(null)
const position = ref({ left: props.x, top: props.y })

const VIEWPORT_MARGIN = 8

// Flip the menu back inside the window when it would overflow an edge
async function clampToViewport() {
  await nextTick()
  const el = menuRef.value
  if (!el) return
  const { width, height } = el.getBoundingClientRect()
  position.value = {
    left: Math.min(props.x, window.innerWidth - width - VIEWPORT_MARGIN),
    top: Math.min(props.y, window.innerHeight - height - VIEWPORT_MARGIN),
  }
}

function select(item: ContextMenuItem) {
  if (item.disabled) return
  item.action()
  if (item.checked === undefined) emit("close")
}

function onPointerDown(e: MouseEvent) {
  if (!menuRef.value?.contains(e.target as Node)) emit("close")
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") emit("close")
}

const close = () => emit("close")

onMounted(() => {
  clampToViewport()
  document.addEventListener("mousedown", onPointerDown, true)
  document.addEventListener("keydown", onKeydown)
  document.addEventListener("scroll", close, true)
  window.addEventListener("blur", close)
  window.addEventListener("resize", close)
})

onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onPointerDown, true)
  document.removeEventListener("keydown", onKeydown)
  document.removeEventListener("scroll", close, true)
  window.removeEventListener("blur", close)
  window.removeEventListener("resize", close)
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="menuRef"
      class="context-menu"
      :style="{ left: position.left + 'px', top: position.top + 'px' }"
      @contextmenu.prevent
    >
      <template v-for="item in items" :key="item.key ?? item.label">
        <div v-if="item.separated" class="context-menu-separator"></div>
        <button
          class="context-menu-item"
          :role="item.checked === undefined ? undefined : 'menuitemcheckbox'"
          :aria-checked="item.checked"
          :disabled="item.disabled"
          @click="select(item)"
        >
          <div
            class="text-[14px]"
            shrink-0
            text-pf-muted
            :class="
              item.checked === undefined
                ? item.icon
                : item.checked
                  ? 'i-lucide-square-check !text-emerald-400'
                  : 'i-lucide-square'
            "
          ></div>
          <!-- With a hint the label stays by its icon and the hint takes the right edge -->
          <span :class="item.hint ? 'flex-1 text-left' : ''">{{ item.label }}</span>
          <span v-if="item.hint" class="context-menu-hint">{{ item.hint }}</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.context-menu {
  position: fixed;
  z-index: 50;
  min-width: 140px;
  background: rgb(var(--pf-raised));
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 8px;
  padding: 4px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
}

.context-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  padding: 6px 9px;
  background: transparent;
  border: none;
  border-radius: 5px;
  color: rgb(var(--pf-text));
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  white-space: nowrap;
  outline: none;
  transition:
    background-color 0.1s ease,
    color 0.1s ease;
}

.context-menu-item:hover:not(:disabled) {
  background: rgb(var(--pf-hover));
  color: rgb(var(--pf-title));
}

.context-menu-separator {
  height: 1px;
  margin: 4px 6px;
  background: rgb(var(--pf-divider));
}

.context-menu-hint {
  color: rgb(var(--pf-faint));
  font-size: 11.5px;
}

.context-menu-item:disabled {
  color: rgb(var(--pf-dim));
  cursor: default;
}
</style>
