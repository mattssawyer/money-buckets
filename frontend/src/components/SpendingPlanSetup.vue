<script lang="ts">
/** How long typing has to stop before the totals are worked out again. */
export const EVALUATE_AFTER_MS = 400
</script>

<script setup lang="ts">
import { ChevronDown, ChevronRight, CircleMinus, Plus, Repeat, X } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Skeleton from 'primevue/skeleton'
import {
  evaluateSpendingPlan,
  getLineDefaults,
  getPlanSuggestions,
  saveSpendingPlan,
  type PlanSuggestionsResponse,
  type RecurringPayment,
} from '../api/SpendingPlanService'
import { recurringChanges } from '../spendingPlan/fromRecurring'
import { formatPlanAmount, parseAmount, roundCents } from '../spendingPlan/money'
import {
  DEFAULT_BUFFER_PERCENT,
  PLAN_TITLES,
  defaultPlan,
  lineAmount,
  type BucketId,
  type PlanEvaluation,
  type PlanDraft,
  type PlanItemDraft,
  type PlanLineDraft,
} from '../spendingPlan/plan'
import {
  BUCKET_IDS,
  fromEvaluation,
  fromLines,
  fromSaved,
  toSaveRequest,
  type SavedPlan,
} from '../spendingPlan/savedPlan'
import { currentMonth } from '../spendingPlan/spendingHistory'
import InfoTip from './InfoTip.vue'
import RecurringDialog from './RecurringDialog.vue'
import SpendingExplorer from './SpendingExplorer.vue'

const props = defineProps<{
  /** Edit this saved plan. Without it, the dialog runs a new setup from the tracked accounts' bills. */
  saved?: SavedPlan
  /** A new setup will replace an existing saved plan. */
  replacing?: boolean
  /** Start on the buffer's percent, for changing just that. */
  focusBuffer?: boolean
}>()

const emit = defineEmits<{
  saved: [plan: SavedPlan]
  /** Whether the user has changes here that aren't saved. */
  unsaved: [unsaved: boolean]
}>()

interface PlanItem extends PlanItemDraft {
  id: string
}

interface PlanRow extends PlanLineDraft {
  id: string
  items: PlanItem[]
}

type PlanRows = Record<BucketId, PlanRow[]>

interface Bucket {
  id: BucketId
  title: string
  /** What one line in this bucket is called, for placeholders and labels. */
  lineNoun: string
  addLabel: string
  /** Whether lines can be marked as taken out of the paycheck. */
  paycheckOption?: boolean
  /** Whether the bucket gets the spreadsheet's miscellaneous buffer on top of its lines. */
  buffer?: boolean
}

const BUCKETS: Bucket[] = [
  {
    id: 'fixedCosts',
    title: PLAN_TITLES.fixedCosts,
    lineNoun: 'Cost',
    addLabel: 'Add a cost',
    buffer: true,
  },
  {
    id: 'investments',
    title: PLAN_TITLES.investments,
    lineNoun: 'Investment',
    addLabel: 'Add an investment',
    paycheckOption: true,
  },
  {
    id: 'savings',
    title: PLAN_TITLES.savings,
    lineNoun: 'Savings goal',
    addLabel: 'Add a savings goal',
  },
]

const editing = props.saved != null
const loadingEstimates = ref(!editing)
// A saved plan shows at once, but saving it or breaking a line down waits for the defaults: a
// blank line would otherwise be saved, or carried into its first item, as nothing.
const loadingDefaults = ref(editing)
const takeHome = ref<number | null>(null)
// What paycheck lines set as a percent are a percent of.
const grossPay = ref<number | null>(null)
const bufferPercent = ref<number | null>(DEFAULT_BUFFER_PERCENT)
const plan = ref<PlanRows>({ fixedCosts: [], investments: [], savings: [] })
const expandedRows = ref(new Set<string>())
const saving = ref(false)
const saveError = ref('')
// Where there's no room for the plan and the user's spending side by side, one shows at a time.
const showSpending = ref(false)
// Payments Jev thinks repeat that the user hasn't confirmed or dismissed, so they aren't filled in.
const unansweredCandidates = ref(0)
// Recurring bills Jev put on no line, or hasn't judged yet, for the user to place or skip.
const unplaced = ref<RecurringPayment[]>([])
const unplacedCount = computed(() => (loadingEstimates.value ? 0 : unplaced.value.length))
// The bills on no line stay folded away until the user asks to place them.
const showUnplaced = ref(false)
const recurringVisible = ref(false)
const recurringStartOn = ref<'recurring' | 'possible'>('recurring')
// The suggestions the plan was last brought up to date with, so answers given in the recurring
// dialog can be told apart from bills the user skipped or took off a line.
let recurringBefore: Promise<PlanSuggestionsResponse | null> | null = null

// What the user spends in a month on each line, by its name, for blank lines' default amounts.
const lineDefaults = ref(new Map<string, number>())

/**
 * The plan as it will be saved: a line the user left blank counts at its default amount, if it
 * has one.
 */
const filledPlan = computed<PlanDraft>(() => ({
  fixedCosts: plan.value.fixedCosts.map(filled),
  investments: plan.value.investments.map(filled),
  savings: plan.value.savings.map(filled),
}))

/** The plan as the server would be sent it on save; what the totals are worked out from. */
const planRequest = computed(() =>
  toSaveRequest(null, takeHome.value, grossPay.value, bufferPercent.value ?? 0, filledPlan.value),
)

// The server works out the totals. Until it answers, the last answer stays on screen; a saved
// plan starts with the one it was loaded with.
const evaluation = ref<PlanEvaluation | undefined>(props.saved?.evaluation)
const evaluationFailed = ref(false)
const guiltFree = computed(() => evaluation.value?.guiltFree)
let evaluating = false
let evaluateAgain = false
let evaluateTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false
onUnmounted(() => {
  disposed = true
  clearTimeout(evaluateTimer)
})

