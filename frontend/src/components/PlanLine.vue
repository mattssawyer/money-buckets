<script setup lang="ts">
import { Check, ChevronDown, Pencil } from '@lucide/vue'
import { computed, ref, useId } from 'vue'
import PlanBar from './PlanBar.vue'
import { formatDay } from '../investments/history'
import { formatMoney, formatWholeDollars } from '../money'
import { formatPlanAmount } from '../spendingPlan/money'
import type { LineProgress } from '../spendingPlan/progress'

/** One line of the plan: how much of it is spent, and on opening, what it's made of. */
const { line, color, measured } = defineProps<{
  line: LineProgress
  color: string
  /** Whether this month's spending is known; without it only what's planned is shown. */
  measured: boolean
}>()
const emit = defineEmits<{ editBuffer: [] }>()

const open = ref(false)
const detailsId = useId()
const opens = computed(() => line.items.length > 0 || line.charges.length > 0)
const done = computed(() => measured && line.state === 'DONE')
const barred = computed(() => measured && (line.state === 'PARTLY' || line.state === 'OVER'))

const PAYEES_SHOWN = 2

/** Who was paid: both of two, and the first two of more. One payment has its date too. */
const paid = computed(() => {
  const payees = [...new Set(line.charges.map((charge) => charge.payee))]
  if (line.charges.length === 1) return `${payees[0]} · ${formatDay(line.charges[0]!.date)}`
  const more = payees.length - PAYEES_SHOWN
  return payees.slice(0, PAYEES_SHOWN).join(', ') + (more > 0 ? ` and ${more} more` : '')
})

const detail = computed(() => {
  if (line.fromPaycheck) {
    const percent = line.percentOfGross == null ? '' : ` · ${line.percentOfGross}% of gross pay`
    return `From your paycheck${percent}`
  }
  if (line.charges.length) {
    return line.state === 'OVER'
      ? `${formatWholeDollars(line.spent - line.planned!)} over · ${paid.value}`
      : paid.value
  }
  return line.items.map((item) => item.name || 'Untitled').join(', ')
})
</script>

<template>
  <li class="plan-line" :class="{ 'plan-line-open': open }">
    <component
      :is="opens || line.buffer ? 'button' : 'div'"
      class="line-row"
      :class="{ 'line-button': opens || line.buffer, 'line-barless': !barred }"
      :type="opens || line.buffer ? 'button' : undefined"
      :aria-expanded="opens ? open : undefined"
      :aria-controls="opens && open ? detailsId : undefined"
      :aria-haspopup="line.buffer ? 'dialog' : undefined"
      :aria-label="
        line.buffer ? `${line.name} ${formatPlanAmount(line.planned!)}, change` : undefined
      "
      @click="line.buffer ? emit('editBuffer') : opens && (open = !open)"
    >
      <span class="line-text">
        <span class="line-name">
          {{ line.name }}
          <Pencil v-if="line.buffer" :size="14" :stroke-width="1.75" aria-hidden="true" />
          <ChevronDown
            v-if="opens"
            class="line-chevron"
            :size="14"
            :stroke-width="1.75"
            aria-hidden="true"
          />
        </span>
        <span v-if="detail" class="line-detail">
          <Check
            v-if="done"
            class="line-check"
            :size="14"
            :stroke-width="2.5"
            role="img"
            aria-label="Done"
          />
          <span class="line-detail-text">{{ detail }}</span>
        </span>
      </span>
      <PlanBar
        v-if="barred"
        class="line-bar"
        :spent="line.spent"
        :planned="line.planned!"
        :color="color"
      />
      <span class="line-amount">
        <template v-if="barred">
          {{ formatWholeDollars(line.spent) }}
          <span class="line-of">of {{ formatWholeDollars(line.planned!) }}</span>
        </template>
        <template v-else-if="line.planned === null">{{ formatWholeDollars(line.spent) }}</template>
        <span v-else :class="{ 'line-of': measured && !done }">{{
          formatPlanAmount(line.planned)
        }}</span>
      </span>
    </component>

    <div v-if="open" :id="detailsId" class="line-details">
      <template v-if="line.items.length">
        <h3 v-if="line.charges.length">Planned</h3>
        <ul>
          <li v-for="(item, index) in line.items" :key="index">
            <span>{{ item.name || 'Untitled' }}</span>
            <span class="details-amount">{{ formatPlanAmount(item.amount ?? 0) }}</span>
          </li>
        </ul>
      </template>
      <template v-if="line.charges.length">
        <h3 v-if="line.items.length">This month</h3>
        <ul>
          <li v-for="charge in line.charges" :key="charge.id">
            <span>{{ charge.payee }}</span>
            <span class="details-date">{{ formatDay(charge.date) }}</span>
            <span class="details-amount">{{ formatMoney(charge.amount) }}</span>
          </li>
        </ul>
      </template>
    </div>
  </li>
