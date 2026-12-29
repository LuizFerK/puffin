<script setup lang="ts">
import QueryListItem from "./QueryListItem.vue"
import type { SavedQuery } from "../../types"

defineProps<{
  queries: SavedQuery[]
  activeQueryId: number | null
  filtered: boolean
  colorOf: (query: SavedQuery) => string
}>()

defineEmits<{
  select: [id: number]
  open: [query: SavedQuery]
}>()
</script>

<template>
  <div flex-1 min-h-0 overflow-y-auto px="[12px]" pb="[16px]">
    <div v-if="queries.length === 0" flex flex-col items-center gap="[6px]" mt="[48px]" text-center>
      <span
        :class="filtered ? 'i-lucide-search-x' : 'i-lucide-bookmark'"
        w="[22px]"
        h="[22px]"
        text-pf-dim
        mb="[6px]"
      ></span>
      <span text-pf-soft>{{ filtered ? "No saved query matches" : "No saved queries yet" }}</span>
      <span text-pf-faint text="[11.5px]">{{
        filtered ? "Try another name, SQL fragment or connection." : "Save queries from a console tab."
      }}</span>
    </div>

    <QueryListItem
      v-for="query in queries"
      :key="query.id"
      :query="query"
      :is-active="activeQueryId === query.id"
      :color="colorOf(query)"
      @select="$emit('select', query.id)"
      @open="$emit('open', query)"
    />
  </div>
</template>
