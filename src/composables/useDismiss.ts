import { onBeforeUnmount, toValue, watch, type MaybeRefOrGetter } from "vue"

export interface DismissOptions {
  // Off for popovers that open native dialogs (e.g. <input type="color">), which blur the window
  onBlur?: boolean
  // With an anchor, only scrolls that move it close the popover; without one, any scroll outside does
  anchor?: () => Element | null | undefined
}

// Closes a popover on a press outside `inside`, Escape, scrolling behind it, window blur or resize.
// Listens only while open, so closed popovers cost nothing
export function useDismiss(
  isOpen: MaybeRefOrGetter<boolean>,
  inside: () => (Element | null | undefined)[],
  onDismiss: () => void,
  { onBlur = true, anchor }: DismissOptions = {},
) {
  const isInside = (target: EventTarget | null) => target instanceof Node && inside().some((el) => el?.contains(target))

  const onPointerDown = (e: PointerEvent) => {
    if (!isInside(e.target)) onDismiss()
  }
  const onKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape") onDismiss()
  }
  // A fixed popover would drift off its anchor once the anchor scrolls away under it
  const movesAnchor = (target: EventTarget | null) => {
    const el = anchor?.()
    if (!el) return true
    return target === document || (target instanceof Node && target.contains(el))
  }
  const onScroll = (e: Event) => {
    if (!isInside(e.target) && movesAnchor(e.target)) onDismiss()
  }

  const listen = () => {
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeydown)
    document.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", onDismiss)
    if (onBlur) window.addEventListener("blur", onDismiss)
  }
  const stop = () => {
    document.removeEventListener("pointerdown", onPointerDown, true)
    document.removeEventListener("keydown", onKeydown)
    document.removeEventListener("scroll", onScroll, true)
    window.removeEventListener("resize", onDismiss)
    window.removeEventListener("blur", onDismiss)
  }

  watch(
    () => toValue(isOpen),
    (open) => (open ? listen() : stop()),
    { immediate: true },
  )
  onBeforeUnmount(stop)
}
