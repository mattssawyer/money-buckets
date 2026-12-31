<script setup lang="ts">
import { ChevronDown, RotateCcw } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, useTemplateRef } from 'vue'
import { RouterLink } from 'vue-router'
import Button from 'primevue/button'
import PlanBar from './PlanBar.vue'
import PlanLine from './PlanLine.vue'
import { BUCKET_ICONS } from './bucketIcons'
import type { SpendingByBucket, TransactionType } from '../api/PlaidService'
import { formatWholeDollars } from '../money'
import { formatPlanAmount } from '../spendingPlan/money'
import { PLAN_COLORS, PLAN_TITLES, type Target } from '../spendingPlan/plan'
import {
  PART_BUCKETS,
  PLAN_PARTS,
  daysLeftInMonth,
  partProgress,
  planLeft,
  type LineProgress,
  type PartProgress,
  type PlanPart,
} from '../spendingPlan/progress'
import type { SavedPlan } from '../spendingPlan/savedPlan'
import { periodName } from '../spending/period'
import { TAB_BAR_QUERY, useMediaQuery } from '../useMediaQuery'

/** The plan against what's gone out this month: what's left overall, in each bucket and on each line. */
const { plan, spending = undefined } = defineProps<{
  plan: SavedPlan
  /** This month's spending; without it only what's planned is shown. */
  spending?: SpendingByBucket
  /** This month's spending couldn't be loaded, or what's shown couldn't be updated. */
  spendingFailed?: boolean
}>()

const emit = defineEmits<{
  /** Edit the plan, starting at the buffer's percent. */
  editBuffer: []
  startOver: []
  retrySpending: []
  /** List everything in one bucket. */
  openTransactions: [type: TransactionType]
}>()

/** Two columns of buckets where they fit, and otherwise one in the order of the summary. */
const oneColumn = useMediaQuery(TAB_BAR_QUERY)
const columns = computed<readonly (readonly PlanPart[])[]>(() =>
  oneColumn.value
    ? [PLAN_PARTS]
    : [
        ['fixedCosts', 'investments'],
        ['guiltFree', 'savings'],
      ],
)

const today = new Date()
const month = periodName('THIS_MONTH', today)

// Worked out by the server when the plan was loaded or saved.
const evaluation = computed(() => plan.evaluation)

const parts = computed(
  () =>
    Object.fromEntries(PLAN_PARTS.map((id) => [id, partProgress(plan, spending, id)])) as Record<
      PlanPart,
      PartProgress
    >,
)

const left = computed(() => (spending ? planLeft(plan, spending) : null))
const over = computed(() => left.value !== null && Math.round(left.value) < 0)

const timeLeft = computed(() => {
  const days = daysLeftInMonth(today)
  if (days === 0) return 'last day of the month'
  return `${days} ${days === 1 ? 'day' : 'days'} to go`
})

const unsorted = computed(
  () => spending?.buckets.find((entry) => entry.bucket === 'UNSORTED')?.amount ?? 0,
)

const shares = computed(() =>
  PLAN_PARTS.map((id) => {
    const { share, target, flagged } =
      id === 'guiltFree' ? evaluation.value.guiltFree : evaluation.value.buckets[id]
    return { id, title: PLAN_TITLES[id], color: PLAN_COLORS[id], share, target, flagged }
  }),
)

const savedOn = computed(() =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(new Date(plan.updatedAt)),
)

/** What's left of a bucket, in words. */
function standing(id: PlanPart): string {
  const { planned, spent, left: remaining } = parts.value[id]
  if (planned === null || planned <= 0) {
    return spending && Math.round(spent) > 0
      ? `${formatWholeDollars(spent)} out`
      : 'Nothing planned'
  }
  if (!spending) return formatPlanAmount(planned)
  const rounded = Math.round(remaining!)
  if (rounded < 0) return `${formatWholeDollars(-rounded)} over`
  // Money to put away rather than to spend, so reaching the amount is the goal.
  if (rounded === 0 && (id === 'savings' || id === 'investments')) return 'All set'
  return `${formatWholeDollars(rounded)} left`
}

/** Buckets whose lines with nothing on them yet are unfolded. */
const unfolded = ref(new Set<PlanPart>())

function toggleQuiet(id: PlanPart) {
  if (!unfolded.value.delete(id)) unfolded.value.add(id)
}

