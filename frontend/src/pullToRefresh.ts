import { onBeforeUnmount, onMounted, ref } from 'vue'

/** How far the page has to be pulled to refresh, in pixels as shown. */
export const PULL_TO_REFRESH_AT = 64
const SLOP = 8

/**
 * Pulling the page down from the top refreshes it. Only for the app on a home screen: in a
 * browser tab, the browser's own pull to refresh does this.
 */
export function usePullToRefresh(refresh: () => Promise<unknown>) {
  const pulled = ref(0)
  const refreshing = ref(false)
  let start: { x: number; y: number } | undefined
  let pulling = false

  function onStart(event: TouchEvent) {
    const inSheet = (event.target as Element).closest?.('[role="dialog"]')
    const touch = event.touches[0]!
    start =
      event.touches.length === 1 && window.scrollY <= 0 && !inSheet && !refreshing.value
        ? { x: touch.clientX, y: touch.clientY }
        : undefined
  }

  function onMove(event: TouchEvent) {
    if (!start) return
    const touch = event.touches[0]!
    const down = touch.clientY - start.y
    if (!pulling) {
      const across = Math.abs(touch.clientX - start.x)
      if (Math.abs(down) < SLOP && across < SLOP) return
      if (down < across) {
        start = undefined
        return
      }
      pulling = true
    }
    event.preventDefault()
    // The further it's pulled, the less it gives.
    pulled.value = Math.max(0, 110 * (1 - Math.exp(-down / 170)))
  }

  async function onEnd() {
    start = undefined
    if (!pulling) return
    pulling = false
    if (pulled.value < PULL_TO_REFRESH_AT) {
      pulled.value = 0
      return
    }
    refreshing.value = true
    pulled.value = PULL_TO_REFRESH_AT
    try {
      // Long enough to be seen even when the answer is quick.
      await Promise.all([refresh(), new Promise((resolve) => setTimeout(resolve, 500))])
    } finally {
      refreshing.value = false
      pulled.value = 0
    }
  }

  onMounted(() => {
    if (!isHomeScreenApp()) return
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('touchstart', onStart)
    window.removeEventListener('touchmove', onMove)
    window.removeEventListener('touchend', onEnd)
    window.removeEventListener('touchcancel', onEnd)
  })

  return { pulled, refreshing }
}

/** Whether the site was opened from a home screen rather than in a browser tab. */
export function isHomeScreenApp(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches
  )
}