/** Waits until typing stops, so a burst of keystrokes asks the server once. */
function evaluateSoon() {
  clearTimeout(evaluateTimer)
  evaluateTimer = setTimeout(() => void evaluate(), EVALUATE_AFTER_MS)
}

/**
 * Asks the server for the totals, one request at a time. Changes made while one is out are
 * sent together once it answers, so the last answer shown is always for the latest plan.
 */
async function evaluate() {
  if (evaluating) {
    evaluateAgain = true
    return
  }
  evaluating = true
  try {
    do {
      evaluateAgain = false
      try {
        const answer = await evaluateSpendingPlan(planRequest.value)
        if (disposed || evaluateAgain) continue
        evaluation.value = fromEvaluation(answer)
        evaluationFailed.value = false
      } catch {
        if (!disposed && !evaluateAgain) evaluationFailed.value = true
      }
    } while (evaluateAgain && !disposed)
  } finally {
    evaluating = false
  }
}

if (props.saved) {
  takeHome.value = props.saved.takeHome
  grossPay.value = props.saved.grossPay
  bufferPercent.value = props.saved.bufferPercent
  setPlan(props.saved.plan)
}

watch(planRequest, evaluateSoon)

/** What the user entered, without the defaults that fill in blank lines. */
const entered = computed(() =>
  JSON.stringify([takeHome.value, grossPay.value, bufferPercent.value, plan.value]),
)
// A new plan starts from the suggestions, once they've loaded.
const startedFrom = ref(editing ? entered.value : undefined)
watch(loadingEstimates, (loading) => {
  if (!loading) startedFrom.value ??= entered.value
})
watch(
  () => startedFrom.value !== undefined && entered.value !== startedFrom.value,
  (unsaved) => emit('unsaved', unsaved),
)
// A new plan has no totals yet, so its first ones are asked for straight away.
if (!props.saved) void evaluate()

onMounted(async () => {
  // A saved plan keeps its own amounts; only its blank lines get defaults.
  if (!editing) return loadEstimates()
  try {
    await loadDefaults()
  } finally {
    loadingDefaults.value = false
  }
})

async function save() {
  saving.value = true
  saveError.value = ''
  try {
    // The plan follows whichever accounts are tracked, so it isn't tied to one.
    const saved = await saveSpendingPlan(
      toSaveRequest(
        null,
        takeHome.value,
        grossPay.value,
        bufferPercent.value ?? 0,
        filledPlan.value,
      ),
    )
    emit('saved', fromSaved(saved))
  } catch {
    saveError.value = 'We couldn’t save your plan. Try again.'
  } finally {
    saving.value = false
  }
}

/**
 * Fills in the server's suggestions from the recurring payments in every tracked account:
 * Plaid's, and the ones the user confirmed. Lines with no recurring bill default to what the
 * user spends on them, when that can be loaded.
 */
async function loadEstimates() {
  loadingEstimates.value = true
  try {
    const loading = loadSuggestions()
    recurringBefore = loading.catch(() => null)
    const [suggestions] = await Promise.all([loading, loadDefaults()])
    takeHome.value = suggestions.take_home
    setPlan(fromLines(suggestions.lines))
    unplaced.value = suggestions.unplaced
  } catch {
    takeHome.value = null
    setPlan(defaultPlan())
  } finally {
    loadingEstimates.value = false
  }
}

/**
 * What the plan starts from, worked out by the server from the recurring payments. Every bill on
 * no line is asked for, even ones on the saved plan: whether one still needs placing depends on
 * the plan being edited, which may have taken it off since.
 */
async function loadSuggestions() {
  const suggestions = await getPlanSuggestions(true)
  unansweredCandidates.value = suggestions.suggested_candidates
  return suggestions
}

function openRecurring(startOn: 'recurring' | 'possible') {
  // A saved plan didn't load the recurring payments, so what they were before any answers is
  // loaded now.
  recurringBefore ??= loadSuggestions().catch(() => null)
  recurringStartOn.value = startOn
  recurringVisible.value = true
}

/**
 * Brings the plan up to date with what the user answered in the recurring dialog, keeping
 * their own edits: a payment that now repeats goes on its line, or on the list to place, and
 * one that doesn't comes off. Take-home pay follows only if the user left the estimate as it was.
 */
async function onRecurringChanged() {
  const before = await recurringBefore
  let after: PlanSuggestionsResponse
  try {
    after = await loadSuggestions()
  } catch {
    return
  }
  recurringBefore = Promise.resolve(after)
  if (!before) return

  const changes = recurringChanges(before.recurring, after.recurring)
  const rows = BUCKETS.flatMap((bucket) => plan.value[bucket.id])
  for (const row of rows) {
    const hadItems = row.items.length > 0
    row.items = row.items.filter((item) => !item.streamId || !changes.removed.has(item.streamId))
    // With its last bill gone, a line falls back to what the user usually spends on it.
    if (hadItems && row.items.length === 0) row.amount = null
    for (const item of row.items) {
      const amount = item.streamId ? changes.amounts.get(item.streamId) : undefined
      // An amount the user typed over stays.
      if (amount && item.amount === amount.from) item.amount = amount.to
    }
  }
  unplaced.value = unplaced.value.filter((bill) => !changes.removed.has(bill.stream_id))

  const onPlan = new Set(rows.flatMap((row) => row.items.map((item) => item.streamId)))
  for (const bill of changes.added) {
    if (onPlan.has(bill.stream_id)) continue
    if (!bill.is_inflow && bill.plan_bucket && bill.plan_line) {
      addBill(BUCKET_IDS[bill.plan_bucket], bill.plan_line, bill)
    } else if (
      after.unplaced.some((other) => other.stream_id === bill.stream_id) &&
      // An earlier answer's catch-up, still on its way when this one started, may have listed it.
      !unplaced.value.some((other) => other.stream_id === bill.stream_id)
    ) {
      unplaced.value.push(bill)
    }
  }

  if (takeHome.value === before.take_home) takeHome.value = after.take_home
}

