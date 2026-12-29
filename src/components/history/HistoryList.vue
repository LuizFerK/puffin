<script setup lang="ts">
import GroupHeader from "../GroupHeader.vue"
import HistoryListItem from "./HistoryListItem.vue"
import { plural } from "../../helpers/stringHelpers"
import type { HistoryQuery } from "../../types"

defineProps<{
  groups: { label: string; queries: HistoryQuery[] }[]
  expandedId: number | null
}>()

defineEmits<{
  toggle: [id: number]
  open: [query: HistoryQuery]
  delete: [query: HistoryQuery]
}>()
</script>

<template>
  <div>
    <section v-for="group in groups" :key="group.label" mt="[26px]">
      <GroupHeader
        :name="group.label"
        :count="plural(group.queries.length, 'query', 'queries')"
        count-style="text"
        mb="[8px]"
      />
      <div border border-pf-line rounded="[10px]" overflow-hidden bg-pf-surface>
        <HistoryListItem
          v-for="query in group.queries"
          :key="query.id"
          :query="query"
          :expanded="expandedId === query.id"
          @toggle="$emit('toggle', query.id)"
          @open="$emit('open', query)"
          @delete="$emit('delete', query)"
        />
      </div>
    </section>
  </div>
</template>
