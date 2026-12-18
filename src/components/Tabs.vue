<script setup lang="ts" generic="T extends TabItem">
import { computed, ref } from "vue"

export interface TabItem {
  id: string | number
  // Tooltip of the tab
  title?: string
  // Shows a close button and closes on middle click or Delete
  closable?: boolean
  // Keeps a closable tab open for now, e.g. while it is busy
  closeDisabled?: boolean
  // Accessible name of the close button
  closeLabel?: string
}

const props = withDefaults(
  defineProps<{
    items: T[]
    active: T["id"] | null
    // Accessible name of the tab list
    label: string
    // md: a top-level bar of tabs with their own height and a background on the active one;
    // sm: tabs inside a header, filling its height
    size?: "md" | "sm"
  }>(),
  { size: "md" },
)

const emit = defineEmits<{
  select: [id: T["id"]]
  close: [id: T["id"]]
}>()

defineSlots<{
  // The tab's label
  tab(props: { item: T; active: boolean }): unknown
  // Rendered after the tabs, inside the scrolling area, e.g. a "new tab" button
  end?(): unknown
}>()

const list = ref<HTMLElement | null>(null)

const md = computed(() => props.size === "md")
// Only one tab is in the page's Tab order; arrow keys move between them
const focusableId = computed(() =>
  props.items.some((item) => item.id === props.active) ? props.active : props.items[0]?.id,
)

function itemClass(active: boolean) {
  if (md.value) {
    return active
      ? "h-9 pl-3 pr-1.5 border-emerald-500 bg-gray-950 text-gray-200"
      : "h-9 pl-3 pr-1.5 border-transparent text-gray-500 hover:text-gray-300 hover:bg-white/5"
  }
  return active ? "px-2 font-medium border-emerald-500 text-gray-200" : "px-2 font-medium border-transparent text-gray-500 hover:text-gray-300"
}

function close(item: T) {
  if (item.closable && !item.closeDisabled) emit("close", item.id)
}

// A middle click closes the tab it started and ended on, like in a browser
let middlePressed: T["id"] | null = null

function onMiddleDown(item: T) {
  middlePressed = item.id
}

function onMiddleUp(item: T) {
  if (middlePressed === item.id) close(item)
  middlePressed = null
}

function onKeydown(e: KeyboardEvent, index: number) {
  const tabs = [...(list.value?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
  const last = tabs.length - 1
  const target = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[e.key]
  if (target !== undefined) {
    e.preventDefault()
    tabs[target]?.focus()
  } else if (e.key === "Delete") {
    e.preventDefault()
    close(props.items[index])
  }
}
</script>

<template>
  <div flex min-w-0 overflow-x-auto :class="md ? 'items-center' : 'self-stretch'">
    <div ref="list" flex :class="md ? 'items-center' : 'self-stretch'" role="tablist" :aria-label="label">
      <div
        v-for="(item, index) in items"
        :key="item.id"
        class="group flex shrink-0 items-center gap-1 border-b-2 text-xs transition-colors"
        :class="itemClass(item.id === active)"
        @mousedown.middle.prevent="onMiddleDown(item)"
        @mouseup.middle="onMiddleUp(item)"
      >
        <button
          type="button" role="tab" flex items-center h-full cursor-pointer
          :class="md ? 'gap-2' : 'gap-1.5'"
          :aria-selected="item.id === active"
          :tabindex="item.id === focusableId ? 0 : -1"
          :title="item.title"
          @click="emit('select', item.id)"
          @keydown="onKeydown($event, index)"
        >
          <slot name="tab" :item="item" :active="item.id === active" />
        </button>
        <!-- Out of the Tab order: Delete closes the focused tab -->
        <button
          v-if="item.closable"
          type="button" tabindex="-1"
          class="p-0.5 rounded text-gray-500 hover:text-gray-200 hover:bg-white/10 cursor-pointer disabled:opacity-0!"
          :class="item.id === active ? '' : 'opacity-0 group-hover:opacity-100'"
          :aria-label="item.closeLabel ?? 'Close tab'"
          :title="item.closeLabel"
          :disabled="item.closeDisabled"
          @click="close(item)"
        >
          <span i-lucide-x block :class="md ? 'text-xs' : 'text-[10px]'" />
        </button>
      </div>
    </div>
    <slot name="end" />
  </div>
</template>
