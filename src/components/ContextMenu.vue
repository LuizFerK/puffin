<script setup lang="ts">
import { computed } from "vue"
import Popover, { type PopoverPlacement } from "./Popover.vue"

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

// Opens at a point (right clicks) or under an anchor element (menu buttons)
const props = withDefaults(
  defineProps<{
    items: ContextMenuItem[]
    x?: number
    y?: number
    anchor?: HTMLElement | null
    placement?: PopoverPlacement
    offset?: number
  }>(),
  { x: 0, y: 0, anchor: null, placement: "bottom-start", offset: 4 },
)

const emit = defineEmits<{
  close: []
}>()

const point = computed(() => (props.anchor ? null : { x: props.x, y: props.y }))

function select(item: ContextMenuItem) {
  if (item.disabled) return
  item.action()
  if (item.checked === undefined) emit("close")
}
</script>

<template>
  <Popover
    :open="true"
    :anchor="anchor"
    :point="point"
    :placement="placement"
    :offset="offset"
    class="min-w-[140px]"
    @close="emit('close')"
    @contextmenu.prevent
  >
    <template v-for="item in items" :key="item.key ?? item.label">
      <div v-if="item.separated" class="context-menu-separator"></div>
      <button
        class="popover-item"
        :role="item.checked === undefined ? undefined : 'menuitemcheckbox'"
        :aria-checked="item.checked"
        :disabled="item.disabled"
        @click="select(item)"
      >
        <div
          class="text-lead"
          shrink-0
          text-pf-muted
          :class="
            item.checked === undefined
              ? item.icon
              : item.checked
                ? 'i-lucide-square-check !text-pf-accent-bright'
                : 'i-lucide-square'
          "
        ></div>
        <!-- With a hint the label stays by its icon and the hint takes the right edge -->
        <span :class="item.hint ? 'flex-1 text-left' : ''">{{ item.label }}</span>
        <span v-if="item.hint" class="context-menu-hint">{{ item.hint }}</span>
      </button>
    </template>
  </Popover>
</template>

<style scoped>
.context-menu-separator {
  height: 1px;
  margin: 4px 6px;
  background: rgb(var(--pf-divider));
}

.context-menu-hint {
  color: rgb(var(--pf-faint));
  font-size: theme("fontSize.compact");
}
</style>