/**
 * Lines with nothing on them yet fold into one row, once something has happened in the bucket. At
 * the start of a month, when it's all of them, the plan is listed in full.
 */
const sections = computed(() =>
  columns.value.map((column) =>
    column.map((id) => {
      const { lines } = parts.value[id]
      const quiet = spending ? lines.filter((line) => line.state === 'NONE') : []
      const folds = quiet.length > 1 && quiet.length < lines.length
      return {
        id,
        lines: folds ? lines.filter((line) => line.state !== 'NONE') : lines,
        quiet: folds ? quiet : [],
      }
    }),
  ),
)

const root = useTemplateRef<HTMLElement>('root')
/** The bucket a link just asked for, picked out for a moment so it's found at a glance. */
const pointedAt = ref<PlanPart>()
const POINT_AT_MS = 1200
let pointing: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(pointing))

/** Brings a bucket's lines into view and moves focus to its heading. */
function showBucket(id: PlanPart) {
  const heading = root.value?.querySelector<HTMLElement>(`#overview-${id}-heading`)
  if (!heading) return
  const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  heading.focus({ preventScroll: true })
  heading.closest('section')?.scrollIntoView?.({
    block: 'nearest',
    behavior: smooth ? 'smooth' : 'auto',
  })
  pointedAt.value = id
  clearTimeout(pointing)
  pointing = setTimeout(() => (pointedAt.value = undefined), POINT_AT_MS)
}
defineExpose({ showBucket })

function quietNames(lines: LineProgress[]) {
  return lines.map((line) => (line.buffer ? 'Buffer' : line.name)).join(', ')
}

function quietTotal(lines: LineProgress[]) {
  return formatWholeDollars(lines.reduce((sum, line) => sum + (line.planned ?? 0), 0))
}

function emptyNote(id: PlanPart) {
  if (id !== 'guiltFree') return 'Nothing planned yet.'
  return spending ? 'Nothing spent yet.' : 'What you spend freely is listed here.'
}

function targetLabel(target: Target) {
  return target.min === target.max
    ? `Target ~${target.min}%`
    : `Target ${target.min}–${target.max}%`
}
</script>

