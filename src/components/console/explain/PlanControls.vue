<script setup lang="ts">
export type PlanView = "tree" | "json"

defineProps<{ view: PlanView; showDetails: boolean }>()

const emit = defineEmits<{
  "update:view": [view: PlanView]
  "update:showDetails": [show: boolean]
  copy: [e: MouseEvent]
}>()

const VIEWS: { id: PlanView; label: string }[] = [
  { id: "tree", label: "Tree" },
  { id: "json", label: "JSON" },
]
</script>

<template>
  <button
    v-if="view === 'tree'"
    type="button"
    :aria-pressed="showDetails"
    class="h-[26px] text-[11.5px]"
    flex
    items-center
    gap-1.5
    px-2
    rounded-md
    border
    border-solid
    border-pf-edge
    cursor-pointer
    shrink-0
    :class="showDetails ? 'text-pf-strong bg-pf-line' : 'bg-transparent text-pf-soft hover:text-pf-strong'"
    title="Every condition, key and counter under each node"
    @click="emit('update:showDetails', !showDetails)"
  >
    <span :class="showDetails ? 'i-lucide-list-collapse' : 'i-lucide-list-tree'" class="text-[13px]" />Details
  </button>
  <div
    class="h-[26px] text-[11.5px]"
    flex
    p-0.5
    border
    border-solid
    border-pf-edge
    rounded-md
    shrink-0
    role="tablist"
    aria-label="Plan views"
  >
    <button
      v-for="item in VIEWS"
      :key="item.id"
      type="button"
      role="tab"
      :aria-selected="view === item.id"
      px-2.5
      rounded
      border-none
      cursor-pointer
      :class="view === item.id ? 'bg-pf-line text-pf-strong' : 'bg-transparent text-pf-muted hover:text-pf-strong'"
      @click="emit('update:view', item.id)"
    >
      {{ item.label }}
    </button>
  </div>
  <button
    type="button"
    class="h-[26px] text-[11.5px]"
    flex
    items-center
    gap-1.5
    px-2
    rounded-md
    border
    border-solid
    border-pf-edge
    bg-transparent
    cursor-pointer
    shrink-0
    text-pf-soft
    hover:text-pf-strong
    title="Copy the plan as JSON"
    @click="(e: MouseEvent) => emit('copy', e)"
  >
    <span i-lucide-copy class="text-[13px]" />Copy plan
  </button>
</template>
