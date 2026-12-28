<script setup lang="ts">
import { computed } from "vue"
import { useConnectionStore } from "../stores/connectionStore"
import { connectionByLabel, shortName } from "../helpers/historyHelpers"

const props = withDefaults(
  defineProps<{
    connectionName: string
    database?: string
    dot?: boolean
  }>(),
  { dot: true },
)

const { connections, colorOf } = useConnectionStore()

// Entries keep the label they were saved with, so a renamed or deleted connection shows as saved, without a color
const conn = computed(() => connectionByLabel(connections.value, props.connectionName))
const color = computed(() => (conn.value ? colorOf(conn.value) : "rgb(var(--pf-dim))"))
const name = computed(() => (conn.value ? shortName(connections.value, conn.value) : props.connectionName))
const label = computed(() => (props.database ? `${name.value} / ${props.database}` : name.value))
</script>

<template>
  <span flex items-center gap="[6px]" min-w-0 :title="database ? `${connectionName} / ${database}` : connectionName">
    <span v-if="dot" w="[6px]" h="[6px]" rounded-full shrink-0 :style="{ background: color }"></span>
    <span truncate>{{ label }}</span>
  </span>
</template>
