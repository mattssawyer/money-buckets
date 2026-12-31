<script setup lang="ts">
import { computed } from 'vue'
import type { Chart as ChartJs, ChartOptions, Plugin } from 'chart.js'
import Chart from 'primevue/chart'
import type { AccountChange, BalancePoint } from '../api/InvestmentsService'
import { formatDay } from '../investments/history'
import { formatCompactMoney, formatMoney, formatWholeDollars } from '../money'
import { gray } from '../palette'
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery'

const props = defineProps<{
  points: BalancePoint[]
  /** Names the series for screen readers and the tooltip. */
  label: string
  color: string
  height: string
  added?: AccountChange[]
  dropped?: AccountChange[]
  /** A fixed number of y-axis labels, so small charts side by side match. */
  yTicks?: number
}>()

const GRID = gray[100]
// Axis labels are text, so they get the secondary grey that's readable on white.
const TICK = gray[500]

/** "$2.1K", unless the balance moves so little that two gridlines would read the same. */
function axisLabel(value: number, ticks: { value: number }[]) {
  const labels = new Set(ticks.map((tick) => formatCompactMoney(tick.value)))
  return labels.size < ticks.length ? formatWholeDollars(value) : formatCompactMoney(value)
}
const MARKER = gray[300]
// The crosshair's grey, as r, g, b: it fades in and out with the tooltip.
const CROSSHAIR = [1, 3, 5].map((at) => parseInt(gray[400].slice(at, at + 2), 16)).join(', ')
const FONT = 'Hanken Grotesk Variable'
// How long the tooltip, crosshair and hovered point take to move to another day.
const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const phone = useMediaQuery(PHONE_QUERY)
const hoverMs = computed(() => (prefersReducedMotion.value ? 0 : 140))

/**
 * What's drawn. With a single day of history the line runs flat across the chart at that day's
 * value, so there's a graph from day one; the made-up left end has no date and no tooltip.
 */
const series = computed<{ date: string | null; value: number }[]>(() => {
  const only = props.points.length === 1 ? props.points[0] : undefined
  return only ? [{ date: null, value: only.value }, only] : props.points
})

const spansYears = computed(() => {
  const first = props.points[0]?.date
  const last = props.points[props.points.length - 1]?.date
  return first != null && last != null && first.slice(0, 4) !== last.slice(0, 4)
})

// Labels for each day's markers, which the tooltip lists under the value.
const changesByDate = computed(() => {
  const changes = new Map<string, string[]>()
  const add = (date: string, text: string) =>
    changes.set(date, [...(changes.get(date) ?? []), text])
  for (const change of props.added ?? []) add(change.date, `${change.name} added`)
  for (const change of props.dropped ?? []) add(change.date, `${change.name} removed`)
  return changes
})

const chartData = computed(() => ({
  labels: series.value.map((point) => point.date ?? ''),
  datasets: [
    {
      label: props.label,
      data: series.value.map((point) => point.value),
      borderColor: props.color,
      // A faint wash: the line carries the data, the fill only grounds it.
      backgroundColor: `${props.color}0f`,
      borderWidth: 2,
      borderJoinStyle: 'round' as const,
      borderCapStyle: 'round' as const,
      fill: 'start',
      pointRadius: 0,
      pointHoverRadius: 4,
      pointHoverBackgroundColor: props.color,
      pointHoverBorderColor: gray[0],
      pointHoverBorderWidth: 2,
      tension: 0,
    },
  ],
}))

