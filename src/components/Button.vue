<script setup lang="ts">
import { computed } from "vue"

type Variant = "solid" | "outline" | "secondary" | "ghost"
type Size = "24" | "26" | "28" | "32" | "34" | "36"

const props = withDefaults(
  defineProps<{
    // solid: tinted fill for the primary action. outline: bordered, body text. secondary: bordered, softer text,
    // for compact toolbars. ghost: no border or fill until hovered.
    variant?: Variant
    danger?: boolean
    // The height in pixels; padding, gap, radius and icon size follow it
    size?: Size
    // Without a label the button is a square around this icon
    icon?: string
  }>(),
  { variant: "outline", size: "36" },
)

// Heights include the 1px border every variant draws, transparent or not, so all variants line up
const SIZES: Record<Size, { box: string; pad: string; square: string; icon: string }> = {
  "24": { box: "h-6 gap-[5px] rounded-[5px]", pad: "px-[9px]", square: "w-6", icon: "text-ui" },
  "26": { box: "h-[26px] gap-1.5 rounded-md", pad: "px-2", square: "w-[26px]", icon: "text-medium" },
  "28": { box: "h-7 gap-1.5 rounded-md", pad: "px-[7px]", square: "w-7", icon: "text-subtitle" },
  "32": { box: "h-8 gap-[7px] rounded-[7px]", pad: "px-[11px]", square: "w-8", icon: "text-subtitle" },
  "34": { box: "h-[34px] gap-[7px] rounded-[7px]", pad: "px-3", square: "w-[34px]", icon: "text-subtitle" },
  "36": { box: "h-9 gap-[7px] rounded-[7px]", pad: "px-[11px]", square: "w-9", icon: "text-lead" },
}

const OUTLINE_HOVER = "enabled:hover:bg-pf-hover enabled:hover:border-pf-edge-strong enabled:hover:text-pf-strong"

const VARIANTS: Record<Variant, { base: string; danger: string }> = {
  solid: {
    base: "border-transparent bg-pf-accent/10 text-pf-accent-bright font-medium enabled:hover:bg-pf-accent/20",
    danger: "border-transparent bg-danger-400/10 text-danger-400 font-medium enabled:hover:bg-danger-400/20",
  },
  outline: {
    base: `border-pf-edge text-pf-text ${OUTLINE_HOVER}`,
    danger: "border-[#3B2326] text-danger-300 enabled:hover:bg-danger-400/8",
  },
  secondary: {
    base: `border-pf-edge text-pf-soft ${OUTLINE_HOVER}`,
    danger: "border-pf-edge text-danger-400 enabled:hover:bg-danger-400/8",
  },
  ghost: {
    base: "border-transparent text-pf-muted enabled:hover:bg-pf-hover enabled:hover:text-pf-strong",
    danger: "border-transparent text-pf-muted enabled:hover:bg-pf-hover enabled:hover:text-danger-300",
  },
}

const size = computed(() => SIZES[props.size])
const colors = computed(() => VARIANTS[props.variant][props.danger ? "danger" : "base"])
</script>

<template>
  <button
    type="button"
    class="flex items-center shrink-0 border cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-1 focus-visible:outline-solid focus-visible:outline-pf-accent-bright/60"
    :class="[size.box, $slots.default ? size.pad : `justify-center ${size.square}`, colors]"
  >
    <span v-if="icon" class="shrink-0" :class="[icon, size.icon]" />
    <slot />
  </button>
</template>
