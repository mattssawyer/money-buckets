<script setup lang="ts">
import { House, Landmark, ReceiptText, Settings, TrendingUp, Wallet } from '@lucide/vue'
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import MainMenu from './MainMenu.vue'
import { lastActivityList } from '../activityList'
import { useMediaQuery } from '../useMediaQuery'

defineProps<{
  /** Shown before sign-in is ready, when the user's own figures can't load yet. */
  starting?: boolean
}>()

const logoUrl = `${import.meta.env.BASE_URL}logo.svg`

const wide = useMediaQuery('(min-width: 1200px)')

const items = computed(() => [
  { name: 'Home', to: '/', icon: House },
  { name: 'Activity', to: `/${lastActivityList.value}`, icon: ReceiptText },
  { name: 'Plan', to: '/spending-plan', icon: Wallet },
  { name: 'Investments', to: '/investments', icon: TrendingUp },
  { name: 'Accounts', to: '/accounts', icon: Landmark },
  { name: 'Settings', to: '/settings', icon: Settings, bottom: true },
])

const route = useRoute()

/** Tapping the tab you're on goes back to the top of its page. */
function toTop(to: string) {
  if (route?.path !== to) return
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const top: ScrollToOptions = { top: 0, behavior: smooth ? 'smooth' : 'auto' }
  window.scrollTo(top)
  document.querySelector('.page-scroller')?.scrollTo(top)
}
</script>

<template>
  <nav class="rail" aria-label="Main navigation">
    <RouterLink to="/" class="rail-brand" aria-label="Money Buckets home">
      <img :src="logoUrl" alt="" width="36" height="36" />
      <span class="rail-wordmark" aria-hidden="true">Money Buckets</span>
    </RouterLink>

    <MainMenu v-if="wide" :starting="starting" />
    <ul v-else class="rail-items">
      <li v-for="item in items" :key="item.name" :class="{ 'rail-bottom': item.bottom }">
        <RouterLink
          :to="item.to"
          class="rail-item"
          exact-active-class="rail-item-active"
          @click="toTop(item.to)"
        >
          <span class="rail-indicator" aria-hidden="true" />
          <span class="rail-icon">
            <component :is="item.icon" :size="18" :stroke-width="1.75" aria-hidden="true" />
          </span>
          <span class="rail-label">{{ item.name }}</span>
        </RouterLink>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.rail {
  position: sticky;
  top: 0;
  display: flex;
  flex: none;
  flex-direction: column;
  width: var(--app-rail-width);
  height: 100svh;
  padding: 1rem 0;
  background: var(--app-sidebar);
  border-right: 1px solid var(--app-divider);
}

.rail-brand {
  display: grid;
  width: 2.25rem;
  height: 2.25rem;
  margin: 0 auto 0.75rem;
  place-items: center;
  border-radius: var(--app-radius-chip);
}

.rail-brand img {
  display: block;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: var(--app-radius-chip);
}

.rail-wordmark {
  display: none;
}

.rail-items {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* Settings sits apart from the pages, at the foot of the rail. */
.rail-bottom {
  margin-top: auto;
}

.rail-item {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto auto;
  row-gap: 0.25rem;
  padding: 0 0 0.25rem;
  color: var(--app-text-secondary);
  text-decoration: none;
  border-radius: var(--app-radius-chip);
}

.rail-indicator {
  position: absolute;
  top: 0.5rem;
  left: 0;
  width: 0.25rem;
  height: 1rem;
  background: transparent;
  border-radius: 0 2px 2px 0;
}

.rail-icon {
  display: grid;
  width: 2rem;
  height: 2rem;
  margin: 0 auto;
  place-items: center;
  border-radius: var(--app-radius-chip);
  transition: background-color 120ms ease;
}

.rail-icon :deep(svg) {
  width: 1.125rem;
  height: 1.125rem;
}

@media (hover: hover) {
  .rail-item:hover .rail-icon {
    background: var(--app-inset-hover);
  }
}

.rail-item-active {
  color: var(--app-text);
}

.rail-item-active .rail-indicator {
  background: var(--app-text);
}

.rail-item-active .rail-icon {
  background: var(--app-nav-active);
}

/* The page you're on has its icon filled in, faintly. */
.rail-item-active .rail-icon :deep(svg) {
  fill: rgb(11 11 11 / 12%);
}

.rail-label {
  min-width: 0;
  padding: 0 0.25rem;
  font-size: var(--text-2xs);
  font-weight: 500;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
}

.rail-item:focus-visible {
  outline-offset: -2px;
}

/* With room to spare, the rail opens into the full menu. */
@media (min-width: 1200px) {
  .rail {
    padding: 1.25rem 1rem 1.5rem;
    background: var(--app-sidebar-wide);
  }

  .rail-brand {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: auto;
    height: var(--app-control-height);
    margin: 0 0 1.25rem;
    padding: 0 0.25rem;
    color: var(--app-text);
    text-decoration: none;
  }

  .rail-brand img {
    width: 1.75rem;
    height: 1.75rem;
  }

  .rail-wordmark {
    display: block;
    font-size: var(--text-md);
    font-weight: 600;
    letter-spacing: -0.015em;
    white-space: nowrap;
  }
}

/* On phones it floats over the foot of the page, clear of the edges and the home indicator. */
@media (max-width: 900px) {
  .rail {
    position: fixed;
    inset: auto 1rem max(0.75rem, calc(env(safe-area-inset-bottom) - 0.5rem));
    z-index: 10;
    width: auto;
    max-width: 28rem;
    height: 4rem;
    margin: 0 auto;
    padding: 0.375rem;
    background: var(--app-surface);
    border: 0;
    border-radius: 2rem;
    box-shadow: var(--app-shadow-float);
  }

  .rail-brand,
  .rail-indicator {
    display: none;
  }

  .rail-items {
    flex-direction: row;
    gap: 0;
  }

  /* Settings is under the avatar here, so the bar has room for the pages. */
  .rail-bottom {
    display: none;
  }

  .rail-items > li {
    flex: 1;
    min-width: 0;
  }

  .rail-item {
    align-content: center;
    row-gap: 0;
    height: 100%;
    padding: 0;
    border-radius: 2rem;
    transition: background-color 200ms ease;
    -webkit-touch-callout: none;
    user-select: none;
  }

  .rail-item-active {
    background: var(--app-nav-active);
  }

  .rail-icon {
    height: 1.625rem;
    transition: scale 200ms cubic-bezier(0.32, 0.72, 0, 1);
  }

  .rail-icon :deep(svg) {
    width: 1.3125rem;
    height: 1.3125rem;
  }

  .rail-item:hover .rail-icon,
  .rail-item-active .rail-icon {
    background: none;
  }

  .rail-item-active .rail-icon :deep(svg) {
    stroke-width: 2.1;
    fill: none;
  }

  .rail-item:active .rail-icon {
    scale: 0.88;
  }

  .rail-label {
    padding: 0;
  }

  .rail-item-active .rail-label {
    font-weight: 600;
  }
}

/* The longest name needs more than a fifth of the smallest phones. */
@media (max-width: 360px) {
  .rail {
    right: 0.5rem;
    left: 0.5rem;
  }

  .rail-items > li {
    flex: 1 1 auto;
  }
}
</style>