const chartOptions = computed<ChartOptions<'line'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  // The line itself appears at once. Turning animation off outright would also stop the tooltip
  // and the hovered point from moving smoothly between days, which is what the next two set.
  animation: { duration: 0 },
  transitions: { active: { animation: { duration: hoverMs.value, easing: 'easeOutQuart' } } },
  interaction: { mode: 'index', intersect: false },
  layout: { padding: { top: 8 } },
  scales: {
    x: {
      grid: { display: false },
      border: { display: false },
      ticks: {
        color: TICK,
        font: { family: FONT },
        maxRotation: 0,
        autoSkip: true,
        maxTicksLimit: phone.value ? 4 : 6,
        callback(_value, index) {
          const date = series.value[index]?.date
          return date ? formatDay(date, spansYears.value) : ''
        },
      },
    },
    y: {
      grid: { color: GRID },
      border: { display: false },
      ticks: {
        color: TICK,
        font: { family: FONT },
        maxTicksLimit: 5,
        ...(props.yTicks ? { count: props.yTicks } : {}),
        callback: (value, _index, ticks) => axisLabel(Number(value), ticks),
      },
    },
  },
  plugins: {
    legend: { display: false },
    tooltip: {
      displayColors: false,
      backgroundColor: gray[900],
      padding: { top: 8, right: 12, bottom: 9, left: 12 },
      cornerRadius: 10,
      // No arrow: the crosshair already says which day, and the box sits clear of the point.
      caretSize: 0,
      caretPadding: 14,
      titleColor: gray[400],
      titleFont: { family: FONT, size: 11, weight: 500 },
      titleMarginBottom: 3,
      bodyColor: gray[0],
      bodyFont: { family: FONT, size: 14, weight: 600 },
      footerColor: gray[400],
      footerFont: { family: FONT, size: 11, weight: 400 },
      footerMarginTop: 5,
      animation: { duration: hoverMs.value, easing: 'easeOutQuart' },
      filter: (item) => series.value[item.dataIndex]?.date != null,
      callbacks: {
        title: (items) => {
          const date = series.value[items[0]?.dataIndex ?? 0]?.date
          return date ? formatDay(date, true) : ''
        },
        label: (item) => formatMoney(Number(item.raw)),
        footer: (items) => {
          const date = series.value[items[0]?.dataIndex ?? 0]?.date
          return date ? (changesByDate.value.get(date) ?? []) : []
        },
      },
    },
  },
}))

/**
 * Hairlines on the days accounts joined or left, and a crosshair at the hovered day. The
 * crosshair follows the tooltip's own position and opacity, so it glides and fades with it
 * instead of jumping from day to day.
 */
const guides: Plugin<'line'> = {
  id: 'balanceGuides',
  afterDatasetsDraw(chart: ChartJs) {
    const { ctx, chartArea, scales } = chart
    const x = scales.x
    if (!x) return
    const labels = chart.data.labels as string[]
    const line = (at: number, color: string) => {
      ctx.save()
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(Math.round(at) + 0.5, chartArea.top)
      ctx.lineTo(Math.round(at) + 0.5, chartArea.bottom)
      ctx.stroke()
      ctx.restore()
    }
    for (const date of changesByDate.value.keys()) {
      const index = labels.indexOf(date)
      if (index >= 0) line(x.getPixelForValue(index), MARKER)
    }
    const tooltip = chart.tooltip
    if (tooltip && tooltip.opacity > 0) {
      line(tooltip.caretX, `rgba(${CROSSHAIR}, ${tooltip.opacity})`)
    }
  },
}

const summary = computed(() => {
  const first = props.points[0]
  const last = props.points[props.points.length - 1]
  if (!first || !last) return props.label
  return `${props.label} went from ${formatMoney(first.value)} on ${formatDay(first.date, true)} to ${formatMoney(last.value)} on ${formatDay(last.date, true)}.`
})
</script>

<template>
  <div class="balance-chart" :style="{ height }" role="img" :aria-label="summary">
    <Chart type="line" :data="chartData" :options="chartOptions" :plugins="[guides]" />
  </div>
</template>

<style scoped>
.balance-chart {
  position: relative;
}

.balance-chart :deep(.p-chart) {
  height: 100%;
}

.balance-chart :deep(canvas) {
  width: 100% !important;
  height: 100% !important;
}
</style>
