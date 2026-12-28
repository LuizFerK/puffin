<script setup lang="ts">
import { computed } from "vue"

const props = withDefaults(
  defineProps<{
    icon?: string
    variant?: "primary" | "secondary" | "danger" | "ghost-danger"
    size?: "md" | "sm"
  }>(),
  {
    variant: "secondary",
    size: "md",
  },
)

const buttonClass = computed(() => {
  if (props.variant === "primary") {
    return "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
  }
  if (props.variant === "danger") {
    return "bg-red-500/10 text-red-400 hover:bg-red-500/20"
  }
  if (props.variant === "ghost-danger") {
    return "bg-transparent text-gray-400 hover:text-red-400 hover:bg-red-500/10"
  }
  return "bg-transparent text-gray-400 hover:text-gray-200 hover:bg-pf-overlay/5"
})

const sizeClass = computed(() => (props.size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-2 text-sm"))
</script>

<template>
  <button
    flex
    items-center
    gap-2
    h-fit
    rounded-lg
    transition-colors
    duration-200
    cursor-pointer
    font-medium
    outline-none
    disabled:opacity-40
    disabled:pointer-events-none
    :class="[buttonClass, sizeClass]"
  >
    <div v-if="icon" :class="icon"></div>
    <slot />
  </button>
</template>