<template>
  <div ref="root" class="plan-overview">
    <section class="panel summary-panel" aria-labelledby="plan-left-heading">
      <div class="headline">
        <h2 id="plan-left-heading" class="card-label">
          {{ left === null ? 'Your' : over ? 'Over your' : 'Left in your' }} plan for {{ month }}
        </h2>
        <p v-if="left !== null && spending" class="headline-amount">
          {{ formatWholeDollars(Math.abs(left)) }}
        </p>
        <p v-if="plan.takeHome === null" class="headline-detail">
          Add your take-home pay to see what’s left.
        </p>
        <p v-else-if="spending" class="headline-detail">
          {{ formatWholeDollars(spending.total) }} of
          {{ formatWholeDollars(plan.takeHome) }} take-home · {{ timeLeft }}
        </p>
        <p v-if="Math.round(unsorted) > 0" class="headline-detail">
          {{ formatWholeDollars(unsorted) }} is still being sorted, so this may change.
        </p>
        <div v-if="spendingFailed" class="headline-failed" role="status">
          <span>{{
            spending
              ? 'We couldn’t update this month’s spending.'
              : 'We couldn’t load this month’s spending, so only your plan is shown.'
          }}</span>
          <Button
            label="Try again"
            severity="secondary"
            size="small"
            text
            @click="emit('retrySpending')"
          />
        </div>
      </div>

      <ul class="meters">
        <li v-for="id in PLAN_PARTS" :key="id" class="meter" :aria-label="PLAN_TITLES[id]">
          <span class="meter-title">
            <span class="tile" :style="{ '--tile': PLAN_COLORS[id] }" aria-hidden="true">
              <component :is="BUCKET_ICONS[id]" />
            </span>
            {{ PLAN_TITLES[id].replace(' spending', '') }}
          </span>
          <span class="meter-standing">{{ standing(id) }}</span>
          <template v-if="spending && (parts[id].planned ?? 0) > 0">
            <PlanBar
              :spent="parts[id].spent"
              :planned="parts[id].planned!"
              :color="PLAN_COLORS[id]"
            />
            <span class="meter-detail">
              {{ formatWholeDollars(parts[id].spent) }} of
              {{ formatWholeDollars(parts[id].planned!) }}
            </span>
          </template>
        </li>
      </ul>
    </section>

    <div class="bucket-columns">
      <div v-for="(column, index) in sections" :key="index" class="bucket-column">
        <section
          v-for="section in column"
          :key="section.id"
          class="bucket-section"
          :class="{ 'bucket-pointed-at': pointedAt === section.id }"
          :aria-labelledby="`overview-${section.id}-heading`"
        >
          <header class="bucket-header">
            <h2 :id="`overview-${section.id}-heading`" class="bucket-title" tabindex="-1">
              <span class="tile" :style="{ '--tile': PLAN_COLORS[section.id] }" aria-hidden="true">
                <component :is="BUCKET_ICONS[section.id]" />
              </span>
              {{ PLAN_TITLES[section.id] }}
            </h2>
            <Button
              label="See transactions"
              :aria-label="`See transactions: ${PLAN_TITLES[section.id]}`"
              severity="secondary"
              size="small"
              text
              aria-haspopup="dialog"
              @click="emit('openTransactions', PART_BUCKETS[section.id])"
            />
          </header>

          <ul v-if="section.lines.length" class="line-list">
            <PlanLine
              v-for="line in section.lines"
              :key="line.key"
              :line="line"
              :color="PLAN_COLORS[section.id]"
              :measured="spending !== undefined"
              @edit-buffer="emit('editBuffer')"
            />
            <li v-if="section.quiet.length">
              <button
                type="button"
                class="quiet-toggle"
                :aria-expanded="unfolded.has(section.id)"
                @click="toggleQuiet(section.id)"
              >
                <span class="quiet-text">
                  <span class="quiet-title">
                    {{ section.quiet.length }} more, nothing yet
                    <ChevronDown
                      class="quiet-chevron"
                      :size="14"
                      :stroke-width="1.75"
                      aria-hidden="true"
                    />
                  </span>
                  <span v-if="!unfolded.has(section.id)" class="quiet-names">{{
                    quietNames(section.quiet)
                  }}</span>
                </span>
                <span class="quiet-total">{{ quietTotal(section.quiet) }}</span>
              </button>
            </li>
            <template v-if="unfolded.has(section.id)">
              <PlanLine
                v-for="line in section.quiet"
                :key="line.key"
                :line="line"
                :color="PLAN_COLORS[section.id]"
                measured
                @edit-buffer="emit('editBuffer')"
              />
            </template>
          </ul>
          <p v-else class="bucket-empty">{{ emptyNote(section.id) }}</p>
        </section>
      </div>
    </div>

    <footer class="overview-footer">
      <div class="footer-row">
        <p v-if="evaluation.income != null">
          <strong aria-label="Plan income">{{ formatPlanAmount(evaluation.income) }}</strong> a
          month
          <template v-if="evaluation.fromPaycheck > 0 && plan.takeHome != null">
            · {{ formatPlanAmount(plan.takeHome) }} take-home +
            {{ formatPlanAmount(evaluation.fromPaycheck) }} from your paycheck
          </template>
        </p>
        <div class="footer-actions">
          <span>
            Saved {{ savedOn }} ·
            <RouterLink to="/accounts" class="accounts-link hit-area">Tracked accounts</RouterLink>
          </span>
          <Button
            label="Start over"
            severity="secondary"
            size="small"
            text
            @click="emit('startOver')"
          >
            <template #icon>
              <RotateCcw :size="14" :stroke-width="1.75" aria-hidden="true" />
            </template>
          </Button>
        </div>
      </div>
      <ul v-if="evaluation.income != null" class="shares" aria-label="How your income splits">
        <li v-for="part in shares" :key="part.id">
          <span class="swatch" :style="{ background: part.color }" aria-hidden="true" />
          <strong>{{ part.title }} {{ part.share ?? 0 }}%</strong>
          <strong v-if="part.flagged">
            · over {{ part.id === 'guiltFree' ? 'income' : 'target' }}</strong
          >
          <span>{{ targetLabel(part.target) }}</span>
        </li>
      </ul>
    </footer>
  </div>
</template>

<style scoped>
.plan-overview {
  display: grid;
  gap: 2rem;
}

.summary-panel {
  display: grid;
  gap: 1.25rem;
  padding: 1.125rem 1.25rem 1.25rem;
}

h2 {
  margin: 0;
}

