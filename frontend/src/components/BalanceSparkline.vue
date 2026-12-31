<script setup lang="ts">
import { computed } from 'vue'
import type { BalancePoint } from '../api/InvestmentsService'

/** The shape of a balance over time, with no scale: the figure beside it says how much. */
const props = defineProps<{ points: BalancePoint[]; color: string }>()

const line = computed(() => {
  const values = props.points.map((point) => point.value)
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  const last = values.length - 1
  // One day, or a balance that never moves, runs level through the middle.
  if (last < 1 || !range) return '0,50 100,50'
  return values
    .map((value, day) => `${(day / last) * 100},${(1 - (value - low) / range) * 100}`)
    .join(' ')
})
</script>

<template>
  <svg class="sparkline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <polyline :points="line" :stroke="color" />
  </svg>
</template>

<style scoped>
.sparkline {
  display: block;
  overflow: visible;
}

polyline {
  fill: none;
  stroke-width: 1.5px;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
</style>