/** Adds a bill to the named line, adding the line if the plan doesn't have it. */
function addBill(bucket: BucketId, lineName: string, bill: RecurringPayment) {
  let row = plan.value[bucket].find((candidate) => candidate.name === lineName)
  if (!row) {
    row = toRow({ name: lineName, amount: null, items: [], fromPaycheck: false })
    plan.value[bucket].push(row)
  }
  addToRow(row, bill)
}

/** What the user usually spends on each line; without it, blank lines simply stay blank. */
async function loadDefaults() {
  try {
    lineDefaults.value = await getLineDefaults(currentMonth())
  } catch {
    lineDefaults.value = new Map()
  }
}

function setPlan(draft: PlanDraft) {
  plan.value = {
    fixedCosts: draft.fixedCosts.map(toRow),
    investments: draft.investments.map(toRow),
    savings: draft.savings.map(toRow),
  }
  expandedRows.value.clear()
}

/**
 * What a blank line counts as: the user's average monthly spending on it. A line broken down
 * into items is their sum instead.
 */
function defaultAmount(row: PlanRow): number | null {
  if (row.items.length > 0) return null
  return lineDefaults.value.get(row.name) ?? null
}

/** A line set as a percent of gross pay, in dollars; null until both are known. */
function percentAmount(row: PlanRow): number | null {
  if (row.percentOfGross == null || !grossPay.value) return null
  return roundCents((grossPay.value * row.percentOfGross) / 100)
}

/**
 * A percent line keeps the last amount its percent came to, so clearing gross pay doesn't lose
 * it: without gross pay it's saved in dollars at that amount.
 */
function rememberPercentAmounts() {
  for (const row of plan.value.investments) {
    const amount = percentAmount(row)
    if (amount != null) row.amount = amount
  }
}

function filled(row: PlanRow): PlanLineDraft {
  if (row.percentOfGross != null) {
    const amount = percentAmount(row)
    return amount == null
      ? { ...row, amount: row.amount, percentOfGross: null }
      : { ...row, amount }
  }
  return { ...row, amount: row.amount ?? defaultAmount(row) }
}

function toRow(draft: PlanLineDraft): PlanRow {
  return {
    id: crypto.randomUUID(),
    name: draft.name,
    amount: draft.amount,
    items: draft.items.map(toItem),
    fromPaycheck: draft.fromPaycheck,
    percentOfGross: draft.percentOfGross ?? null,
  }
}

function toItem(draft: PlanItemDraft): PlanItem {
  return {
    id: crypto.randomUUID(),
    name: draft.name,
    amount: draft.amount,
    streamId: draft.streamId,
  }
}

function onTakeHomeInput(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  takeHome.value = parseAmount(target.value)
}

function onGrossPayInput(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  grossPay.value = parseAmount(target.value)
  rememberPercentAmounts()
}

/** Only a paycheck line that isn't broken down can be a percent of gross pay. */
function canUsePercent(bucket: Bucket, row: PlanRow) {
  return bucket.paycheckOption && row.fromPaycheck && row.items.length === 0
}

/** A percent needs gross pay to be a percent of, so it can't be set until that's filled in. */
const hasGrossPay = computed(() => (grossPay.value ?? 0) > 0)

/**
 * Switches a line between dollars and a percent of gross pay, carrying its amount across so the
 * line keeps its total.
 */
function setPercent(row: PlanRow, percent: boolean) {
  if (percent === (row.percentOfGross != null)) return
  if (percent) {
    if (!grossPay.value) return
    const amount = row.amount ?? defaultAmount(row)
    const equivalent = amount != null ? (amount / grossPay.value) * 100 : 0
    // Keep dollars if this amount cannot round-trip through a valid percentage.
    if (
      equivalent > 100 ||
      (amount != null && roundCents((grossPay.value * equivalent) / 100) !== amount)
    )
      return
    row.percentOfGross = equivalent
    row.amount = amount
  } else {
    row.amount = percentAmount(row) ?? row.amount
    row.percentOfGross = null
  }
}

function onPercentInput(row: PlanRow, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  const percent = parseAmount(target.value)
  if (percent != null && percent > 100) {
    row.percentOfGross = 100
    target.value = '100'
    rememberPercentAmounts()
    return
  }
  // A cleared percent stays a percent line, at nothing, rather than turning back into dollars.
  row.percentOfGross = percent ?? 0
  rememberPercentAmounts()
}

function onNameInput(entry: PlanRow | PlanItem, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  entry.name = target.value
}

function onAmountInput(entry: PlanRow | PlanItem, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  entry.amount = parseAmount(target.value)
}

function addLine(bucket: BucketId) {
  plan.value[bucket].push(toRow({ name: '', amount: null, items: [], fromPaycheck: false }))
}

function removeLine(bucket: BucketId, id: string) {
  plan.value[bucket] = plan.value[bucket].filter((row) => row.id !== id)
  expandedRows.value.delete(id)
}

function toggleBreakdown(id: string) {
  if (!expandedRows.value.delete(id)) expandedRows.value.add(id)
}

function addItem(row: PlanRow) {
  // The line's amount, typed or default, becomes the first item so breaking a line down never
  // changes its total. A line set as a percent carries its amount in dollars.
  const amount =
    row.percentOfGross != null
      ? (percentAmount(row) ?? row.amount)
      : (row.amount ?? defaultAmount(row))
  row.percentOfGross = null
  const carried = row.items.length === 0 && amount != null
  row.items.push(
    toItem({
      name: carried ? row.name : '',
      amount: carried ? amount : null,
      streamId: null,
    }),
  )
  row.amount = null
}

/** Puts a bill on the line the user picked for it, straight away. */
function placeBill(bill: RecurringPayment, rowId: string) {
  const row = BUCKETS.flatMap((bucket) => plan.value[bucket.id]).find((row) => row.id === rowId)
  if (!row) return
  addToRow(row, bill)
  skipBill(bill)
}

