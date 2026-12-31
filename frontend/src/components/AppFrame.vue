<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { RouterView, useRoute, useRouter, type RouteRecordName } from 'vue-router'
import { LoaderCircle } from '@lucide/vue'
import AppSidebar from './AppSidebar.vue'
import { TAB_BAR_QUERY, useMediaQuery } from '../useMediaQuery'
import { PULL_TO_REFRESH_AT, usePullToRefresh } from '../pullToRefresh'

/**
 * What stays put around the pages: the sidebar, or the tab bar on phones. Pages are kept once
 * opened, so going back to one shows it as it was left while it quietly loads again.
 */
interface Page {
  /** Loads the page's data again without its loading states. */
  refresh?: () => Promise<unknown>
}

/** Coming back to the app after this long loads the page again. */
const STALE_AFTER_MS = 5 * 60_000

const route = useRoute()
const router = useRouter()
const page = useTemplateRef<Page>('page')
const frame = useTemplateRef<HTMLElement>('frame')
const opened = new Set<RouteRecordName>()
const scrolledTo = new Map<RouteRecordName, number>()
let hiddenAt = 0
const tabBar = useMediaQuery(TAB_BAR_QUERY)

const refresh = () => page.value?.refresh?.() ?? Promise.resolve()
const { pulled, refreshing } = usePullToRefresh(refresh)

/** The page scrolls by itself beside a sidebar, and with the window above a tab bar. */
function scroller(): Element | null {
  return tabBar.value
    ? document.scrollingElement
    : (frame.value?.querySelector('.page-scroller') ?? null)
}

const forget = router.beforeEach((to, from) => {
  if (from.name && to.name !== from.name) scrolledTo.set(from.name, scroller()?.scrollTop ?? 0)
})

watch(
  () => route.name,
  (name) => {
    if (!name) return
    const position = scroller()
    if (position) position.scrollTop = scrolledTo.get(name) ?? 0
    if (opened.has(name)) {
      skipEntrances()
      void refresh()
    }
    opened.add(name)
  },
  { flush: 'post' },
)

/** Putting a kept page back starts its opening animations over, so they go straight to the end. */
function skipEntrances() {
  for (const animation of frame.value?.getAnimations?.({ subtree: true }) ?? []) {
    if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish()
  }
}

function onVisibility() {
  if (document.visibilityState === 'hidden') hiddenAt = Date.now()
  else if (hiddenAt && Date.now() - hiddenAt > STALE_AFTER_MS) void refresh()
}

/** Fetches the other pages' code while nothing else is going on, so the first tap is quick too. */
function fetchPages() {
  for (const { meta, components } of router.getRoutes()) {
    const load = components?.default
    if (meta.framed && typeof load === 'function') {
      void (load as () => Promise<unknown>)().catch(() => {})
    }
  }
}

const restoration = window.history.scrollRestoration
onMounted(() => {
  if (route.name) opened.add(route.name)
  window.history.scrollRestoration = 'manual'
  document.addEventListener('visibilitychange', onVisibility)
  setTimeout(fetchPages, 1500)
})
onBeforeUnmount(() => {
  forget()
  window.history.scrollRestoration = restoration
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <div ref="frame" class="app-shell">
    <AppSidebar @changed="refresh" />
    <div
      v-if="pulled"
      class="pull"
      :class="{ 'pull-refreshing': refreshing }"
      :style="{ transform: `translate(-50%, ${pulled - 40}px)` }"
      role="status"
      :aria-label="refreshing ? 'Refreshing' : undefined"
    >
      <LoaderCircle
        :size="20"
        :style="{ rotate: `${pulled * 4}deg`, opacity: pulled / PULL_TO_REFRESH_AT }"
        aria-hidden="true"
      />
    </div>
    <RouterView v-slot="{ Component }">
      <KeepAlive><component :is="Component" ref="page" /></KeepAlive>
    </RouterView>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  align-items: stretch;
  height: 100svh;
}

@media (max-width: 900px) {
  .app-shell {
    height: auto;
    min-height: 100svh;
  }
}

.pull {
  position: fixed;
  top: env(safe-area-inset-top);
  left: 50%;
  z-index: 11;
  display: grid;
  width: 2.25rem;
  height: 2.25rem;
  place-items: center;
  background: var(--app-surface);
  border-radius: 50%;
  box-shadow: var(--app-shadow-border-sm);
}

.pull-refreshing svg {
  animation: pull-spin 800ms linear infinite;
}

@keyframes pull-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
