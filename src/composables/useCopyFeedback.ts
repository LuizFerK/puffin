import { onBeforeUnmount, ref } from "vue"

// Copies text and remembers what was copied for a moment, so the button can confirm it
export function useCopyFeedback<K = true>(ms = 1500) {
  const copied = ref<K | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy(text: string, key: K = true as K) {
    await navigator.clipboard.writeText(text)
    copied.value = key
    clearTimeout(timer)
    timer = setTimeout(() => (copied.value = null), ms)
  }

  onBeforeUnmount(() => clearTimeout(timer))
  return { copied, copy }
}
