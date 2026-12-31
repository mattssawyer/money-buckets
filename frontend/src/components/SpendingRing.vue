<script setup lang="ts">
import { computed } from 'vue'

/**
 * Spending by bucket as a ring of rounded arcs. The arcs glide to their new lengths when the
 * amounts change, and the active one stands out from the rest. The slot is the ring's centre.
 */
const props = defineProps<{
  slices: { key: string; color: string; amount: number }[]
  label: string
  active?: string | null
}>()
const emit = defineEmits<{ point: [key: string | null] }>()

// In the SVG's own units, where the ring is 100 across.
const THICKNESS = 5
const RADIUS = (100 - THICKNESS) / 2
const AROUND = 2 * Math.PI * RADIUS
const GAP = 2.5

const arcs = computed(() => {
  const slices = props.slices.filter((slice) => slice.amount > 0)
  const total = slices.reduce((sum, slice) => sum + slice.amount, 0)
  // Every bucket gets at least a dot, and the rest of the ring is shared out by amount.
  const least = slices.length > 1 ? THICKNESS + GAP : 0
  const shared = AROUND - least * slices.length
  let start = 0
  return slices.map((slice) => {
    const length = least + (slice.amount / total) * shared
    const arc = {
      ...slice,
      // Round ends reach past the dash by half the ring's thickness each side.
      dash: Math.max(0.01, length - least),
      offset: -(start + least / 2),
    }
    start += length
    return arc
  })
})
</script>

<template>
  <div class="spending-ring">
    <svg viewBox="0 0 100 100" role="img" :aria-label="label">
      <circle v-if="!arcs.length" class="ring-track" cx="50" cy="50" :r="RADIUS" />
      <circle
        v-for="arc in arcs"
        :key="arc.key"
        class="ring-arc"
        :class="{ 'ring-arc-dimmed': active && active !== arc.key }"
        cx="50"
        cy="50"
        :r="RADIUS"
        :stroke="arc.color"
        :stroke-width="THICKNESS"
        :stroke-dasharray="`${arc.dash} ${AROUND}`"
        :stroke-dashoffset="arc.offset"
        @pointerenter="emit('point', arc.key)"
        @pointerleave="emit('point', null)"
      />
    </svg>
    <div class="ring-centre"><slot /></div>
  </div>
</template>

<style scoped>
.spending-ring {
  position: relative;
  aspect-ratio: 1;
}

svg {
  display: block;
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

circle {
  fill: none;
  pointer-events: stroke;
}

.ring-track {
  stroke: var(--app-inset);
  stroke-width: 7.5;
}

.ring-arc {
  stroke-linecap: round;
  transition:
    stroke-dasharray 480ms cubic-bezier(0.2, 0.8, 0.2, 1),
    stroke-dashoffset 480ms cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 240ms ease;
  animation: ring-draw 640ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
}

.ring-arc-dimmed {
  opacity: 0.22;
}

.ring-centre {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  pointer-events: none;
}

@keyframes ring-draw {
  from {
    stroke-dasharray: 0.01 300;
    stroke-dashoffset: 0;
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ring-arc {
    transition: none;
    animation: none;
  }
}
</style>