</template>

<style scoped>
.line-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 5.5rem 8rem;
  align-items: center;
  gap: 0.375rem 1rem;
  width: 100%;
  min-height: 3.25rem;
  padding: 0.375rem 0;
  color: inherit;
  font: inherit;
  text-align: left;
  background: none;
  border: 0;
}

/* The highlight reaches past the text. */
.line-button {
  width: calc(100% + 1.5rem);
  margin: 0 -0.75rem;
  padding: 0.375rem 0.75rem;
  cursor: pointer;
  border-radius: var(--app-radius-control);
  transition: background-color 120ms ease;
}

.line-button:hover,
.line-button:active {
  background: var(--app-inset);
}

.line-button:focus-visible {
  outline-offset: -2px;
}

.line-text {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
}

/* Without a bar, the text has its room too. */
.line-barless > .line-text {
  grid-column: 1 / 3;
}

.line-name {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.line-name .lucide {
  color: var(--app-text-secondary);
}

.line-chevron {
  transition:
    transform 150ms ease,
    opacity 120ms ease;
}

.plan-line-open .line-chevron {
  transform: rotate(180deg);
}

.line-detail {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.line-detail-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.line-check {
  color: var(--app-success);
}

.line-bar {
  height: 0.375rem;
}

.line-amount {
  grid-column: 3;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.line-of {
  color: var(--app-text-secondary);
  font-weight: 400;
}

.line-details {
  display: grid;
  gap: 0.375rem;
  margin: 0.125rem 0 0.75rem;
  padding-left: 0.75rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  border-left: 1px solid var(--app-divider);
}

.line-details h3 {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 500;
}

.line-details ul {
  display: grid;
  gap: 0.375rem;
  margin: 0 0 0.25rem;
  padding: 0;
  list-style: none;
}

.line-details li {
  display: flex;
  gap: 0.75rem;
}

.line-details li > :first-child {
  flex: 1;
  min-width: 0;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.details-date,
.details-amount {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.details-amount {
  min-width: 4.5rem;
  text-align: right;
}

@media (hover: hover) and (min-width: 901px) {
  /* With a mouse, rows stay plain until they're pointed at. */
  .line-chevron {
    opacity: 0;
  }

  .line-button:hover .line-chevron,
  .line-button:focus-visible .line-chevron,
  .plan-line-open .line-chevron {
    opacity: 1;
  }
}

@media (max-width: 640px) {
  /* The bar goes under the row, as wide as it. */
  .line-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .line-barless > .line-text {
    grid-column: 1;
  }

  .line-button {
    width: calc(100% + 1rem);
    margin: 0 -0.5rem;
    padding: 0.375rem 0.5rem;
  }

  .line-amount {
    grid-row: 1;
    grid-column: 2;
  }

  .line-bar {
    grid-row: 2;
    grid-column: 1 / -1;
    margin-bottom: 0.25rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .line-button,
  .line-chevron {
    transition: none;
  }
}
</style>
