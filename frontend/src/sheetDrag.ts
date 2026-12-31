/** How far down a sheet has to be let go, as a part of its height, to close. */
const CLOSE_AT = 0.3
/** Or how fast it has to be moving, in pixels a millisecond. */
const FLICK = 0.4
/** A finger that hasn't moved this far may still be tapping. */
const SLOP = 6
/** Reaching the top of a list with speed left mustn't throw the sheet away. */
const AFTER_SCROLL_MS = 120

/** Lets a finger pull a sheet down to close it. Returns what undoes that. */
export function dragToClose(sheet: HTMLElement, close: () => void): () => void {
  let start: { x: number; y: number; scroller: HTMLElement | null } | undefined
  let dragging = false
  let offset = 0
  let lastScroll = 0
  let recent: { y: number; at: number }[] = []

  function onStart(event: TouchEvent) {
    // A second finger doesn't take the sheet over from the first.
    if (event.touches.length > 1) return
    const touch = event.touches[0]!
    start = {
      x: touch.clientX,
      y: touch.clientY,
      scroller: scrollerAround(event.target as Element, sheet),
    }
    recent = []
  }

  function onMove(event: TouchEvent) {
    if (!start) return
    const touch = event.touches[0]!
    const down = touch.clientY - start.y
    if (!dragging) {
      const across = Math.abs(touch.clientX - start.x)
      if (Math.abs(down) < SLOP && across < SLOP) return
      const scrolling =
        start.scroller &&
        (down < 0 || start.scroller.scrollTop > 0 || event.timeStamp - lastScroll < AFTER_SCROLL_MS)
      if (across > Math.abs(down) || scrolling) {
        start = undefined
        return
      }
      dragging = true
      start.y = touch.clientY
      sheet.style.transition = 'none'
    }
    event.preventDefault()
    const pulled = touch.clientY - start.y
    // Pulling up has nowhere to go, so it gives less and less.
    offset = pulled > 0 ? pulled : -Math.sqrt(-pulled) * 1.5
    sheet.style.transform = `translateY(${offset}px)`
    recent = [
      ...recent.filter(({ at }) => event.timeStamp - at < 80),
      { y: offset, at: event.timeStamp },
    ]
  }

  function onEnd(event: TouchEvent) {
    start = undefined
    if (!dragging) return
    dragging = false
    const first = recent[0]
    const speed = first ? (offset - first.y) / Math.max(event.timeStamp - first.at, 1) : 0
    const closes = offset > sheet.offsetHeight * CLOSE_AT || (speed > FLICK && offset > 16)
    // If the sheet does close, it leaves from where it was let go; if it stays, it springs back.
    if (closes) close()
    if (!closes || !sheet.matches('.p-dialog-leave-active')) settle()
  }

  function settle() {
    requestAnimationFrame(() => {
      if (sheet.matches('.p-dialog-leave-active')) return
      sheet.style.transition = 'transform 350ms cubic-bezier(0.32, 0.72, 0, 1)'
      sheet.style.transform = ''
    })
  }

  function onScroll(event: Event) {
    lastScroll = event.timeStamp
  }

  sheet.addEventListener('touchstart', onStart, { passive: true })
  sheet.addEventListener('touchmove', onMove, { passive: false })
  sheet.addEventListener('touchend', onEnd)
  sheet.addEventListener('touchcancel', onEnd)
  sheet.addEventListener('scroll', onScroll, { capture: true, passive: true })
  return () => {
    sheet.removeEventListener('touchstart', onStart)
    sheet.removeEventListener('touchmove', onMove)
    sheet.removeEventListener('touchend', onEnd)
    sheet.removeEventListener('touchcancel', onEnd)
    sheet.removeEventListener('scroll', onScroll, { capture: true })
  }
}

/** The nearest thing around a touch that scrolls, within the sheet. */
function scrollerAround(target: Element, sheet: HTMLElement): HTMLElement | null {
  for (let element: Element | null = target; element && element !== sheet;) {
    if (
      element instanceof HTMLElement &&
      element.scrollHeight > element.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(element).overflowY)
    ) {
      return element
    }
    element = element.parentElement
  }
  return null
}

/** Keeps a sheet above the on-screen keyboard, which covers the page rather than resizing it. */
export function stayAboveKeyboard(sheet: HTMLElement): () => void {
  const viewport = window.visualViewport
  if (!viewport) return () => {}
  function update() {
    // Zoomed in, the visible part says nothing about the keyboard.
    const covered =
      viewport!.scale > 1.01 ? 0 : window.innerHeight - viewport!.height - viewport!.offsetTop
    if (covered > 60) {
      sheet.style.setProperty('margin-bottom', `${covered}px`, 'important')
      sheet.style.setProperty('max-height', `${viewport!.height - 12}px`, 'important')
    } else {
      sheet.style.removeProperty('margin-bottom')
      sheet.style.removeProperty('max-height')
    }
  }
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  return () => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
  }
}