function addToRow(row: PlanRow, bill: RecurringPayment) {
  // The line's own amount becomes an item first, so the bill adds to it rather than replacing it.
  if (row.items.length === 0 && filled(row).amount != null) addItem(row)
  const { name, amount, stream_id } = bill.plan_item
  row.items.push(toItem({ name, amount, streamId: stream_id }))
}

function skipBill(bill: RecurringPayment) {
  unplaced.value = unplaced.value.filter((other) => other !== bill)
}

function onPlaceIntoChange(bill: RecurringPayment, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLSelectElement) || !target.value) return
  placeBill(bill, target.value)
}

function removeItem(row: PlanRow, id: string) {
  const removed = row.items.find((item) => item.id === id)
  row.items = row.items.filter((item) => item.id !== id)
  // Removing the last item hands its amount back to the line to edit directly.
  if (row.items.length === 0) row.amount = removed?.amount ?? null
}

function breakdownLabel(bucket: Bucket, row: PlanRow) {
  return `${row.name || bucket.lineNoun} breakdown`
}

function targetHint(target: { min: number; max: number }) {
  return target.min === target.max
    ? `Should be about ${target.min}% of income`
    : `Should be ${target.min}–${target.max}% of income`
}

function onBufferInput(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  const percent = parseAmount(target.value)
  if (percent != null && percent > 100) {
    bufferPercent.value = 100
    target.value = '100'
    return
  }
  bufferPercent.value = percent
}

function onFromPaycheckChange(row: PlanRow, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  // Only paycheck lines can be a percent of gross pay.
  if (!target.checked) setPercent(row, false)
  row.fromPaycheck = target.checked
}

function amountValue(amount: number | null) {
  return amount == null ? '' : String(amount)
}
</script>

