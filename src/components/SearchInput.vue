<script setup lang="ts">
withDefaults(defineProps<{ placeholder?: string; label: string; tone?: "surface" | "base" }>(), { tone: "surface" })
const model = defineModel<string>({ required: true })
</script>

<!-- Width comes from the caller -->
<template>
  <label relative block>
    <span
      i-lucide-search
      absolute
      left="[10px]"
      top="[10px]"
      w="[14px]"
      h="[14px]"
      text-pf-faint
      pointer-events-none
    ></span>
    <input
      v-model="model"
      type="search"
      :aria-label="label"
      :placeholder="placeholder"
      block
      w-full
      h="[34px]"
      pl="[32px]"
      pr="[10px]"
      rounded="[7px]"
      border
      border-solid
      border-pf-edge
      :class="tone === 'surface' ? 'bg-pf-surface' : 'bg-pf-bg'"
      appearance-none
      text="[12.5px]"
      text-pf-strong
      placeholder:text-pf-faint
      outline-none
      transition-colors
      focus:border-emerald-500
    />
  </label>
</template>
