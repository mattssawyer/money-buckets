<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { ComingDay } from '../accounts/forecast'
import type { BalancePoint } from '../api/InvestmentsService'
import { formatDay } from '../investments/history'
import { formatMoney } from '../money'

/**
 * A balance day by day, as columns of dots: solid up to today, hollow for what known bills and pay
 * will do to it. Like a sparkline, it runs from the lowest day to the highest rather than from
 * zero. Pointing at a day reports it, so the page can show that day's figure.
 */
const props = defineProps<{
  past: (BalancePoint & { events?: string[] })[]
  /** Empty when what's coming isn't known. */
  coming: ComingDay[]
  /** How many past days wide the chart is, so today stays put whatever the history's length. */
  days: number
  /** A date to pick out, such as the day of a bill being pointed at elsewhere. */
  highlight?: string | null
  /** When the current pay period began; its days stand out from the rest. */
  since: string
}>()
const emit = defineEmits<{ point: [day: (BalancePoint & { events?: string[] }) | null] }>()

// The dots sit on a square grid as wide as the chart, so a wider chart has bigger dots and fewer
// rows of them rather than growing taller.
const FEWEST_ROWS = 6
const MOST_ROWS = 14
const TALLEST_PX = 116
const rows = ref(MOST_ROWS)
const chart = useTemplateRef('chart')
let resizes: ResizeObserver | undefined

const span = computed(() => props.days + props.coming.length)
const blank = computed(() => Math.max(0, props.days - props.past.length))

function fitRows() {
  const width = chart.value?.clientWidth
  if (!width) return
  const fitting = Math.floor(TALLEST_PX / (width / span.value))
  rows.value = Math.max(FEWEST_ROWS, Math.min(MOST_ROWS, fitting))
}
onMounted(() => {
  fitRows()
  if (typeof ResizeObserver === 'undefined') return
  resizes = new ResizeObserver(fitRows)
  if (chart.value) resizes.observe(chart.value)
})
onBeforeUnmount(() => resizes?.disconnect())
watch(span, fitRows)

const all = computed<(BalancePoint & { events?: string[]; payday?: boolean })[]>(() => [
  ...props.past,
  ...props.coming,
])
const paydayIndex = computed(() => all.value.findIndex((day) => day.payday))
const columns = computed(() => {
  const values = all.value.map((day) => day.value)
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  return all.value.map((day, index) => ({
    date: day.date,
    x: blank.value + index + 0.5,
    future: index >= props.past.length,
    current: day.date >= props.since && (paydayIndex.value < 0 || index < paydayIndex.value),
    // A balance that never moves runs level through the middle.
    dots: range
      ? 1 + Math.round(((day.value - low) / range) * (rows.value - 1))
      : Math.ceil(rows.value / 2),
  }))
})
const today = computed(() => blank.value + props.past.length)
const at = (x: number) => `${(x / span.value) * 100}%`

const pointed = ref<number | null>(null)
watch(pointed, (index) => emit('point', index === null ? null : (all.value[index] ?? null)))
// Another account's days replace these, so whatever was pointed at is gone.
watch(all, () => (pointed.value = null))

function onPointer(event: PointerEvent) {
  const box = (event.currentTarget as Element).getBoundingClientRect()
  const day = Math.floor(((event.clientX - box.left) / box.width) * span.value) - blank.value
  pointed.value = Math.max(0, Math.min(all.value.length - 1, day))
}

const summary = computed(() => {
  const first = props.past[0]
  const now = props.past[props.past.length - 1]
  const last = props.coming[props.coming.length - 1]
  if (!first || !now) return 'Your balance'
  const ahead = last
    ? ` Known bills and pay would make it ${formatMoney(last.value)} by ${formatDay(last.date, true)}.`
    : ''
  return `Your balance went from ${formatMoney(first.value)} on ${formatDay(first.date, true)} to ${formatMoney(now.value)} today.${ahead}`
})
</script>

<template>
  <div class="balance-timeline">
    <svg
      ref="chart"
      :viewBox="`0 0 ${span} ${rows}`"
      role="img"
      :aria-label="summary"
      @pointerdown="onPointer"
      @pointermove="onPointer"
      @pointerleave="pointed = null"
      @pointercancel="pointed = null"
    >
      <circle
        v-for="day in blank"
        :key="`blank-${day}`"
        class="dot"
        :cx="day - 0.5"
        :cy="rows - 0.5"
        r="0.3"
      />
      <!-- A day's dots are only drawn again when it changes, since pointing along moves fast. -->
      <g
        v-for="(day, index) in columns"
        :key="day.date"
        v-memo="[day, index === pointed || day.date === highlight]"
        :class="{
          'day-future': day.future,
          'day-current': day.current,
          'day-lit': index === pointed || day.date === highlight,
        }"
      >
        <circle
          v-for="dot in day.dots"
          :key="dot"
          class="dot"
          :class="{ 'dot-top': dot === day.dots }"
          :cx="day.x"
          :cy="rows - dot + 0.5"
          :r="day.future ? 0.25 : 0.3"
        />
      </g>
      <line v-if="coming.length" class="today-line" :x1="today" :x2="today" y1="0" :y2="rows" />
    </svg>
    <div class="axis" aria-hidden="true">
      <span v-if="past[0]" class="axis-start" :style="{ left: at(blank) }">{{
        formatDay(past[0].date)
      }}</span>
      <span class="axis-today" :class="{ 'axis-end': !coming.length }" :style="{ left: at(today) }"
        >Today</span
      >
      <!-- Kept clear of Today when payday is only a few days off. -->
      <span
        v-if="paydayIndex >= 0"
        class="axis-payday"
        :style="{ left: `max(${at(blank + paydayIndex + 0.5)}, ${at(today)} + 2.75rem)` }"
        >Payday</span
      >
    </div>
  </div>
</template>

<style scoped>
svg {
  display: block;
  width: 100%;
  overflow: visible;
  /* Dragging along the days shouldn't stop the page from scrolling. */
  touch-action: pan-y;
  cursor: crosshair;
  animation: timeline-draw 480ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.dot {
  fill: var(--app-dot);
}

.dot-top {
  fill: var(--app-dot-strong);
}

.day-current .dot {
  fill: var(--app-dot-strong);
}

.day-current .dot-top {
  fill: var(--app-text);
}

.day-future .dot {
  fill: var(--app-surface);
  stroke: var(--app-not-counted);
  stroke-width: 0.12;
}

.day-future .dot-top {
  stroke: var(--app-text);
  stroke-width: 0.16;
}

.day-future.day-current .dot:not(.dot-top) {
  stroke: var(--app-dot-strong);
}

.day-lit .dot,
.day-lit.day-future .dot {
  fill: var(--app-text);
}

/* Only the hollow dots have an outline; a solid one would grow by it. */
.day-lit.day-future .dot {
  stroke: var(--app-text);
}

.today-line {
  stroke: var(--app-text);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}

.axis {
  position: relative;
  height: 1.125rem;
  margin-top: 0.5rem;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  line-height: 1.5;
}

.axis span {
  position: absolute;
  white-space: nowrap;
}

.axis-today,
.axis-payday {
  transform: translateX(-50%);
}

.axis .axis-today {
  color: var(--app-text);
  font-weight: 600;
}

.axis .axis-end {
  transform: translateX(-100%);
}

@keyframes timeline-draw {
  from {
    clip-path: inset(-1rem 100% -1rem 0);
  }

  to {
    clip-path: inset(-1rem 0 -1rem 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  svg {
    animation: none;
  }
}
</style>
