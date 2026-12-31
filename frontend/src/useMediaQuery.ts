import { getCurrentScope, onScopeDispose, readonly, ref } from 'vue'

/** The width at and below which pages switch to their phone layout. */
export const PHONE_QUERY = '(max-width: 640px)'

/** The width at and below which the sidebar is a tab bar along the bottom. */
export const TAB_BAR_QUERY = '(max-width: 900px)'

/** The width below which the sidebar has no room for lists of its own, so Activity has them. */
export const NARROW_QUERY = '(max-width: 1199.98px)'

/** Whether a media query matches, kept current as the window changes. */
export function useMediaQuery(query: string) {
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(query) : undefined
  const matches = ref(media?.matches ?? false)
  const update = (event: MediaQueryListEvent) => (matches.value = event.matches)
  media?.addEventListener?.('change', update)
  if (getCurrentScope()) onScopeDispose(() => media?.removeEventListener?.('change', update))
  return readonly(matches)
}
