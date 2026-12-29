<script setup lang="ts">
import { computed, onMounted, ref } from "vue"
import { validateCellText } from "../../helpers/cellHelpers"

const props = defineProps<{
  initialText: string
  typeName: string
}>()

const emit = defineEmits<{
  commit: [text: string]
  cancel: []
}>()

const inputRef = ref<HTMLInputElement | null>(null)
const text = ref(props.initialText)
const error = computed(() => validateCellText(props.typeName, text.value))

function onEnter() {
  if (!error.value) emit("commit", text.value)
}

function onBlur() {
  if (error.value) emit("cancel")
  else emit("commit", text.value)
}

onMounted(() => {
  inputRef.value?.focus()
  inputRef.value?.select()
})
</script>

<template>
  <input
    ref="inputRef"
    v-model="text"
    type="text"
    spellcheck="false"
    w-full
    py-1.5
    px-3
    bg-pf-well
    font-mono
    text-pf-strong
    border-none
    outline-none
    class="cell-editor text-ui"
    :class="{ invalid: error }"
    :title="error ?? undefined"
    @keydown.enter.prevent="onEnter"
    @keydown.esc.stop.prevent="emit('cancel')"
    @blur="onBlur"
  />
</template>

<style scoped>
/* Inset ring instead of a border so the row height doesn't change while editing */
.cell-editor {
  box-shadow: inset 0 0 0 1px rgb(var(--pf-accent-bright) / 0.7);
}

.cell-editor.invalid {
  box-shadow: inset 0 0 0 1px rgb(var(--pf-danger-400) / 0.7);
}
</style>
