<script setup lang="ts">
import { DollarSign } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, useId, useTemplateRef } from 'vue'
import { BUCKET_ICONS } from './bucketIcons'
import { formatWholeDollars } from '../money'
import { PLAN_COLORS, PLAN_TITLES } from '../spendingPlan/plan'
import { bandPath, placeFlow, type MoneyFlow, type PlacedLine } from '../spendingPlan/moneyFlow'
import type { PlanPart } from '../spendingPlan/progress'

/**
 * The month's income flowing into each part of the plan, and on into its lines. Where it's narrow
 * the lines are left out; they're listed below the chart either way.
 */
const { flow } = defineProps<{ flow: MoneyFlow }>()

const emit = defineEmits<{
  /** Go to a part's lines. */
  open: [part: PlanPart]
}>()

const chart = useTemplateRef<HTMLElement>('chart')
const width = ref(1000)
/** Pixels in a rem, which changes with the window. */
const rem = ref(16)
let observer: ResizeObserver | undefined

function measure() {
  if (!chart.value?.clientWidth) return
  width.value = chart.value.clientWidth
  rem.value = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(measure)
  observer.observe(chart.value!)
})
onBeforeUnmount(() => observer?.disconnect())

const narrow = computed(() => width.value < 40 * rem.value)
const placed = computed(() =>
  placeFlow(flow, {
    height: (narrow.value ? 22 : 24) * rem.value,
    partRoom: (narrow.value ? 3 : 2.5) * rem.value,
    lineRoom: 1.75 * rem.value,
    partGap: 0.875 * rem.value,
    partsOnly: narrow.value,
  }),
)

/** Where each column's bars start and end. */
const columns = computed(() => {
  const bar = 1.75 * rem.value
  const part = narrow.value ? width.value - 10.5 * rem.value : width.value * 0.36
  return {
    income: bar,
    part,
    partEnd: part + bar,
    line: width.value - 14 * rem.value,
  }
})

const id = useId()
/** What's pointed at: a part with everything in it, or one line and the part it comes from. */
const pointed = ref<{ part: PlanPart; line?: string }>()

function dimsPart(part: PlanPart) {
  return pointed.value !== undefined && pointed.value.part !== part
}

function dimsLine(line: PlacedLine) {
  if (!pointed.value) return false
  return dimsPart(line.part) || (pointed.value.line ?? line.key) !== line.key
}

/** Where bands climb straight away, the labels above and below the first bar have rows of their own. */
const incomeLabelBottom = computed(() =>
  px(placed.value.height - (narrow.value ? 0 : placed.value.income.top) + 0.5 * rem.value),
)
const overLabelTop = computed(() => {
  const { over, height } = placed.value
  if (!over) return undefined
  return px((narrow.value ? height : over.top + over.height) + 0.375 * rem.value)
})

function px(value: number) {
  return `${value}px`
}

const summary = computed(() => {
  const parts = flow.parts.map(
    (part) => `${PLAN_TITLES[part.id]} ${formatWholeDollars(part.amount)}`,
  )
  const over = flow.over > 0 ? `, ${formatWholeDollars(flow.over)} over your plan` : ''
  return `Income ${formatWholeDollars(flow.income)}${over}: ${parts.join(', ')}`
})
</script>

