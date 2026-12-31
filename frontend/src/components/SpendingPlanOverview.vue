<script setup lang="ts">
import { Pencil, RotateCcw } from '@lucide/vue'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import Button from 'primevue/button'
import { formatPlanAmount } from '../spendingPlan/money'
import {
  BUCKET_IDS,
  PLAN_COLORS,
  PLAN_TITLES,
  lineAmount,
  type BucketId,
  type PlanLineDraft,
  type Target,
} from '../spendingPlan/plan'
import { BUCKET_ICONS } from './bucketIcons'
import type { SavedPlan } from '../spendingPlan/savedPlan'

const props = defineProps<{ plan: SavedPlan }>()

const emit = defineEmits<{
  /** Edit the plan, starting at the buffer's percent. */
  editBuffer: []
  startOver: []
}>()

// Worked out by the server when the plan was loaded or saved.
const evaluation = computed(() => props.plan.evaluation)

const segments = computed(() =>
  [...BUCKET_IDS, 'guiltFree' as const].map((id) => {
    const { amount, share, target, flagged } =
      id === 'guiltFree' ? evaluation.value.guiltFree : evaluation.value.buckets[id]
    return { id, title: PLAN_TITLES[id], color: PLAN_COLORS[id], amount, share, target, flagged }
  }),
)

/** Bar widths are shares of income, or of the plan when it adds up to more than income. */
const barScale = computed(() => {
  const planned = BUCKET_IDS.reduce((sum, id) => sum + evaluation.value.buckets[id].amount, 0)
  return Math.max(evaluation.value.income ?? 0, planned)
})

const barSegments = computed(() =>
  segments.value.filter((segment) => (segment.amount ?? 0) > 0 && barScale.value > 0),
)

const barLabel = computed(() =>
  segments.value
    .filter((segment) => segment.share != null)
    .map((segment) => `${segment.title} ${segment.share}%`)
    .join(', '),
)

const savedOn = computed(() =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(new Date(props.plan.updatedAt)),
)

function targetLabel(target: Target) {
  return target.min === target.max
    ? `Target ~${target.min}%`
    : `Target ${target.min}–${target.max}%`
}

function segmentWidth(amount: number | null) {
  return `${((amount ?? 0) / barScale.value) * 100}%`
}

function hasBuffer(bucket: BucketId) {
  return bucket === 'fixedCosts' && evaluation.value.buffer > 0
}

/** Lines left blank don't belong on the overview. */
function plannedLines(lines: PlanLineDraft[]) {
  return lines.filter((line) => lineAmount(line) != null)
}
</script>

<template>
  <div class="plan-overview">
    <section class="panel summary-panel" aria-labelledby="plan-income-heading">
      <div class="income">
        <h2 id="plan-income-heading">Monthly income</h2>
        <p v-if="evaluation.income != null" class="income-amount" aria-label="Plan income">
          {{ formatPlanAmount(evaluation.income) }}
        </p>
        <p v-else class="income-missing">Add your take-home pay to see how it splits.</p>
        <p v-if="evaluation.fromPaycheck > 0 && plan.takeHome != null" class="income-detail">
          {{ formatPlanAmount(plan.takeHome) }} take-home +
          {{ formatPlanAmount(evaluation.fromPaycheck) }} from your paycheck
        </p>
      </div>

      <div
        v-if="evaluation.income != null && barSegments.length"
        class="split-bar"
        role="img"
        :aria-label="`How income splits: ${barLabel}`"
      >
        <span
          v-for="segment in barSegments"
          :key="segment.id"
          class="split-segment"
          :style="{ width: segmentWidth(segment.amount), background: segment.color }"
          :title="`${segment.title}: ${formatPlanAmount(segment.amount ?? 0)}`"
        />
      </div>

      <ul class="legend">
        <li v-for="segment in segments" :key="segment.id" class="legend-item">
          <span class="swatch" :style="{ background: segment.color }" aria-hidden="true" />
          <span class="legend-title">{{ segment.title }}</span>
          <span class="legend-amount" :aria-label="`${segment.title} amount`">
            {{ segment.amount == null ? '—' : formatPlanAmount(segment.amount) }}
          </span>
          <span class="legend-meta">
            <span
              v-if="segment.share != null"
              class="legend-share"
              :class="{ 'legend-over': segment.flagged }"
            >
              {{ segment.share }}%<template v-if="segment.flagged">
                · over {{ segment.id === 'guiltFree' ? 'income' : 'target' }}</template
              >
            </span>
            <span>{{ targetLabel(segment.target) }}</span>
          </span>
        </li>
      </ul>
    </section>

    <div class="bucket-grid">
      <section
        v-for="bucket in BUCKET_IDS"
        :key="bucket"
        class="bucket-card"
        :aria-labelledby="`overview-${bucket}-heading`"
      >
        <header class="bucket-header">
          <h2 :id="`overview-${bucket}-heading`" class="bucket-title">
            <span class="tile" :style="{ '--tile': PLAN_COLORS[bucket] }" aria-hidden="true">
              <component :is="BUCKET_ICONS[bucket]" />
            </span>
            {{ PLAN_TITLES[bucket] }}
          </h2>
          <span class="bucket-total">{{
            formatPlanAmount(evaluation.buckets[bucket].amount)
          }}</span>
        </header>

        <ul v-if="plannedLines(plan.plan[bucket]).length || hasBuffer(bucket)" class="line-list">
          <li v-for="(line, index) in plannedLines(plan.plan[bucket])" :key="index">
            <div class="line-row">
              <span class="line-name">
                {{ line.name || 'Untitled' }}
                <span v-if="line.fromPaycheck" class="paycheck-tag">
                  From paycheck<template v-if="line.percentOfGross != null">
                    · {{ line.percentOfGross }}% of gross pay</template
                  >
                </span>
              </span>
              <span class="line-amount">{{ formatPlanAmount(lineAmount(line) ?? 0) }}</span>
            </div>
            <ul v-if="line.items.length" class="item-list">
              <li v-for="(item, itemIndex) in line.items" :key="itemIndex" class="line-row">
                <span class="line-name">{{ item.name || 'Untitled' }}</span>
                <span class="line-amount">{{ formatPlanAmount(item.amount ?? 0) }}</span>
              </li>
            </ul>
          </li>
          <li v-if="hasBuffer(bucket)" class="buffer-line">
            <button
              type="button"
              class="line-row buffer-button hit-area"
              aria-haspopup="dialog"
              :aria-label="`Miscellaneous buffer (${plan.bufferPercent}%) ${formatPlanAmount(evaluation.buffer)}, change`"
              @click="emit('editBuffer')"
            >
              <span class="line-name">
                Miscellaneous buffer ({{ plan.bufferPercent }}%)
                <Pencil :size="14" :stroke-width="1.75" aria-hidden="true" />
              </span>
              <span class="line-amount">{{ formatPlanAmount(evaluation.buffer) }}</span>
            </button>
          </li>
        </ul>
        <p v-else class="bucket-empty">Nothing planned yet.</p>
      </section>
    </div>

    <footer class="overview-footer">
      <p class="saved-on">
        Saved {{ savedOn }} ·
        <RouterLink to="/accounts" class="accounts-link hit-area">Tracked accounts</RouterLink>
      </p>
      <Button label="Start over" severity="secondary" size="small" text @click="emit('startOver')">
        <template #icon>
          <RotateCcw :size="14" :stroke-width="1.75" aria-hidden="true" />
        </template>
      </Button>
    </footer>
  </div>
