<script setup lang="ts">
import Skeleton from 'primevue/skeleton'
import { ChartPie, Wallet } from '@lucide/vue'
import AppSidebar from './AppSidebar.vue'
import SkeletonCard from './SkeletonCard.vue'
import SkeletonRows from './SkeletonRows.vue'

defineProps<{ home: boolean }>()
</script>

<template>
  <!--
    Stands in for the page while sign-in starts up. Home's cards are laid out as HomePage lays
    them out while it loads, so the page takes over without anything moving.
  -->
  <div class="app-shell">
    <AppSidebar starting />
    <main class="boot-page" role="status" aria-label="Loading" aria-busy="true">
      <div class="boot-heading">
        <Skeleton width="min(60%, 15rem)" height="calc(var(--text-xl) * 1.2)" />
        <Skeleton shape="circle" size="2rem" />
      </div>

      <div v-if="home" class="boot-grid">
        <div class="boot-main">
          <section class="panel boot-card boot-balance">
            <div class="boot-card-heading">
              <span class="tile" aria-hidden="true"><Wallet /></span>
              <p class="card-title card-label">Balance</p>
            </div>
            <div class="boot-balance-body">
              <div>
                <Skeleton width="min(100%, 14rem)" height="calc(var(--text-4xl) * 1.15)" />
                <Skeleton class="boot-ahead" width="min(100%, 17rem)" height="1.3125rem" />
              </div>
              <Skeleton class="boot-chart" height="6rem" />
            </div>
          </section>
          <section class="boot-card boot-transactions">
            <div class="boot-card-heading"><p class="card-title">Recent transactions</p></div>
            <SkeletonRows dated :rows="8" />
          </section>
        </div>
        <div class="boot-side">
          <section class="panel boot-card boot-spending">
            <div class="boot-card-heading">
              <span class="tile" aria-hidden="true"><ChartPie /></span>
              <p class="card-title card-label">Spending</p>
            </div>
            <div class="boot-breakdown">
              <div class="boot-ring">
                <Skeleton class="boot-ring-skeleton" width="100%" height="100%" />
              </div>
              <div class="boot-legend">
                <Skeleton
                  v-for="width in ['90%', '100%', '80%', '95%']"
                  :key="width"
                  :width
                  height="0.625rem"
                />
              </div>
            </div>
            <div class="boot-guilt-free">
              <Skeleton width="7.5rem" height="0.75rem" />
              <Skeleton width="9rem" height="calc(var(--text-xl) * 1.2)" />
              <Skeleton height="0.875rem" />
            </div>
          </section>
          <section class="boot-card boot-recurring">
            <div class="boot-card-heading"><p class="card-title">Coming up</p></div>
            <SkeletonRows dated :rows="4" />
          </section>
        </div>
      </div>

      <div v-else class="boot-cards">
        <SkeletonCard height="12rem" />
        <SkeletonCard height="16rem" :lines="5" />
      </div>
    </main>
  </div>
</template>

<style scoped>
/* The page frame and Home's grid, as in HomePage. */
.app-shell {
  display: flex;
  align-items: stretch;
  height: 100svh;
}

.boot-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  max-width: 84rem;
  margin-inline: auto;
  padding: var(--app-page-padding);
  overflow: hidden;
}

.boot-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: var(--app-control-height);
  margin-bottom: 1.25rem;
}

/* On the bare page, the card skeleton's grey would barely show. */
.boot-heading :deep(.p-skeleton) {
  background: var(--app-divider);
}

.boot-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  align-items: start;
  gap: 1.25rem;
}

.boot-main,
.boot-side {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
}

.boot-cards {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.boot-card {
  min-width: 0;
  padding: 1.125rem 1.25rem 1.25rem;
}

.boot-card-heading {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: var(--app-control-height-sm);
}

.boot-transactions .boot-card-heading,
.boot-recurring .boot-card-heading {
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--app-divider);
}

@media (min-width: 901px) {
  .boot-balance,
  .boot-spending {
    display: flex;
    flex-direction: column;
    min-height: 21.75rem;
  }

  .boot-balance-body {
    flex: 1;
    align-content: space-between;
  }
}

.boot-balance-body {
  display: grid;
  gap: 1.25rem;
  margin-top: 0.75rem;
}

.boot-ahead {
  margin-top: 0.375rem;
}

.boot-spending {
  container-type: inline-size;
}

.boot-breakdown {
  display: grid;
  grid-template-columns: 8.5rem minmax(0, 1fr);
  gap: 1.5rem 2rem;
  margin-top: 1rem;
}

.boot-ring {
  aspect-ratio: 1;
}

.boot-legend {
  display: grid;
  align-content: start;
  gap: 1.5rem;
  padding-top: 0.75rem;
}

@container (max-width: 25rem) {
  .boot-breakdown {
    grid-template-columns: minmax(0, 1fr);
  }

  .boot-ring {
    width: 10.5rem;
    margin: 0.5rem auto 0;
  }
}

.boot-ring-skeleton {
  border-radius: 50%;
  mask: radial-gradient(closest-side, transparent 85%, #000 85.5%);
}

.boot-guilt-free {
  display: grid;
  gap: 0.875rem;
  margin-top: auto;
  padding-top: 1rem;
  border-top: 1px solid var(--app-divider);
}

.boot-transactions {
  padding-bottom: 0.75rem;
  container-type: inline-size;
}

.boot-transactions :deep(.skeleton-date) {
  display: none;
}

@container (min-width: 36rem) {
  .boot-transactions :deep(.skeleton-date) {
    display: block;
    width: 4.75rem;
  }
}

.boot-card :deep(.skeleton-row) {
  min-height: 3.25rem;
}

.boot-card :deep(.skeleton-row)::after {
  display: none;
}

@media (max-width: 900px) {
  .app-shell {
    height: auto;
    min-height: 100svh;
  }

  .boot-page {
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }

  .boot-heading {
    margin-bottom: 1.25rem;
  }

  .boot-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .boot-main,
  .boot-side {
    display: contents;
  }

  .boot-transactions {
    order: 1;
  }

  .boot-recurring {
    order: 2;
  }
}

@media (max-width: 640px) {
  /* Rows are taller to tap, and the chart has bigger dots. */
  .boot-legend {
    gap: 2.6rem;
    padding: 1.25rem 0 2.8rem;
  }

  .boot-transactions,
  .boot-recurring {
    padding-inline: 0;
  }

  .boot-chart {
    height: 8.25rem !important;
  }

  .boot-transactions :deep(.skeleton-row:nth-child(n + 6)) {
    display: none;
  }
}
</style>