<template>
  <div
    ref="chart"
    class="money-flow"
    :class="{ 'money-flow-narrow': narrow, 'has-over': placed.over }"
    :style="{ height: px(placed.height) }"
    role="group"
    aria-label="Where your money goes"
    @mouseleave="pointed = undefined"
  >
    <svg class="canvas" :width="width" :height="placed.height" role="img" :aria-label="summary">
      <defs>
        <linearGradient
          v-for="part in placed.parts"
          :id="`${id}-${part.id}`"
          :key="part.id"
          gradientUnits="userSpaceOnUse"
          :x1="columns.income"
          :x2="columns.part"
          y1="0"
          y2="0"
        >
          <stop offset="0" :stop-color="PLAN_COLORS[part.id]" stop-opacity="0.1" />
          <stop offset="1" :stop-color="PLAN_COLORS[part.id]" stop-opacity="0.45" />
        </linearGradient>
        <linearGradient
          v-for="part in placed.parts"
          :id="`${id}-${part.id}-lines`"
          :key="part.id"
          gradientUnits="userSpaceOnUse"
          :x1="columns.partEnd"
          :x2="columns.line"
          y1="0"
          y2="0"
        >
          <stop offset="0" :stop-color="PLAN_COLORS[part.id]" stop-opacity="0.26" />
          <stop offset="1" :stop-color="PLAN_COLORS[part.id]" stop-opacity="0.14" />
        </linearGradient>
      </defs>

      <g class="bands bands-in">
        <path
          v-for="part in placed.parts"
          :key="part.id"
          class="band"
          :class="{ 'is-dim': dimsPart(part.id), 'band-thick': part.height > 6 }"
          :d="
            bandPath(columns.income, part.from, columns.part, part.top, Math.max(part.height, 1.5))
          "
          :fill="`url(#${id}-${part.id})`"
          @mouseenter="pointed = { part: part.id }"
        />
      </g>
      <g class="bands bands-out">
        <path
          v-for="line in placed.lines"
          :key="`${line.part}-${line.key}`"
          class="band"
          :class="{
            'is-dim': dimsLine(line),
            'band-left': line.left,
            'band-thick': line.height > 6,
          }"
          :d="
            bandPath(columns.partEnd, line.from, columns.line, line.top, Math.max(line.height, 1.5))
          "
          :fill="line.left ? PLAN_COLORS[line.part] : `url(#${id}-${line.part}-lines)`"
          @mouseenter="pointed = { part: line.part, line: line.key }"
        />
      </g>
    </svg>

    <span
      class="tile bar"
      :style="{ top: px(placed.income.top), height: px(placed.income.height) }"
      aria-hidden="true"
    >
      <DollarSign />
    </span>
    <p class="income-label" :style="{ bottom: incomeLabelBottom }" aria-hidden="true">
      Income <span class="amount">{{ formatWholeDollars(flow.income) }}</span>
    </p>
    <template v-if="placed.over">
      <span
        class="bar bar-over"
        :style="{ top: px(placed.over.top + 2), height: px(Math.max(placed.over.height - 2, 2)) }"
        aria-hidden="true"
      />
      <p class="over-label" :style="{ top: overLabelTop }" aria-hidden="true">
        Over your plan <span class="amount">{{ formatWholeDollars(flow.over) }}</span>
      </p>
    </template>

    <button
      v-for="part in placed.parts"
      :key="part.id"
      type="button"
      class="part"
      :class="{ 'is-dim': dimsPart(part.id) }"
      :style="{
        top: px(part.middle),
        left: px(columns.part),
        minHeight: px(Math.max(part.height, narrow ? 44 : 2.5 * rem)),
      }"
      :aria-label="`${PLAN_TITLES[part.id]} ${formatWholeDollars(part.amount)}, go to its lines`"
      @mouseenter="pointed = { part: part.id }"
      @focus="pointed = { part: part.id }"
      @blur="pointed = undefined"
      @click="emit('open', part.id)"
    >
      <span
        class="tile bar"
        :style="{ '--tile': PLAN_COLORS[part.id], height: px(Math.max(part.height, 1.5 * rem)) }"
      >
        <component :is="BUCKET_ICONS[part.id]" />
      </span>
      <span class="part-label">
        <span>{{ PLAN_TITLES[part.id].replace(' spending', '') }}</span>
        <span class="amount">{{ formatWholeDollars(part.amount) }}</span>
      </span>
    </button>

    <ul v-if="placed.lines.length" class="lines" aria-label="What each part is made of">
      <li
        v-for="line in placed.lines"
        :key="`${line.part}-${line.key}`"
        class="line"
        :class="{ 'is-dim': dimsLine(line), 'line-left': line.left }"
        :style="{ top: px(line.middle), left: px(columns.line) }"
        :title="line.detail"
        @mouseenter="pointed = { part: line.part, line: line.key }"
      >
        <span
          class="line-end"
          :style="{ height: px(Math.max(line.height, 3)), background: PLAN_COLORS[line.part] }"
        />
        <span class="line-name">{{ line.name }}</span>
        <span class="amount">{{ formatWholeDollars(line.amount) }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.money-flow {
  position: relative;
  /* Room for the income label, which sits above its bar. */
  margin-top: 0.5rem;
  font-variant-numeric: tabular-nums;
}

.money-flow-narrow {
  margin-top: 1.75rem;
}

.money-flow-narrow.has-over {
  margin-bottom: 1.75rem;
}

.canvas {
  position: absolute;
  inset: 0;
  overflow: visible;
}

.band,
.part,
.line {
  transition: opacity 200ms ease;
}

/* Separates bands that lie against each other. */
.band-thick {
  stroke: var(--app-surface);
  stroke-width: 1.5px;
}

.band-left {
  fill-opacity: 0.42;
}

.band.is-dim {
  opacity: 0.3;
}

.part.is-dim,
.line.is-dim {
  opacity: 0.4;
}

.bar {
  position: absolute;
  left: 0;
  width: 1.75rem;
  border-radius: 0.5rem;
}

.bar-over {
  background: var(--app-text-subdued);
  border-radius: 0.25rem;
}

.amount {
  color: var(--app-text-secondary);
}

.income-label,
.over-label {
  position: absolute;
  left: 0;
  margin: 0;
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
}

.income-label .amount,
.over-label .amount {
  margin-left: 0.25rem;
  font-weight: 400;
}

.part {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0;
  color: var(--app-text);
  background: none;
  border: 0;
  border-radius: 0.5rem;
  font: inherit;
  text-align: left;
  transform: translateY(-50%);
  cursor: pointer;
}

.part .bar {
  position: static;
}

.part-label {
  display: grid;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
}

.part-label .amount {
  /* It can sit on a band, where gray is too faint. */
  color: var(--app-text);
  font-weight: 400;
}

.lines {
  margin: 0;
  padding: 0;
  list-style: none;
}

.line {
  position: absolute;
  right: 0;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 1.75rem;
  transform: translateY(-50%);
}

.line-end {
  flex: none;
  width: 0.25rem;
  border-radius: 0.125rem;
}

.line-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The one figure that's still up to the user. */
.line-left,
.line-left .amount {
  color: var(--app-text);
  font-weight: 600;
}

/* The money pours in from the left, one column after the other. */
.bands {
  animation: pour 700ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.bands-out {
  animation-delay: 250ms;
}

.lines {
  animation: arrive 400ms 550ms ease both;
}

@keyframes pour {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0 0 0 0);
  }
}

@keyframes arrive {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bands,
  .lines {
    animation: none;
  }
}
</style>
