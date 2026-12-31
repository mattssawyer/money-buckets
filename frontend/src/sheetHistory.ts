import type { Router } from 'vue-router'
import { TAB_BAR_QUERY } from './useMediaQuery'

/*
 * On phones an open sheet is a step in the browser's history, so swiping back or pressing Back
 * closes it instead of leaving the page.
 */
interface OpenSheet {
  id: number
  /** Closes the sheet for a Back, or returns false when it stays open to ask about changes. */
  onBack: () => boolean
}

const sheets: OpenSheet[] = []
let router: Router | undefined
let lastId = Date.now()

function shownSheet(): number | undefined {
  return window.history.state?.sheet
}

function addStep(id: number) {
  if (!router) return
  const { path, query, hash } = router.currentRoute.value
  void router.push({ path, query, hash, force: true, state: { sheet: id } })
}

export function installSheetHistory(appRouter: Router): void {
  router = appRouter
  router.afterEach((to, from, failure) => {
    if (failure) return
    const top = sheets[sheets.length - 1]
    if (shownSheet() === top?.id) return
    if (!top) {
      // A step left behind by a sheet that has since closed.
      router?.back()
      return
    }
    // A page being left closes its own sheets.
    if (to.path === from.path && !top.onBack()) addStep(top.id)
  })
}

/** Adds an open sheet to the history on phones. Call what it returns when the sheet closes. */
export function openSheetStep(onBack: () => boolean): () => void {
  if (!router || !window.matchMedia(TAB_BAR_QUERY).matches) return () => {}
  const sheet = { id: ++lastId, onBack }
  sheets.push(sheet)
  addStep(sheet.id)
  return () => {
    const index = sheets.indexOf(sheet)
    if (index < 0) return
    sheets.splice(index, 1)
    if (shownSheet() === sheet.id) router?.back()
  }
}
