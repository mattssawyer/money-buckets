<script setup lang="ts">
import { House, Landmark, Settings, TrendingUp, Wallet } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import MainMenu from './MainMenu.vue'
import { useMediaQuery } from '../useMediaQuery'

defineProps<{
  /** Shown before sign-in is ready, when the user's own figures can't load yet. */
  starting?: boolean
}>()
defineEmits<{
  /** Something was changed from the sidebar's lists, so the page should load its own again. */
  changed: []
}>()

const logoUrl = `${import.meta.env.BASE_URL}logo.svg`

const wide = useMediaQuery('(min-width: 1200px)')

const items = [
  { name: 'Home', to: '/', icon: House },
  { name: 'Spending Plan', to: '/spending-plan', icon: Wallet },
  { name: 'Investments', to: '/investments', icon: TrendingUp },
  { name: 'Accounts', to: '/accounts', icon: Landmark },
  { name: 'Settings', to: '/settings', icon: Settings, bottom: true },
]
</script>

<template>
  <nav class="rail" aria-label="Main navigation">
    <RouterLink to="/" class="rail-brand" aria-label="Money Buckets home">
      <img :src="logoUrl" alt="" width="36" height="36" />
      <span class="rail-wordmark" aria-hidden="true">Money Buckets</span>
    </RouterLink>

    <MainMenu v-if="wide" :starting="starting" @changed="$emit('changed')" />
    <ul v-else class="rail-items">
      <li v-for="item in items" :key="item.name" :class="{ 'rail-bottom': item.bottom }">
        <RouterLink :to="item.to" class="rail-item" exact-active-class="rail-item-active">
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

.rail-item:hover .rail-icon {
  background: var(--app-inset-hover);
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

@media (max-width: 900px) {
  .rail {
    position: fixed;
    inset: auto 0 0 0;
    z-index: 10;
    flex-direction: row;
    justify-content: space-around;
    width: auto;
    height: calc(var(--app-tabbar-height) + env(safe-area-inset-bottom));
    padding: 0 0 env(safe-area-inset-bottom);
    background: color-mix(in srgb, var(--app-canvas) 86%, transparent);
    border-top: 1px solid var(--app-divider);
    border-right: 0;
    backdrop-filter: saturate(180%) blur(20px);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
  }

  .rail-brand {
    display: none;
  }

  .rail-items {
    flex-direction: row;
    justify-content: space-around;
    gap: 0;
  }

  .rail-bottom {
    margin-top: 0;
  }

  .rail-item {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 0.25rem auto auto;
    row-gap: 0.25rem;
    min-width: 4rem;
    padding: 0 0 0.5rem;
  }

  .rail-indicator {
    position: static;
    grid-row: 1;
    grid-column: 1;
    width: 1rem;
    height: 0.25rem;
    margin: 0 auto;
    border-radius: 0 0 2px 2px;
  }

  .rail-icon {
    grid-row: 2;
    grid-column: 1;
  }

  .rail-label {
    grid-column: 1;
    padding: 0;
  }
}
</style>
