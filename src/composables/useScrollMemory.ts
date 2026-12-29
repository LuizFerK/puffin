import { onActivated, watch, type Ref } from "vue"

// A kept-alive page leaves the document while hidden, which resets the scroll offsets of its elements, and by the
// time onDeactivated runs they already read 0; so the offsets are tracked as they change and put back on return
export function useScrollMemory(el: Ref<HTMLElement | null>) {
  let saved: { top: number; left: number } | null = null
  const remember = (e: Event) => {
    const target = e.currentTarget as HTMLElement
    if (target.isConnected) saved = { top: target.scrollTop, left: target.scrollLeft }
  }

  watch(el, (element, previous) => {
    previous?.removeEventListener("scroll", remember)
    element?.addEventListener("scroll", remember, { passive: true })
  })

  onActivated(() => {
    if (saved) el.value?.scrollTo(saved)
  })
}