<template>
  <div class="plan-setup" :class="{ 'showing-spending': showSpending }">
    <div class="plan-body">
      <form class="plan-form" aria-label="Spending plan" @submit.prevent>
        <!-- What still needs the user, one short row each. -->
        <div v-if="unplacedCount || (!editing && unansweredCandidates)" class="plan-notes">
          <div v-if="unplacedCount" class="plan-note-group">
            <p class="plan-note">
              <span>{{
                unplacedCount === 1
                  ? '1 recurring payment isn’t on a line'
                  : `${unplacedCount} recurring payments aren’t on a line`
              }}</span>
              <button
                type="button"
                class="note-action"
                aria-controls="unplaced-list"
                :aria-expanded="showUnplaced"
                @click="showUnplaced = !showUnplaced"
              >
                {{ showUnplaced ? 'Hide' : 'Place' }}
                <ChevronDown
                  :size="16"
                  :stroke-width="1.75"
                  class="note-chevron"
                  :class="{ 'note-chevron-open': showUnplaced }"
                  aria-hidden="true"
                />
              </button>
            </p>
            <section
              v-show="showUnplaced"
              id="unplaced-list"
              class="unplaced"
              aria-labelledby="unplaced-heading"
            >
              <h2 id="unplaced-heading" class="visually-hidden">Recurring payments to place</h2>
              <TransitionGroup name="unplaced" tag="div" class="unplaced-rows">
                <div v-for="bill in unplaced" :key="bill.stream_id" class="unplaced-row">
                  <div class="unplaced-payee">
                    <span class="unplaced-name">{{ bill.plan_item.name }}</span>
                    <span class="unplaced-amount"
                      >{{ formatPlanAmount(bill.plan_item.amount) }}/mo</span
                    >
                  </div>
                  <!-- Picking a line puts the bill on it; there's no separate add step. -->
                  <select
                    class="line-select"
                    :aria-label="`Line for ${bill.plan_item.name}`"
                    value=""
                    @change="onPlaceIntoChange(bill, $event)"
                  >
                    <option value="" disabled>Choose a line</option>
                    <optgroup v-for="bucket in BUCKETS" :key="bucket.id" :label="bucket.title">
                      <option v-for="row in plan[bucket.id]" :key="row.id" :value="row.id">
                        {{ row.name || bucket.lineNoun }}
                      </option>
                    </optgroup>
                  </select>
                  <button
                    type="button"
                    class="unplaced-skip"
                    title="Skip"
                    :aria-label="`Skip ${bill.plan_item.name}`"
                    @click="skipBill(bill)"
                  >
                    <X :size="16" :stroke-width="1.75" aria-hidden="true" />
                  </button>
                </div>
              </TransitionGroup>
            </section>
          </div>
          <p v-if="!editing && unansweredCandidates" class="plan-note">
            <span>{{
              unansweredCandidates === 1
                ? '1 payment might be recurring'
                : `${unansweredCandidates} payments might be recurring`
            }}</span>
            <button
              type="button"
              class="note-action"
              aria-haspopup="dialog"
              @click="openRecurring('possible')"
            >
              Review
              <ChevronRight :size="16" :stroke-width="1.75" aria-hidden="true" />
            </button>
          </p>
        </div>

        <section class="plan-block" aria-labelledby="plan-section-heading-income">
          <h2 id="plan-section-heading-income">Income</h2>
          <div v-if="loadingEstimates" class="sheet-row">
            <Skeleton width="11rem" height="1rem" />
            <Skeleton width="6.5rem" height="1.5rem" />
          </div>
          <template v-else>
            <div class="sheet-row">
              <label class="row-label" for="gross-pay-income">Gross pay</label>
              <div class="amount-field">
                <span aria-hidden="true">$</span>
                <input
                  id="gross-pay-income"
                  :value="amountValue(grossPay)"
                  inputmode="decimal"
                  autocomplete="off"
                  @input="onGrossPayInput"
                />
              </div>
            </div>
            <div class="sheet-row">
              <label class="row-label" for="take-home-income">Take-home pay</label>
              <div class="amount-field">
                <span aria-hidden="true">$</span>
                <input
                  id="take-home-income"
                  :value="amountValue(takeHome)"
                  inputmode="decimal"
                  autocomplete="off"
                  @input="onTakeHomeInput"
                />
              </div>
            </div>
          </template>
        </section>

        <section
          v-for="bucket in BUCKETS"
          :key="bucket.id"
          class="plan-block"
          :aria-labelledby="`plan-section-heading-${bucket.id}`"
        >
          <div class="block-heading">
            <h2 :id="`plan-section-heading-${bucket.id}`">{{ bucket.title }}</h2>
            <p v-if="evaluation" class="block-hint">
              {{ targetHint(evaluation.buckets[bucket.id].target) }}
            </p>
          </div>

          <template v-if="loadingEstimates">
            <div v-for="index in 3" :key="index" class="sheet-row">
              <Skeleton height="1.5rem" />
              <Skeleton width="6.5rem" height="1.5rem" />
            </div>
          </template>
          <template v-else>
            <div v-for="row in plan[bucket.id]" :key="row.id" class="cost-line">
              <div class="sheet-row" :class="{ 'has-paycheck-toggle': bucket.paycheckOption }">
                <button
                  type="button"
                  class="row-remove hit-area"
                  :aria-label="`Remove ${row.name || bucket.lineNoun.toLowerCase()}`"
                  @click="removeLine(bucket.id, row.id)"
                >
                  <CircleMinus :size="16" :stroke-width="1.75" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="row-toggle hit-area"
                  :class="{ 'row-toggle-open': expandedRows.has(row.id) }"
                  :aria-expanded="expandedRows.has(row.id)"
                  :aria-controls="`breakdown-${row.id}`"
                  :aria-label="`Show ${breakdownLabel(bucket, row)}`"
                  @click="toggleBreakdown(row.id)"
                >
                  <ChevronRight :size="16" :stroke-width="1.75" aria-hidden="true" />
                </button>
                <input
                  class="name-input"
                  :value="row.name"
                  :placeholder="bucket.lineNoun"
                  autocomplete="off"
                  :aria-label="row.name ? `${row.name} name` : `${bucket.lineNoun} name`"
                  @input="onNameInput(row, $event)"
                />
                <span v-if="row.items.length" class="item-count">{{ row.items.length }}</span>
                <div
                  v-if="canUsePercent(bucket, row)"
                  class="unit-switch"
                  role="group"
                  :aria-label="`${row.name || bucket.lineNoun}: set in dollars or percent`"
                  :title="hasGrossPay ? undefined : 'Enter your gross pay to use a percent'"
                >
                  <button
                    type="button"
                    class="hit-area"
                    :aria-pressed="row.percentOfGross == null"
                    aria-label="Dollars"
                    @click="setPercent(row, false)"
                  >
                    $
                  </button>
                  <button
                    type="button"
                    class="hit-area"
                    :aria-pressed="row.percentOfGross != null"
                    aria-label="Percent of gross pay"
                    :disabled="!hasGrossPay && row.percentOfGross == null"
                    @click="setPercent(row, true)"
                  >
                    %
                  </button>
                </div>
                <template v-if="row.percentOfGross != null">
                  <div class="percent-field" :class="{ 'percent-field-disabled': !hasGrossPay }">
                    <input
                      :value="amountValue(row.percentOfGross)"
                      :disabled="!hasGrossPay"
                      :title="hasGrossPay ? undefined : 'Enter your gross pay to use a percent'"
                      inputmode="decimal"
                      autocomplete="off"
                      :aria-label="`${row.name || bucket.lineNoun} percent of gross pay`"
                      @input="onPercentInput(row, $event)"
                    />
                    <span aria-hidden="true">%</span>
                  </div>
                  <div class="amount-field amount-derived">
                    <span aria-hidden="true">$</span>
                    <span
                      class="derived-value"
                      :aria-label="row.name ? `${row.name} amount` : `${bucket.lineNoun} amount`"
                    >
                      {{ percentAmount(row) ?? '' }}
                    </span>
                  </div>
                </template>
                <div v-else-if="row.items.length" class="amount-field amount-derived">
                  <span aria-hidden="true">$</span>
                  <span
                    class="derived-value"
                    :aria-label="row.name ? `${row.name} amount` : `${bucket.lineNoun} amount`"
                  >
                    {{ lineAmount(row) }}
                  </span>
                </div>
                <div
                  v-else
                  class="amount-field"
                  :class="{ 'amount-default': row.amount == null && defaultAmount(row) != null }"
                >
                  <span aria-hidden="true">$</span>
                  <input
                    :value="amountValue(row.amount)"
                    :placeholder="amountValue(defaultAmount(row))"
                    inputmode="decimal"
                    autocomplete="off"
                    :aria-label="row.name ? `${row.name} amount` : `${bucket.lineNoun} amount`"
                    @input="onAmountInput(row, $event)"
                  />
                </div>
                <label
                  v-if="bucket.paycheckOption"
                  class="paycheck-toggle"
                  :class="{ 'paycheck-toggle-on': row.fromPaycheck }"
                >
                  <input
                    type="checkbox"
                    :checked="row.fromPaycheck"
                    :aria-label="`${row.name || bucket.lineNoun}: from paycheck`"
                    @change="onFromPaycheckChange(row, $event)"
                  />
                  From paycheck
                </label>
              </div>

              <div
                v-if="expandedRows.has(row.id)"
                :id="`breakdown-${row.id}`"
                class="breakdown"
                role="group"
                :aria-label="breakdownLabel(bucket, row)"
              >
                <div v-for="item in row.items" :key="item.id" class="sheet-row item-row">
                  <button
                    type="button"
                    class="row-remove hit-area"
                    :aria-label="`Remove ${item.name || 'item'}`"
                    @click="removeItem(row, item.id)"
                  >
                    <CircleMinus :size="16" :stroke-width="1.75" aria-hidden="true" />
                  </button>
                  <input
                    class="name-input"
                    :value="item.name"
                    placeholder="Item"
                    autocomplete="off"
                    :aria-label="item.name ? `${item.name} name` : 'Item name'"
                    @input="onNameInput(item, $event)"
                  />
                  <div class="amount-field">
                    <span aria-hidden="true">$</span>
                    <input
                      :value="amountValue(item.amount)"
                      inputmode="decimal"
                      autocomplete="off"
                      :aria-label="item.name ? `${item.name} amount` : 'Item amount'"
                      @input="onAmountInput(item, $event)"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  class="add-cost add-item hit-area"
                  :disabled="loadingDefaults"
                  @click="addItem(row)"
                >
                  <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
                  Add an item
                </button>
              </div>
            </div>

            <button type="button" class="add-cost add-line hit-area" @click="addLine(bucket.id)">
              <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
              {{ bucket.addLabel }}
            </button>

            <div v-if="bucket.buffer" class="sheet-row buffer-row">
              <div class="row-label buffer-label">
                <label for="fixed-cost-buffer">Miscellaneous buffer</label>
                <InfoTip
                  label="About the buffer"
                  text="A percent of fixed costs added on top, for costs you forgot and prices that rise."
                />
              </div>
              <div class="percent-field">
                <input
                  id="fixed-cost-buffer"
                  :value="amountValue(bufferPercent)"
                  :autofocus="focusBuffer"
                  inputmode="decimal"
                  autocomplete="off"
                  aria-describedby="fixed-cost-buffer-amount"
                  @input="onBufferInput"
                />
                <span aria-hidden="true">%</span>
              </div>
              <div class="amount-field amount-derived">
                <span aria-hidden="true">$</span>
                <span
                  id="fixed-cost-buffer-amount"
                  class="derived-value"
                  aria-label="Miscellaneous buffer amount"
                >
                  {{ evaluation?.buffer }}
                </span>
              </div>
            </div>

            <div v-if="evaluation" class="sheet-row total-row">
              <span class="row-label">Total</span>
              <div class="total-amount" :aria-label="`${bucket.title} total`">
                <span>{{ formatPlanAmount(evaluation.buckets[bucket.id].amount) }}</span>
                <span
                  v-if="evaluation.buckets[bucket.id].share != null"
                  class="total-share"
                  :class="{ 'total-share-over': evaluation.buckets[bucket.id].flagged }"
                >
                  {{ evaluation.buckets[bucket.id].share }}%
                </span>
              </div>
            </div>
          </template>
        </section>

        <section class="plan-block" aria-labelledby="plan-section-heading-guilt-free">
          <div class="block-heading">
            <h2 id="plan-section-heading-guilt-free">{{ PLAN_TITLES.guiltFree }}</h2>
            <p v-if="guiltFree" class="block-hint">{{ targetHint(guiltFree.target) }}</p>
          </div>

          <div v-if="loadingEstimates || !guiltFree" class="sheet-row">
            <Skeleton width="11rem" height="1rem" />
            <Skeleton width="6.5rem" height="1.5rem" />
          </div>
          <p v-else-if="guiltFree.amount == null" class="block-hint guilt-free-empty">
            Enter your take-home pay to see what’s left to spend.
          </p>
          <template v-else>
            <div class="sheet-row guilt-free-row">
              <span class="row-label">Left to spend</span>
              <div class="total-amount" aria-label="Guilt-free spending total">
                <span>{{ formatPlanAmount(guiltFree.amount) }}</span>
                <span v-if="guiltFree.share != null" class="total-share">
                  {{ guiltFree.share }}%
                </span>
              </div>
            </div>
            <p v-if="guiltFree.flagged" class="guilt-free-warning">
              Your plan is {{ formatPlanAmount(-guiltFree.amount) }} more than your take-home pay.
            </p>
          </template>
          <div v-if="evaluationFailed" class="evaluation-error" role="status">
            <span>We couldn’t update your totals.</span>
            <Button label="Try again" severity="secondary" size="small" text @click="evaluate" />
          </div>
        </section>
      </form>

      <SpendingExplorer class="plan-spending" />
    </div>

    <footer class="plan-footer">
      <div class="footer-actions">
        <Button
          label="Recurring payments"
          severity="secondary"
          outlined
          class="recurring-button"
          aria-label="Recurring payments"
          aria-haspopup="dialog"
          @click="openRecurring('recurring')"
        >
          <template #icon>
            <Repeat :size="16" :stroke-width="1.75" aria-hidden="true" />
          </template>
        </Button>
        <button
          type="button"
          class="spending-toggle hit-area"
          @click="showSpending = !showSpending"
        >
          {{ showSpending ? 'Back to your plan' : 'See your spending' }}
        </button>
      </div>
      <p v-if="saveError" class="save-error" role="alert">{{ saveError }}</p>
      <p v-else-if="replacing" class="save-note">Saving replaces your current plan.</p>
      <Button
        label="Save plan"
        :loading="saving"
        :disabled="loadingEstimates || loadingDefaults || saving"
        @click="save"
      />
    </footer>

    <RecurringDialog
      v-model:visible="recurringVisible"
      :start-on="recurringStartOn"
      @changed="onRecurringChanged"
    />
  </div>
