<script setup lang="ts">
defineProps<{
  title: string
  subtitle?: string
}>()
</script>

<template>
  <header flex flex-wrap items-end gap-4>
    <div class="flex-[1_1_300px]" min-w-0>
      <h1 m-0 text-pf-title text="[22px]" font-semibold tracking="[-0.01em]" leading-tight>{{ title }}</h1>
      <p v-if="subtitle || $slots.subtitle" m-0 mt="[6px]" text-pf-muted text="[12.5px]">
        <slot name="subtitle">{{ subtitle }}</slot>
      </p>
    </div>
    <slot />
  </header>
</template>
