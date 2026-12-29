<script setup lang="ts">
import type { PgError } from "../../types"
import { capitalize } from "../../helpers/stringHelpers"

defineProps<{
  error: PgError
  // Takes the surrounding font size and spacing, for dense lists like the console output
  compact?: boolean
}>()
</script>

<template>
  <span :class="{ 'text-body': !compact }" text-danger-400 whitespace-pre-wrap>{{ capitalize(error.detail) }}</span>
  <span :class="{ 'text-compact mt-1': !compact }" v-if="error.hint" text-pf-muted whitespace-pre-wrap
    >Hint: {{ error.hint }}</span
  >
</template>