.headline-amount {
  margin: 0.375rem 0 0;
  font-size: var(--text-4xl);
  font-weight: 600;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}

.headline-detail,
.headline-failed {
  margin: 0.25rem 0 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.headline-failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 0.5rem;
}

/* Its label lines up with the text when it wraps under it. */
.headline-failed .p-button {
  margin-left: -0.625rem;
}

.meters {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1.75rem;
  margin: 0;
  padding: 1.25rem 0 0;
  list-style: none;
  border-top: 1px solid var(--app-divider);
}

.meter {
  display: grid;
  align-content: start;
  gap: 0.5rem;
  min-width: 0;
}

.meter-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 500;
}

.meter-standing {
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.meter-detail {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.bucket-columns {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  gap: 2rem 2.5rem;
  align-items: start;
  /* On the page rather than in a card, with its text in line with the card's above. */
  padding: 0 1.25rem;
}

.bucket-column {
  display: grid;
  gap: 2rem;
  min-width: 0;
}

.bucket-section {
  scroll-margin: 1.5rem;
  transition:
    background-color 500ms ease,
    box-shadow 500ms ease;
  border-radius: var(--app-radius-control);
}

/* The highlight reaches past the text, as on the rows. */
.bucket-pointed-at {
  background: var(--app-inset);
  box-shadow: 0 0 0 0.75rem var(--app-inset);
}

.bucket-title:focus {
  outline: none;
}

.bucket-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: var(--app-control-height-sm);
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--app-divider);
}

.bucket-header .p-button {
  flex: none;
  margin-right: -0.625rem;
}

.bucket-title {
  display: inline-flex;
  align-items: center;
  gap: 0.625rem;
  font-size: var(--text-md);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.line-list {
  margin: 0.25rem 0 0;
  padding: 0;
  list-style: none;
}

.quiet-toggle {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 1rem;
  width: calc(100% + 1.5rem);
  min-height: 3.25rem;
  margin: 0 -0.75rem;
  padding: 0.375rem 0.75rem;
  color: var(--app-text-secondary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-control);
  transition: background-color 120ms ease;
}

.quiet-toggle:hover,
.quiet-toggle:active {
  background: var(--app-inset);
}

.quiet-toggle:focus-visible {
  outline-offset: -2px;
}

.quiet-text {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
}

.quiet-title {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.quiet-names {
  overflow: hidden;
  font-size: var(--text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quiet-chevron {
  transition: transform 150ms ease;
}

[aria-expanded='true'] .quiet-chevron {
  transform: rotate(180deg);
}

.quiet-total {
  font-variant-numeric: tabular-nums;
}

.bucket-empty {
  margin: 0.75rem 0 0;
  color: var(--app-text-secondary);
}

.overview-footer {
  display: grid;
  gap: 0.75rem;
  margin: 0 1.25rem;
  padding-top: 1rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  border-top: 1px solid var(--app-divider);
}

.overview-footer p {
  margin: 0;
}

.overview-footer strong {
  color: var(--app-text);
  font-weight: 550;
}

.footer-row,
.footer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 1rem;
}

.footer-actions {
  gap: 0.25rem 0.5rem;
}

.footer-actions .p-button {
  margin-right: -0.625rem;
}

.accounts-link {
  color: inherit;
}

.accounts-link:hover {
  color: var(--app-text);
}

.shares {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem 1.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.shares li {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.swatch {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}

@media (max-width: 900px) {
  .meters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.5rem 1.25rem;
  }

  .bucket-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  /* Lists run the width of the page, as everywhere on phones. */
  .bucket-columns {
    padding: 0;
  }

  /* The button's own padding is space enough beside a long name. */
  .bucket-header {
    gap: 0;
  }

  .overview-footer {
    margin: 0;
  }

  .meter-standing {
    font-size: var(--text-lg);
  }

  .footer-actions {
    width: 100%;
  }

  .shares {
    display: grid;
  }

  .quiet-toggle {
    width: calc(100% + 1rem);
    margin: 0 -0.5rem;
    padding: 0.375rem 0.5rem;
  }
}

@media (max-width: 360px) {
  /* On a line of its own, in line with the text above it. */
  .footer-actions .p-button {
    margin-left: -0.625rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bucket-section,
  .quiet-toggle,
  .quiet-chevron {
    transition: none;
  }
}
</style>