</template>

<style scoped>
.plan-overview {
  display: grid;
  gap: 1.25rem;
}

.overview-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0 1.25rem;
}

.overview-footer .p-button {
  flex: none;
  margin-right: -0.5rem;
}

.saved-on {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.accounts-link {
  color: inherit;
}

.accounts-link:hover {
  color: var(--app-text);
}

.summary-panel {
  display: grid;
  gap: 1.25rem;
  padding: 1.125rem 1.25rem 1.25rem;
}

h2 {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.income h2 {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
  letter-spacing: 0;
}

.income-amount {
  margin: 0.25rem 0 0;
  font-size: var(--text-2xl);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.income-missing,
.income-detail {
  margin: 0.25rem 0 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.split-bar {
  display: flex;
  gap: 2px;
  height: 0.75rem;
  overflow: hidden;
  border-radius: calc(var(--app-radius-chip) / 2);
}

.split-segment {
  min-width: 2px;
}

.legend {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.legend-item {
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: 0.5rem;
  row-gap: 0.25rem;
  align-items: center;
}

.swatch {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}

.legend-title {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.legend-amount,
.legend-meta {
  grid-column: 2;
}

.legend-amount {
  font-size: var(--text-lg);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.legend-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 0.5rem;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.legend-share {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.legend-over {
  color: var(--app-text);
}

.bucket-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  gap: 2rem 1.25rem;
  align-items: start;
  margin-top: 0.75rem;
}

.bucket-card {
  display: grid;
  align-content: start;
  gap: 0.75rem;
  /* On the page rather than in a card, with its text in line with the card's above. */
  padding: 0 1.25rem;
}

.bucket-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 0.625rem;
  border-bottom: 1px solid var(--app-divider);
}

.bucket-title {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}

.bucket-total {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.line-list,
.item-list {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.item-list {
  gap: 0.25rem;
  margin: 0.25rem 0 0.25rem 0.75rem;
  padding-left: 0.75rem;
  border-left: 1px solid var(--app-divider);
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.line-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}

.line-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.line-amount {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.paycheck-tag {
  margin-left: 0.25rem;
  padding: 0.125rem 0.375rem;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: calc(var(--app-radius-chip) / 2);
  font-size: var(--text-2xs);
  white-space: nowrap;
}

.buffer-line {
  padding-top: 0.5rem;
  border-top: 1px dashed var(--app-divider);
}

.buffer-button {
  width: 100%;
  padding: 0;
  color: var(--app-text-secondary);
  font: inherit;
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}

.buffer-button .line-name {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.buffer-button:hover,
.buffer-button:focus-visible {
  color: var(--app-text);
}

.bucket-empty {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
}

@media (max-width: 640px) {
  /* Two by two, so the bucket cards start nearer the top. */
  .legend {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem 0.75rem;
  }
}

@media (max-width: 640px) {
  /* Lists run the width of the page, as everywhere on phones. */
  .bucket-card,
  .overview-footer {
    padding: 0;
  }
}
</style>
