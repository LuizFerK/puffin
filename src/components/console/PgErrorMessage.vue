<script setup lang="ts">
import type { PgError } from "../../types"
import { capitalize } from "../../helpers/stringHelpers"

defineProps<{
  error: PgError
}>()
</script>

<template>
  <span class="text-[12.5px]" text-red-400 whitespace-pre-wrap>{{ capitalize(error.detail) }}</span>
  <span class="text-[11.5px]" v-if="error.hint" text-pf-muted mt-1 whitespace-pre-wrap>Hint: {{ error.hint }}</span>
</template>
