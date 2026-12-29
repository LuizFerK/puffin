<script setup lang="ts">
import { nextTick, onDeactivated, ref, watch } from "vue"
import { useDismiss } from "../composables/useDismiss"

export type PopoverPlacement = "bottom-start" | "bottom-end"

export interface PopoverPoint {
  x: number
  y: number
}

const props = withDefaults(
  defineProps<{
    open: boolean
    // Either an element to sit under, or a point such as the cursor of a right click
    anchor?: HTMLElement | null
    point?: PopoverPoint | null
    placement?: PopoverPlacement
    // Gap between the anchor and the popover, in pixels
    offset?: number
    // At least as wide as the anchor
    matchWidth?: boolean
    // Roomier box for content that isn't a list of items
    panel?: boolean
    // Elements besides the popover where a press doesn't close it, e.g. the trigger that toggles it
    inside?: (HTMLElement | null | undefined)[]
    dismissOnBlur?: boolean
  }>(),
  { anchor: null, point: null, placement: "bottom-start", offset: 4, inside: () => [], dismissOnBlur: true },
)

const emit = defineEmits<{
  close: []
}>()

defineOptions({ inheritAttrs: false })

const VIEWPORT_MARGIN = 8

const popoverRef = ref<HTMLElement | null>(null)
const position = ref({ left: 0, top: 0, minWidth: 0 })

function anchorBox() {
  if (props.point) return { left: props.point.x, right: props.point.x, bottom: props.point.y, width: 0 }
  return props.anchor?.getBoundingClientRect() ?? { left: 0, right: 0, bottom: 0, width: 0 }
}

// Runs once the popover is in the DOM, so it can be measured, and before the browser paints it
async function place() {
  await nextTick()
  const el = popoverRef.value
  if (!el) return
  const box = anchorBox()
  const minWidth = props.matchWidth ? box.width : 0
  // Fractional sizes, so an end-aligned popover lines up with the anchor's edge exactly
  const size = el.getBoundingClientRect()
  const width = Math.max(size.width, minWidth)
  const left = props.placement === "bottom-end" ? box.right - width : box.left
  const top = box.bottom + (props.point ? 0 : props.offset)
  // Pushed back inside the window when it would overflow an edge
  position.value = {
    left: Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - width - VIEWPORT_MARGIN)),
    top: Math.min(top, window.innerHeight - size.height - VIEWPORT_MARGIN),
    minWidth,
  }
}

watch(
  () => [props.open, props.anchor, props.point],
  () => props.open && place(),
  { immediate: true },
)

// A page kept alive in the background must not leave its popovers open or listening
onDeactivated(() => props.open && emit("close"))

useDismiss(
  () => props.open,
  () => [popoverRef.value, ...props.inside],
  () => emit("close"),
  { onBlur: props.dismissOnBlur, anchor: () => props.anchor },
)
</script>

<template>
  <Teleport to="body">
    <Transition name="popover">
      <div
        v-if="open"
        ref="popoverRef"
        v-bind="$attrs"
        class="popover"
        :class="{ 'popover--panel': panel }"
        :style="{
          left: position.left + 'px',
          top: position.top + 'px',
          minWidth: position.minWidth ? position.minWidth + 'px' : undefined,
        }"
      >
        <slot />
      </div>
    </Transition>
  </Teleport>
</template>

<!-- Not scoped: menus fill the popover with these shared items -->
<style>
.popover {
  position: fixed;
  z-index: 50;
  background: rgb(var(--pf-raised));
  border: 1px solid rgb(var(--pf-edge));
  border-radius: 8px;
  padding: 4px;
  box-shadow: var(--pf-shadow);
}

.popover--panel {
  border-radius: 10px;
  padding: 12px;
  box-shadow:
    var(--pf-shadow),
    0 0 0 1px rgb(var(--pf-overlay) / 0.03);
}

.popover-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  padding: 6px 9px;
  background: transparent;
  border-radius: 5px;
  color: rgb(var(--pf-text));
  font: inherit;
  font-size: theme("fontSize.body");
  cursor: pointer;
  white-space: nowrap;
  outline: none;
  transition:
    background-color 0.1s ease,
    color 0.1s ease;
}

.popover-item:hover:not(:disabled) {
  background: rgb(var(--pf-hover));
  color: rgb(var(--pf-title));
}

.popover-item:disabled {
  color: rgb(var(--pf-dim));
  cursor: default;
}

.popover-enter-active,
.popover-leave-active {
  transition:
    opacity 0.12s ease,
    transform 0.12s ease;
}

.popover-enter-from,
.popover-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
