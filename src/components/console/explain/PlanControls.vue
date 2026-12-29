<script setup lang="ts">
import Button from "../../Button.vue"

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
    class="h-[26px] text-compact"
    flex
    items-center
    gap-1.5
    px-2
    rounded-md
    border
    border-pf-edge
    cursor-pointer
    shrink-0
    :class="showDetails ? 'text-pf-strong bg-pf-line' : 'bg-transparent text-pf-soft hover:text-pf-strong'"
    title="Every condition, key and counter under each node"
    @click="emit('update:showDetails', !showDetails)"
  >
    <span :class="showDetails ? 'i-lucide-list-collapse' : 'i-lucide-list-tree'" class="text-medium" />Details
  </button>
  <div
    class="h-[26px] text-compact"
    flex
    p-0.5
    border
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
      cursor-pointer
      :class="view === item.id ? 'bg-pf-line text-pf-strong' : 'bg-transparent text-pf-muted hover:text-pf-strong'"
      @click="emit('update:view', item.id)"
    >
      {{ item.label }}
    </button>
  </div>
  <Button
    class="text-compact"
    variant="secondary"
    size="26"
    icon="i-lucide-copy"
    title="Copy the plan as JSON"
    @click="(e: MouseEvent) => emit('copy', e)"
  >
    Copy plan
  </Button>
</template>
