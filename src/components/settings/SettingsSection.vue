<script setup lang="ts">
defineProps<{
  id: string
  title: string
  description: string
  bodyClass?: string
}>()
</script>

<template>
  <section :id="id" scroll-mt-7>
    <div flex items-start justify-between gap-4 mb-3>
      <div min-w-0>
        <h2 m-0 mb-1 text-sm font-semibold text-pf-title>{{ title }}</h2>
        <p m-0 text-pf-muted class="text-[11.5px]">{{ description }}</p>
      </div>
      <slot name="actions" />
    </div>
    <div rounded-10px border border-pf-line bg-pf-surface :class="bodyClass">
      <slot />
    </div>
  </section>
</template>
