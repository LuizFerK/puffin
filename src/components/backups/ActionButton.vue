<script setup lang="ts">
withDefaults(
  defineProps<{
    icon?: string
    variant?: "solid" | "outline" | "danger"
  }>(),
  { variant: "outline" },
)

const VARIANTS = {
  solid: "px-3.5 border-transparent bg-emerald-500/10 text-emerald-400 font-medium hover:bg-emerald-500/20",
  outline: "px-3 border-pf-edge bg-transparent text-pf-text hover:bg-pf-hover hover:text-pf-title",
  danger: "w-8.5 justify-center border-pf-edge bg-transparent text-red-400 hover:bg-[rgba(248,113,113,0.08)]",
}
</script>

<template>
  <button
    type="button"
    h-8.5
    shrink-0
    flex
    items-center
    gap-1.75
    rounded-7px
    border
    border-solid
    cursor-pointer
    transition-colors
    disabled:opacity-40
    disabled:pointer-events-none
    :class="VARIANTS[variant]"
  >
    <span v-if="icon" :class="icon" class="text-[15px]"></span>
    <slot />
  </button>
</template>
