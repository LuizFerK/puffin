<script setup lang="ts">
import { ref } from "vue"

// Extra attributes (spellcheck, listeners...) belong to the input, not the wrapper
defineOptions({ inheritAttrs: false })

withDefaults(
  defineProps<{
    label?: string
    modelValue: string | number | undefined
    type?: string
    placeholder?: string
    tone?: "default" | "danger"
    mono?: boolean
  }>(),
  { type: "text", tone: "default" },
)

defineEmits<{
  "update:modelValue": [value: string | number | ""]
}>()

const input = ref<HTMLInputElement | null>(null)

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <label flex flex-col gap="[6px]" min-w-0 text-pf-soft text="[11.5px]">
    <slot name="label">{{ label }}</slot>
    <input
      ref="input"
      v-bind="$attrs"
      :value="modelValue"
      @input="
        $emit('update:modelValue', ($event.target as HTMLInputElement).value)
      "
      :type="type"
      :placeholder="placeholder"
      block
      w-full
      h="[34px]"
      px="[10px]"
      border
      border-solid
      border-pf-edge
      rounded="[7px]"
      bg-pf-bg
      text-pf-strong
      text="[12.5px]"
      placeholder:text-pf-dim
      outline-none
      transition-colors
      :class="[
        tone === 'danger' ? 'focus:border-red-500/50' : 'focus:border-emerald-500',
        { 'font-mono': mono },
      ]"
    />
  </label>
</template>
