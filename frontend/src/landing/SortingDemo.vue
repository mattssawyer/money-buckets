<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { BUCKET_ICONS } from '../components/bucketIcons'
import { formatSignedAmount, SAMPLES } from './samples'
import { PLAN_COLORS, PLAN_TITLES } from '../spendingPlan/plan'

/**
 * Made-up transactions that get their bucket one after another, once, when they scroll into view.
 * Every row keeps its height, so nothing moves while they do.
 */
const STEP_MS = 420

const root = useTemplateRef('root')
const sorted = ref(0)
let timer = 0
let observer: IntersectionObserver | undefined

function sortNext() {
  sorted.value++
  if (sorted.value < SAMPLES.length) timer = window.setTimeout(sortNext, STEP_MS)
}

onMounted(() => {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (still || typeof IntersectionObserver === 'undefined') {
    sorted.value = SAMPLES.length
    return
  }
  observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return
      observer?.disconnect()
      timer = window.setTimeout(sortNext, STEP_MS)
    },
    { threshold: 0.6 },
  )
  observer.observe(root.value!)
})
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  observer?.disconnect()
})
</script>

<template>
  <ul ref="root" class="panel demo" aria-label="Sample transactions, each in its bucket">
    <li v-for="(sample, index) in SAMPLES" :key="sample.payee" class="row">
      <span class="marks" aria-hidden="true">
        <span class="waiting" :class="{ 'is-out': index < sorted }" />
        <span
          class="tile"
          :class="{ 'is-in': index < sorted }"
          :style="{ '--tile': PLAN_COLORS[sample.bucket] }"
        >
          <component :is="BUCKET_ICONS[sample.bucket]" />
        </span>
      </span>
      <span class="what">
        <span class="payee">{{ sample.payee }}</span>
        <span class="bucket" :class="{ 'is-in': index < sorted }">{{
          PLAN_TITLES[sample.bucket].replace(' spending', '')
        }}</span>
      </span>
      <span class="amount">{{ formatSignedAmount(sample.amount) }}</span>
    </li>
  </ul>
</template>

<style scoped>
.demo {
  margin: 0;
  padding: 0.5rem 1.25rem;
  list-style: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  min-height: 4.25rem;
  font-size: 1.0625rem;
}

.row + .row {
  border-top: 1px solid var(--app-divider);
}

.marks {
  position: relative;
  width: 1.75rem;
  height: 1.75rem;
}

.waiting {
  position: absolute;
  inset: 0;
  background: var(--app-inset);
  border-radius: 0.5rem;
}

.tile {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: 0.5rem;
  opacity: 0;
  transform: scale(0.6);
  transition:
    opacity 200ms ease,
    transform 420ms cubic-bezier(0.3, 1.5, 0.5, 1);
}

.tile :deep(svg) {
  width: 1rem;
  height: 1rem;
}

.tile.is-in {
  opacity: 1;
  transform: none;
}

.waiting.is-out {
  opacity: 0;
}

.what {
  display: grid;
  line-height: 1.35;
}

.payee {
  font-weight: 500;
}

.bucket {
  color: var(--app-text-secondary);
  font-size: 0.9375rem;
  opacity: 0;
  transition: opacity 250ms 80ms ease;
}

.bucket.is-in {
  opacity: 1;
}

.amount {
  margin-left: auto;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
</style>