</template>

<style scoped>
.plan-setup {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.plan-footer {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
  gap: 1rem;
  /* In line with the dialog's title and close button, like the form above it. */
  padding: 0.75rem 1.25rem;
  border-top: 1px solid var(--app-divider);
}

.footer-actions {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-right: auto;
}

.save-error,
.save-note {
  margin: 0;
  font-size: var(--text-sm);
}

.save-error {
  color: var(--app-danger);
}

.save-note {
  color: var(--app-text-secondary);
}

/* The plan on the left, and the user's spending beside it to choose amounts from. */
.plan-body {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  border-top: 1px solid var(--app-divider);
}

.plan-spending {
  flex: none;
  width: 23rem;
  border-left: 1px solid var(--app-divider);
}

.spending-toggle {
  display: none;
  padding: 0.25rem 0;
  color: var(--app-text);
  background: transparent;
  border: 0;
  font: inherit;
  font-size: var(--text-base);
  font-weight: 500;
  cursor: pointer;
}

.plan-form {
  display: grid;
  --section-gap: 2rem;

  /* One column no wider than the form, so inputs shrink to fit rather than push past it. */
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  flex: 1;
  gap: var(--section-gap);
  min-width: 0;
  min-height: 0;
  padding: 1.5rem 1.25rem;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* One outlined panel of short rows: each says what's left to do, with its action on the right. */
.plan-notes {
  max-width: calc(34rem + 2.5rem);
  border: 1px solid var(--app-divider);
  border-radius: var(--app-radius-control);
}

.plan-notes > * + * {
  border-top: 1px solid var(--app-divider);
}

.plan-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin: 0;
  padding: 0.75rem 1rem;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
}

.note-action {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.125rem;
  padding: 0;
  color: var(--app-text);
  font: inherit;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  background: none;
  border: 0;
  cursor: pointer;
}

.note-action:hover {
  text-decoration: underline;
  text-underline-offset: 0.15em;
}

.note-chevron {
  transition: transform 150ms ease;
}

.note-chevron-open {
  transform: rotate(180deg);
}

/* The payments to place open under the row that counts them, on a faint background. */
.unplaced {
  padding: 0.25rem 1rem;
  background: var(--app-sidebar);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.unplaced-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0;
}

.unplaced-payee {
  display: grid;
  flex: 1;
  min-width: 0;
  font-size: var(--text-base);
  line-height: 1.3;
}

.unplaced-name {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.unplaced-amount {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.line-select {
  flex: none;
  width: 9.5rem;
  appearance: none;
  padding: 0.375rem 1.75rem 0.375rem 0.625rem;
  color: var(--app-text);
  background-color: var(--app-surface);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23666666' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.75' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-position: right 0.5rem center;
  background-repeat: no-repeat;
  border: 1px solid var(--app-control-border);
  border-radius: var(--app-radius-chip);
  font: inherit;
  font-size: var(--text-sm);
}

.unplaced-skip {
  display: grid;
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  place-items: center;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  border-radius: var(--app-radius-chip);
  cursor: pointer;
}

.unplaced-skip:hover {
  color: var(--app-text);
  background: var(--app-inset);
}

/* A placed or skipped payment slides out, and the rest close up. */
.unplaced-leave-active {
  position: absolute;
  width: 100%;
  transition:
    opacity 200ms ease,
    transform 200ms ease;
}

.unplaced-leave-to {
  opacity: 0;
  transform: translateX(0.75rem);
}

.unplaced-move {
  transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1);
}

.unplaced-rows {
  position: relative;
}

@media (prefers-reduced-motion: reduce) {
  .unplaced-leave-active,
  .unplaced-move {
    transition: none;
  }
}

.plan-form {
  container-type: inline-size;
  counter-reset: plan-step;
}

/* Each section is a numbered step; a bar runs from its bubble down to the next one. */
.plan-block {
  --step-size: 1.5rem;
  --step-gutter: 2.5rem;

  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.25rem;
  max-width: calc(34rem + var(--step-gutter));
  padding-left: var(--step-gutter);
  counter-increment: plan-step;
}

.plan-block::before {
  content: counter(plan-step);
  position: absolute;
  /* Centred on the heading's one line of text. */
  top: calc((1.3rem - var(--step-size)) / 2);
  left: 0;
  display: grid;
  width: var(--step-size);
  height: var(--step-size);
  place-items: center;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: 50%;
  font-size: var(--text-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.plan-block:not(:last-child)::after {
  content: '';
  position: absolute;
  top: calc(var(--step-size) + 0.25rem);
  /* Reach past the gap between sections to just above the next bubble. */
  bottom: calc(0.5rem - var(--section-gap));
  left: calc(var(--step-size) / 2 - 1px);
  width: 2px;
  background: var(--app-inset);
  border-radius: 1px;
}

h2 {
  margin: 0;
  color: var(--app-text);
  font-size: var(--text-md);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
}

.plan-block > h2,
.block-heading {
  margin-bottom: 0.25rem;
}

.block-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}

.block-hint {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.sheet-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.25rem;
}

.row-label,
.name-input {
  flex: 1;
  min-width: 0;
  font-weight: 500;
}

.name-input,
.amount-field,
.amount-field input,
.add-cost {
  font: inherit;
  color: inherit;
}

.name-input {
  padding: 0.375rem 0;
  overflow: hidden;
  text-overflow: ellipsis;
  background: transparent;
  border: 0;
  border-bottom: 1px solid transparent;
}

.name-input::placeholder {
  color: var(--app-text-secondary);
  font-weight: 400;
}

.name-input:hover,
.name-input:focus {
  border-bottom-color: var(--app-control-border);
  outline: none;
}

.name-input:focus {
  border-bottom-color: var(--app-text);
}

.amount-field {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.25rem;
  width: 6.5rem;
  padding: 0.375rem 0;
  border-bottom: 1px solid var(--app-divider);
}

.amount-field:focus-within {
  border-bottom-color: var(--app-text);
}

.amount-field input {
  width: 100%;
  min-width: 0;
  padding: 0;
  background: transparent;
  border: 0;
  font-variant-numeric: tabular-nums;
  text-align: right;
  outline: none;
}

.row-remove {
  display: grid;
  flex: none;
  width: 1.5rem;
  height: 1.5rem;
  /* Pulled back so the icon, not its button, starts at the section's left edge. */
  margin-left: -0.25rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}

/* One on every line, so it stays quiet until it's pointed at. */
.row-remove:hover,
.row-remove:focus-visible {
  color: var(--app-danger);
  background: var(--app-danger-surface);
}

.row-toggle {
  display: grid;
  flex: none;
  width: 1.5rem;
  height: 1.5rem;
  margin-right: -0.25rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  border-radius: var(--app-radius-chip);
  cursor: pointer;
}

.row-toggle:hover,
.row-toggle:focus-visible {
  color: var(--app-text);
}

.row-toggle svg {
  transition: transform 150ms ease;
}

.row-toggle-open svg {
  transform: rotate(90deg);
}

.item-count {
  flex: none;
  min-width: 1.25rem;
  padding: 0 0.25rem;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: calc(var(--app-radius-chip) / 2);
  font-size: var(--text-2xs);
  font-weight: 500;
  line-height: 1.25rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.amount-derived {
  color: var(--app-text-secondary);
  border-bottom-style: dashed;
}

/* A default amount reads like a filled-in one, but gives way to typing as soon as it's clicked. */
.amount-default {
  color: var(--app-text-secondary);
  border-bottom-style: dashed;
}

.amount-field input::placeholder {
  color: var(--app-text-secondary);
  opacity: 1;
}

.amount-field input:focus::placeholder {
  color: transparent;
}

.derived-value {
  flex: 1;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.breakdown {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  /* The line drops from the chevron that opened it. */
  margin: 0 0 0.5rem 2.5rem;
  padding-left: 0.75rem;
  border-left: 1px solid var(--app-divider);
}

.item-row {
  min-height: 2rem;
  font-size: var(--text-base);
}

.item-row .name-input {
  font-weight: 400;
}

.add-item {
  font-size: var(--text-sm);
}

.add-cost {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  width: fit-content;
  padding: 0.375rem 0;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  cursor: pointer;
}

.add-cost:hover:not(:disabled) {
  color: var(--app-text);
}

.add-cost:disabled {
  color: var(--app-text-subdued);
  cursor: default;
}

.buffer-row {
  margin-top: 0.25rem;
  padding-top: 0.25rem;
  border-top: 1px dashed var(--app-divider);
}

.buffer-label {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

/* The same shape as a share field, shaded so it reads as the one setting to adjust. */
.percent-field {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.125rem;
  width: 4rem;
  padding: 0.25rem 0.5rem;
  background: var(--app-inset);
  border: 1px solid transparent;
  border-radius: var(--app-radius-chip);
  font-size: var(--text-base);
  font-weight: 500;
}

.unit-switch {
  display: flex;
  flex: none;
  padding: 0.125rem;
  background: var(--app-inset);
  border-radius: var(--app-radius-chip);
}

.unit-switch button {
  min-width: 1.5rem;
  padding: 0 0.375rem;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  /* Inside the control by its padding, so its corners are that much tighter. */
  border-radius: calc(var(--app-radius-chip) - 0.125rem);
  font: inherit;
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
}

.unit-switch button:hover:not(:disabled) {
  color: var(--app-text);
}

.unit-switch button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.percent-field-disabled {
  opacity: 0.6;
}

.unit-switch button[aria-pressed='true'] {
  color: var(--app-text);
  background: var(--app-surface);
  box-shadow: var(--app-shadow-xs);
}

.percent-field:hover {
  background: var(--app-inset-hover);
}

.percent-field:focus-within {
  background: var(--app-surface);
  border-color: var(--app-text);
}

.percent-field input {
  width: 100%;
  min-width: 0;
  padding: 0;
  color: inherit;
  background: transparent;
  border: 0;
  font: inherit;
  font-variant-numeric: tabular-nums;
  text-align: right;
  outline: none;
}

.total-row {
  margin-top: 0.25rem;
  border-top: 1px solid var(--app-divider);
}

.total-amount {
  display: flex;
  flex: none;
  align-items: baseline;
  gap: 0.5rem;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.total-share {
  /* Before the amount, so totals end where the amounts above them do. */
  order: -1;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  font-weight: 500;
}

.total-share-over {
  color: var(--app-text);
  font-weight: 600;
}

/*
 * The toggle hangs outside the row, to the right of the amount, so investment amounts stay in
 * the same column as every other section. Where there's no room beside the rows it drops onto
 * its own line under the row instead.
 */
.has-paycheck-toggle {
  position: relative;
}

.paycheck-toggle {
  position: absolute;
  top: 50%;
  left: calc(100% + 1rem);
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  white-space: nowrap;
  cursor: pointer;
}

.paycheck-toggle input {
  margin: 0;
  accent-color: var(--app-text);
  cursor: pointer;
}

.paycheck-toggle-on {
  color: var(--app-text-secondary);
}

/*
 * A narrow plan has no room beside the line for the paycheck checkbox, so it drops below. This
 * comes after the rules above so it wins over them.
 */
@container (max-width: 45rem) {
  .has-paycheck-toggle {
    flex-wrap: wrap;
  }

  .paycheck-toggle {
    position: static;
    flex-basis: 100%;
    margin: -0.25rem 0 0.25rem 3.5rem;
    transform: none;
  }
}

.guilt-free-row {
  font-size: var(--text-md);
}

.guilt-free-empty {
  padding: 0.25rem 0;
}

.evaluation-error {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.guilt-free-warning {
  margin: 0;
  font-weight: 500;
  font-size: var(--text-sm);
}

@media (max-width: 900px), (pointer: coarse) {
  /* Finger-sized rows and fields; the small icons get hit areas from the shared rule. */
  .sheet-row,
  .name-input,
  .amount-field,
  .paycheck-toggle {
    min-height: var(--app-touch-target);
  }
}

@media (max-width: 1000px) {
  .plan-spending {
    display: none;
  }

  .showing-spending .plan-form {
    display: none;
  }

  .showing-spending .plan-spending {
    display: flex;
    flex: 1;
    width: auto;
    border-left: 0;
  }

  .spending-toggle {
    display: block;
  }

  .save-error,
  .save-note {
    margin: 0;
  }
}

@media (max-width: 900px) {
  .plan-form {
    padding-top: 1.25rem;
  }
}

@media (max-width: 640px) {
  .plan-footer {
    gap: 0.75rem;
  }

  .footer-actions {
    gap: 0.75rem;
  }

  /* Labels stay on one line; the recurring button keeps just its icon. */
  .plan-footer :deep(.p-button),
  .spending-toggle {
    white-space: nowrap;
  }

  .recurring-button :deep(.p-button-label) {
    display: none;
  }

  .plan-block {
    --step-gutter: 2rem;
  }

  .block-heading {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
  }

  .breakdown {
    margin-left: 1.5rem;
  }
}
</style>
