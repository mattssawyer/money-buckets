<script lang="ts">
/** How long typing has to stop before the totals are worked out again. */
export const EVALUATE_AFTER_MS = 400

/** What a phone opens on its own from the plan's overview. */
export type PlanEditorPart = 'income' | BucketId | 'spending'
</script>

<script setup lang="ts">
import {
  ChevronDown,
  ChevronRight,
  CircleMinus,
  DollarSign,
  Plus,
  ReceiptText,
  Repeat,
  X,
} from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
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
  PLAN_COLORS,
  PLAN_TITLES,
  defaultPlan,
  lineAmount,
  type BucketId,
  type PlanEvaluation,
  type PlanDraft,
  type PlanItemDraft,
  type PlanLineDraft,
  type Target,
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
import { openSheetStep } from '../sheetHistory'
import { TAB_BAR_QUERY, useMediaQuery } from '../useMediaQuery'
import AmountInput from './AmountInput.vue'
import { BUCKET_ICONS } from './bucketIcons'
import InfoTip from './InfoTip.vue'
import PlanSplit from './PlanSplit.vue'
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

/**
 * On phones, the part of the plan being edited; without one, the overview that lists them. Larger
 * screens show the whole plan at once and ignore it.
 */
const part = defineModel<PlanEditorPart>('part')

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

const root = useTemplateRef<HTMLElement>('root')
const scroller = useTemplateRef<HTMLElement>('scroller')
const onPhone = useMediaQuery(TAB_BAR_QUERY)
/** Whether a part of the plan is on screen: all of them are, except on phones. */
const shows = (id: PlanEditorPart) => !onPhone.value || part.value === id
const onOverview = computed(() => onPhone.value && !part.value)
// Beside the plan on larger screens. It loads the user's spending the first time it's opened.
const spendingBeside = ref(false)
const showSpending = computed(() =>
  onPhone.value ? part.value === 'spending' : spendingBeside.value,
)
const spendingOpened = ref(false)
watch(showSpending, (shown) => (spendingOpened.value ||= shown), { immediate: true })

function toggleSpending() {
  if (onPhone.value) part.value = 'spending'
  else spendingBeside.value = !spendingBeside.value
}

const PARTS: PlanEditorPart[] = ['income', ...BUCKETS.map((bucket) => bucket.id)]
/** A new plan is walked through part by part; a saved one is edited wherever it needs it. */
const nextPart = computed(() => {
  if (editing || !part.value || part.value === 'spending') return undefined
  return PARTS[PARTS.indexOf(part.value) + 1]
})

function partTitle(id: PlanEditorPart) {
  if (id === 'income') return 'Income'
  return id === 'spending' ? 'Your spending' : PLAN_TITLES[id]
}

// On phones an open part is a step in the browser's history, so swiping back returns to the plan.
let closePartStep = () => {}
watch(
  part,
  async (now, before) => {
    if (now && !before) closePartStep = openSheetStep(() => ((part.value = undefined), true))
    else if (!now) closePartStep()
    if (now === before || !onPhone.value) return
    await nextTick()
    scroller.value?.scrollTo?.({ top: 0 })
    // Back where the user was in the list.
    if (!now) root.value?.querySelector<HTMLElement>(`#plan-part-${before}`)?.focus()
  },
  { immediate: true },
)
onUnmounted(() => closePartStep())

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

function onGrossPayChange(amount: number | null) {
  grossPay.value = amount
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

async function addLine(bucket: BucketId) {
  const row = toRow({ name: '', amount: null, items: [], fromPaycheck: false })
  plan.value[bucket].push(row)
  // Ready to be named.
  await nextTick()
  root.value?.querySelector<HTMLInputElement>(`#line-${row.id} .name-input`)?.focus()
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

/** The quiet line under a name: what it's made of, or what the user usually spends on it. */
function rowNote(row: PlanRow): string {
  const count = row.items.length
  if (count > 0) {
    const noun = row.items.every((item) => item.streamId) ? 'bill' : 'item'
    return `${count} ${count === 1 ? noun : `${noun}s`}`
  }
  const usual = lineDefaults.value.get(row.name)
  if (usual)
    return row.amount == null ? 'What you usually spend' : `Usually ${formatPlanAmount(usual)}`
  // Open, the line has the checkbox that says so.
  return row.fromPaycheck && !expandedRows.value.has(row.id) ? 'From paycheck' : ''
}

function breakdownLabel(bucket: Bucket, row: PlanRow) {
  return `${row.name || bucket.lineNoun} breakdown`
}

/** The usual share to aim for, following the plan's own share when that's known. */
function targetHint({ share, target }: { share: number | null; target: Target }) {
  const range = target.min === target.max ? `about ${target.min}%` : `${target.min}–${target.max}%`
  return share == null ? `Aim for ${range} of income` : ` · aim for ${range}`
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

/** A worked-out amount; blank until there is one. */
function planAmount(amount: number | null) {
  return amount == null ? '' : formatPlanAmount(amount)
}

function amountValue(amount: number | null) {
  return amount == null ? '' : String(amount)
}
</script>

<template>
  <div ref="root" class="plan-setup" :class="{ 'on-phone': onPhone }">
    <div class="plan-body">
      <form
        v-show="!onPhone || part !== 'spending'"
        ref="scroller"
        class="plan-form"
        aria-label="Spending plan"
        @submit.prevent
      >
        <!-- What still needs the user, one short row each. -->
        <div
          v-if="(unplacedCount || (!editing && unansweredCandidates)) && (!onPhone || onOverview)"
          class="plan-notes"
        >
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

        <!-- On phones: what's left, and the parts of the plan to open. -->
        <section v-if="onOverview" class="overview" aria-labelledby="overview-left-heading">
          <h2 id="overview-left-heading" class="overview-label">Left for guilt-free spending</h2>
          <Skeleton v-if="loadingEstimates || !guiltFree" width="9rem" height="2.5rem" />
          <template v-else-if="guiltFree.amount != null">
            <p class="overview-amount">{{ formatPlanAmount(guiltFree.amount) }}</p>
            <p class="figure-note">
              <span v-if="guiltFree.share != null">{{ guiltFree.share }}% of income</span>
              {{ targetHint(guiltFree) }}
            </p>
            <PlanSplit v-if="evaluation" :evaluation="evaluation" class="overview-split" />
          </template>
          <ul class="part-list">
            <li>
              <button id="plan-part-income" type="button" class="part-row" @click="part = 'income'">
                <span class="tile" aria-hidden="true"><DollarSign /></span>
                <span class="part-name">Income</span>
                <Skeleton v-if="loadingEstimates" width="4rem" height="1rem" />
                <span v-else class="part-amount">{{
                  evaluation?.income != null ? formatPlanAmount(evaluation.income) : 'Add your pay'
                }}</span>
                <ChevronRight :size="18" :stroke-width="1.75" aria-hidden="true" />
              </button>
            </li>
            <li v-for="bucket in BUCKETS" :key="bucket.id">
              <button
                :id="`plan-part-${bucket.id}`"
                type="button"
                class="part-row"
                @click="part = bucket.id"
              >
                <span class="tile" :style="{ '--tile': PLAN_COLORS[bucket.id] }" aria-hidden="true">
                  <component :is="BUCKET_ICONS[bucket.id]" />
                </span>
                <span class="part-name">
                  {{ bucket.title }}
                  <span v-if="evaluation && !loadingEstimates" class="part-note">
                    <span
                      v-if="evaluation.buckets[bucket.id].share != null"
                      :class="{ 'share-over': evaluation.buckets[bucket.id].flagged }"
                      >{{ evaluation.buckets[bucket.id].share }}%</span
                    >
                    <span>{{ targetHint(evaluation.buckets[bucket.id]) }}</span>
                  </span>
                </span>
                <Skeleton v-if="loadingEstimates || !evaluation" width="4rem" height="1rem" />
                <span v-else class="part-amount">{{
                  formatPlanAmount(evaluation.buckets[bucket.id].amount)
                }}</span>
                <ChevronRight :size="18" :stroke-width="1.75" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </section>

        <section
          v-show="shows('income')"
          class="plan-block income-block"
          aria-labelledby="plan-section-heading-income"
        >
          <h2 id="plan-section-heading-income" class="visually-hidden">Income</h2>
          <div v-if="loadingEstimates" class="income-row">
            <Skeleton width="11rem" height="1rem" />
            <Skeleton width="6rem" height="2rem" />
          </div>
          <template v-else>
            <div class="income-row">
              <label for="take-home-income">Take-home pay</label>
              <AmountInput id="take-home-income" v-model="takeHome" />
            </div>
            <div class="income-row">
              <label for="gross-pay-income">Gross pay</label>
              <AmountInput
                id="gross-pay-income"
                :model-value="grossPay"
                @update:model-value="onGrossPayChange"
              />
            </div>
          </template>
        </section>

        <div class="buckets">
          <section
            v-for="bucket in BUCKETS"
            v-show="shows(bucket.id)"
            :key="bucket.id"
            class="plan-block"
            :class="`bucket-${bucket.id}`"
            :aria-labelledby="`plan-section-heading-${bucket.id}`"
          >
            <header class="bucket-header">
              <h2 :id="`plan-section-heading-${bucket.id}`" class="bucket-title">
                <span class="tile" :style="{ '--tile': PLAN_COLORS[bucket.id] }" aria-hidden="true">
                  <component :is="BUCKET_ICONS[bucket.id]" />
                </span>
                {{ bucket.title }}
              </h2>
              <Skeleton v-if="loadingEstimates || !evaluation" width="7rem" height="2.75rem" />
              <template v-else>
                <div class="bucket-figures" role="group" :aria-label="`${bucket.title} total`">
                  <span class="bucket-total">{{
                    formatPlanAmount(evaluation.buckets[bucket.id].amount)
                  }}</span>
                  <span
                    v-if="evaluation.buckets[bucket.id].share != null"
                    class="total-share"
                    :class="{ 'share-over': evaluation.buckets[bucket.id].flagged }"
                    >{{ evaluation.buckets[bucket.id].share }}%</span
                  >
                </div>
                <span class="figure-note bucket-target">{{
                  targetHint(evaluation.buckets[bucket.id])
                }}</span>
              </template>
            </header>

            <template v-if="loadingEstimates">
              <div v-for="index in 3" :key="index" class="sheet-row">
                <Skeleton height="1.25rem" />
                <Skeleton width="6rem" height="2rem" class="row-end" />
              </div>
            </template>
            <template v-else>
              <div
                v-for="row in plan[bucket.id]"
                :id="`line-${row.id}`"
                :key="row.id"
                class="cost-line"
                :class="{ 'cost-line-open': expandedRows.has(row.id) }"
              >
                <div class="sheet-row">
                  <!-- A label, so the whole of it can be tapped to rename the line. -->
                  <label class="row-name">
                    <input
                      class="name-input"
                      :value="row.name"
                      :placeholder="bucket.lineNoun"
                      autocomplete="off"
                      :aria-label="row.name ? `${row.name} name` : `${bucket.lineNoun} name`"
                      @input="onNameInput(row, $event)"
                    />
                    <span v-if="rowNote(row)" class="row-note">{{ rowNote(row) }}</span>
                  </label>
                  <button
                    type="button"
                    class="row-toggle hit-area"
                    :class="{ 'row-toggle-open': expandedRows.has(row.id) }"
                    :aria-expanded="expandedRows.has(row.id)"
                    :aria-controls="`breakdown-${row.id}`"
                    :aria-label="`Show ${breakdownLabel(bucket, row)}`"
                    @click="toggleBreakdown(row.id)"
                  >
                    <ChevronDown :size="16" :stroke-width="1.75" aria-hidden="true" />
                  </button>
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
                    <span
                      class="derived-value"
                      role="group"
                      :aria-label="row.name ? `${row.name} amount` : `${bucket.lineNoun} amount`"
                      >{{ planAmount(percentAmount(row)) }}</span
                    >
                  </template>
                  <span
                    v-else-if="row.items.length"
                    class="derived-value"
                    role="group"
                    :aria-label="row.name ? `${row.name} amount` : `${bucket.lineNoun} amount`"
                    >{{ planAmount(lineAmount(row)) }}</span
                  >
                  <AmountInput
                    v-else
                    v-model="row.amount"
                    :placeholder="defaultAmount(row)"
                    :aria-label="row.name ? `${row.name} amount` : `${bucket.lineNoun} amount`"
                  />
                </div>

                <div
                  v-if="expandedRows.has(row.id)"
                  :id="`breakdown-${row.id}`"
                  class="breakdown"
                  role="group"
                  :aria-label="breakdownLabel(bucket, row)"
                >
                  <div v-for="item in row.items" :key="item.id" class="sheet-row item-row">
                    <input
                      class="name-input"
                      :value="item.name"
                      placeholder="Item"
                      autocomplete="off"
                      :aria-label="item.name ? `${item.name} name` : 'Item name'"
                      @input="onNameInput(item, $event)"
                    />
                    <button
                      type="button"
                      class="row-remove hit-area"
                      :aria-label="`Remove ${item.name || 'item'}`"
                      @click="removeItem(row, item.id)"
                    >
                      <X :size="16" :stroke-width="1.75" aria-hidden="true" />
                    </button>
                    <AmountInput
                      v-model="item.amount"
                      :aria-label="item.name ? `${item.name} amount` : 'Item amount'"
                    />
                  </div>
                  <div v-if="bucket.paycheckOption" class="paycheck-options">
                    <label class="paycheck-toggle">
                      <input
                        type="checkbox"
                        :checked="row.fromPaycheck"
                        :aria-label="`${row.name || bucket.lineNoun}: from paycheck`"
                        @change="onFromPaycheckChange(row, $event)"
                      />
                      From your paycheck
                    </label>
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
                  </div>
                  <div class="line-actions">
                    <button
                      type="button"
                      class="quiet-action add-item hit-area"
                      :disabled="loadingDefaults"
                      @click="addItem(row)"
                    >
                      <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
                      Add an item
                    </button>
                    <button
                      type="button"
                      class="quiet-action remove-line hit-area"
                      :aria-label="`Remove ${row.name || bucket.lineNoun.toLowerCase()}`"
                      @click="removeLine(bucket.id, row.id)"
                    >
                      <CircleMinus :size="16" :stroke-width="1.75" aria-hidden="true" />
                      Remove line
                    </button>
                  </div>
                </div>
              </div>

              <div v-if="bucket.buffer" class="cost-line">
                <div class="sheet-row">
                  <div class="row-name">
                    <div class="buffer-label">
                      <label for="fixed-cost-buffer">Buffer</label>
                      <InfoTip
                        label="About the buffer"
                        text="A percent of fixed costs added on top, for costs you forgot and prices that rise."
                      />
                    </div>
                    <span class="row-note">For costs you forgot</span>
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
                  <span
                    id="fixed-cost-buffer-amount"
                    class="derived-value"
                    role="group"
                    aria-label="Buffer amount"
                    >{{ planAmount(evaluation?.buffer ?? null) }}</span
                  >
                </div>
              </div>

              <button
                type="button"
                class="quiet-action add-line hit-area"
                @click="addLine(bucket.id)"
              >
                <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
                {{ bucket.addLabel }}
              </button>
            </template>
          </section>
        </div>
      </form>

      <SpendingExplorer
        v-if="spendingOpened"
        v-show="showSpending"
        id="plan-spending"
        class="plan-spending"
      />
    </div>

    <footer v-show="!onPhone || part !== 'spending'" class="plan-footer">
      <div v-if="evaluationFailed" class="footer-message" role="status">
        <span>We couldn’t update your totals.</span>
        <Button label="Try again" severity="secondary" size="small" text @click="evaluate" />
      </div>
      <p v-if="guiltFree?.amount != null && guiltFree.flagged" class="footer-message plan-over">
        Your plan is {{ formatPlanAmount(-guiltFree.amount) }} more than your take-home pay.
      </p>
      <p v-if="saveError" class="footer-message save-error" role="alert">{{ saveError }}</p>
      <p v-else-if="replacing" class="footer-message">Saving replaces your current plan.</p>

      <div class="footer-row">
        <section
          v-if="!onOverview"
          class="guilt-free"
          aria-labelledby="plan-section-heading-guilt-free"
        >
          <span class="tile" :style="{ '--tile': PLAN_COLORS.guiltFree }" aria-hidden="true">
            <component :is="BUCKET_ICONS.guiltFree" />
          </span>
          <h2 id="plan-section-heading-guilt-free" class="visually-hidden">
            {{ PLAN_TITLES.guiltFree }}
          </h2>
          <Skeleton v-if="loadingEstimates || !guiltFree" width="11rem" height="1.5rem" />
          <p v-else-if="guiltFree.amount == null" class="figure-note">
            Enter your take-home pay to see what’s left to spend.
          </p>
          <div v-else class="guilt-free-figures">
            <div class="guilt-free-total" role="group" aria-label="Guilt-free spending total">
              <span class="guilt-free-amount">{{ formatPlanAmount(guiltFree.amount) }}</span>
              <span v-if="guiltFree.share != null" class="total-share">{{ guiltFree.share }}%</span>
            </div>
            <span class="figure-note"
              >left for guilt-free<span class="wide-only">
                spending {{ targetHint(guiltFree) }}</span
              ></span
            >
          </div>
        </section>
        <p
          v-else-if="guiltFree && guiltFree.amount == null && !loadingEstimates"
          class="figure-note"
        >
          Enter your take-home pay to see what’s left to spend.
        </p>

        <PlanSplit
          v-if="!onPhone && evaluation && guiltFree?.amount != null && !loadingEstimates"
          :evaluation="evaluation"
          class="footer-split"
        />

        <div v-if="!onPhone || onOverview" class="footer-tools">
          <Button
            :label="onPhone ? 'Recurring' : 'Recurring payments'"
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
          <Button
            id="plan-part-spending"
            :label="showSpending ? 'Hide your spending' : 'See your spending'"
            severity="secondary"
            outlined
            class="spending-toggle"
            :aria-expanded="onPhone ? undefined : showSpending"
            :aria-controls="showSpending ? 'plan-spending' : undefined"
            @click="toggleSpending"
          >
            <template #icon>
              <ReceiptText :size="16" :stroke-width="1.75" aria-hidden="true" />
            </template>
          </Button>
        </div>

        <Button
          v-if="onPhone && part && !editing"
          :label="nextPart ? `Next: ${partTitle(nextPart)}` : 'Done'"
          class="next-button"
          @click="part = nextPart"
        />
        <Button
          v-else
          label="Save plan"
          class="save-button"
          :loading="saving"
          :disabled="loadingEstimates || loadingDefaults || saving"
          @click="save"
        />
      </div>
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

.plan-body {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  border-top: 1px solid var(--app-divider);
}

.plan-spending {
  flex: none;
  width: 22rem;
  border-left: 1px solid var(--app-divider);
}

.plan-form {
  display: grid;
  /* One column no wider than the form, so inputs shrink to fit rather than push past it. */
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  flex: 1;
  gap: 1.5rem;
  min-width: 0;
  min-height: 0;
  /* In line with the dialog's title and close button. */
  padding: 1rem 1.25rem 1.5rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  container-type: inline-size;
}

/* One outlined panel of short rows: each says what's left to do, with its action on the right. */
.plan-notes {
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

/* The buckets side by side, with their own columns kept in line however long each one gets. */
.buckets {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  gap: 2rem;
}

/* Two columns, with the shorter buckets under each other, where three would be cramped. */
@container (max-width: 56rem) {
  .buckets {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows: auto 1fr;
  }

  .bucket-fixedCosts {
    grid-row: 1 / span 2;
  }
}

@container (max-width: 38rem) {
  .buckets {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
  }

  .bucket-fixedCosts {
    grid-row: auto;
  }
}

.plan-block {
  min-width: 0;
}

h2 {
  margin: 0;
  color: var(--app-text);
  font-size: var(--text-base);
  font-weight: 500;
  line-height: 1.3;
}

.income-block {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 2.5rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--app-divider);
}

.income-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-weight: 500;
}

.bucket-header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 0.25rem;
  margin-bottom: 0.25rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--app-divider);
}

.bucket-title {
  display: flex;
  flex-basis: 100%;
  align-items: center;
  gap: 0.625rem;
  margin-bottom: 0.375rem;
}

/* The total takes its own line; its share sits on the next with the target. */
.bucket-figures {
  display: contents;
}

.bucket-total {
  flex-basis: 100%;
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.total-share,
.figure-note {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.share-over {
  color: var(--app-text);
  font-weight: 600;
}

/* A line reaches past its column's edges, so its background has room around the text. */
.cost-line {
  margin: 0 -0.625rem;
  padding: 0 0.625rem;
  border-radius: var(--app-radius-control);
}

.cost-line:focus-within,
.cost-line-open {
  background: var(--app-inset);
}

/* On that background the fields step one shade down to stay visible. */
.cost-line:is(:focus-within, .cost-line-open) :deep(.amount-input:not(:focus)),
.cost-line:is(:focus-within, .cost-line-open) .percent-field:not(:focus-within) {
  background: var(--app-inset-hover);
}

.sheet-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.75rem;
}

.sheet-row :deep(.amount-input) {
  flex: none;
}

.row-end {
  flex: none;
}

.row-name {
  display: grid;
  flex: 1;
  min-width: 0;
}

.row-note {
  overflow: hidden;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.name-input {
  flex: 1;
  width: 100%;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  color: inherit;
  background: transparent;
  border: 0;
  border-bottom: 1px solid transparent;
  font: inherit;
  font-weight: 500;
  line-height: 1.35;
  text-overflow: ellipsis;
}

.name-input::placeholder {
  color: var(--app-text-secondary);
  font-weight: 400;
}

.name-input:hover {
  border-bottom-color: var(--app-control-border);
}

.name-input:focus {
  border-bottom-color: var(--app-text);
  outline: none;
}

.row-toggle,
.row-remove {
  display: grid;
  flex: none;
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  place-items: center;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  border-radius: var(--app-radius-chip);
  cursor: pointer;
}

.row-toggle:hover,
.row-remove:hover {
  color: var(--app-text);
  background: var(--app-inset-hover);
}

.row-toggle svg {
  transition: transform 150ms ease;
}

.row-toggle-open svg {
  transform: rotate(180deg);
}

/* With a mouse, a line's chevron waits until the line is pointed at, so the list stays calm. */
@media (hover: hover) and (pointer: fine) {
  .row-toggle {
    opacity: 0;
    transition: opacity 120ms ease;
  }

  .cost-line:is(:hover, :focus-within, .cost-line-open) .row-toggle {
    opacity: 1;
  }
}

/* As wide as a field, so worked-out amounts line up with typed ones. */
.derived-value {
  flex: none;
  min-width: 6rem;
  padding-right: 0.625rem;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

/* Beside a percent there's less room, and the amount only needs its own width. */
.percent-field + .derived-value {
  min-width: 5rem;
}

.breakdown {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.25rem;
  padding-bottom: 0.5rem;
}

.item-row {
  min-height: 2.25rem;
  padding-left: 0.75rem;
  font-size: var(--text-sm);
}

.item-row .name-input {
  font-weight: 400;
}

.paycheck-options,
.line-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 1rem;
  min-height: 2rem;
}

.paycheck-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: var(--text-sm);
  cursor: pointer;
}

.paycheck-toggle input {
  margin: 0;
  accent-color: var(--app-text);
  cursor: pointer;
}

.quiet-action {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  width: fit-content;
  padding: 0.375rem 0;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  font: inherit;
  font-weight: 500;
  cursor: pointer;
}

.breakdown .quiet-action {
  font-size: var(--text-sm);
}

.quiet-action:hover:not(:disabled) {
  color: var(--app-text);
}

.remove-line:hover:not(:disabled) {
  color: var(--app-danger);
}

.quiet-action:disabled {
  color: var(--app-text-subdued);
  cursor: default;
}

.buffer-label {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-weight: 500;
  line-height: 1.35;
}

.percent-field {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.125rem;
  width: 3.75rem;
  height: 2rem;
  padding: 0 0.5rem;
  background: var(--app-inset);
  border-radius: var(--app-radius-chip);
  font-weight: 550;
}

.unit-switch {
  display: flex;
  flex: none;
  padding: 0.125rem;
  background: var(--app-inset-hover);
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

.unit-switch button[aria-pressed='true'] {
  color: var(--app-text);
  background: var(--app-surface);
  box-shadow: var(--app-shadow-xs);
}

.percent-field-disabled {
  opacity: 0.6;
}

.percent-field:hover {
  background: var(--app-inset-hover);
}

.percent-field:focus-within {
  background: var(--app-surface);
  outline: 2px solid var(--app-text);
  outline-offset: -2px;
}

.percent-field input {
  width: 100%;
  height: 100%;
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

.plan-footer {
  display: grid;
  flex: none;
  gap: 0.5rem;
  padding: 0.75rem 1.25rem;
  border-top: 1px solid var(--app-divider);
  container-type: inline-size;
}

.footer-message {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.plan-over {
  color: var(--app-text);
  font-weight: 500;
}

.save-error {
  color: var(--app-danger);
}

.footer-row {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.guilt-free {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.625rem;
  margin-right: auto;
}

.guilt-free-figures {
  line-height: 1.3;
}

.guilt-free-total {
  display: flex;
  align-items: baseline;
  gap: 0.375rem;
}

.guilt-free-amount {
  font-size: var(--text-lg);
  font-weight: 600;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}

.footer-split {
  flex: 1;
  max-width: 24rem;
}

.footer-tools {
  display: flex;
  gap: 0.5rem;
}

.plan-footer :deep(.p-button) {
  flex: none;
  white-space: nowrap;
}

@container (max-width: 60rem) {
  .footer-split,
  .wide-only {
    display: none;
  }
}

@media (max-width: 900px), (pointer: coarse) {
  /* Finger-sized rows; the small icons get hit areas from the shared rule. */
  .sheet-row {
    min-height: 3.25rem;
  }

  .percent-field {
    width: 4rem;
    height: var(--app-touch-target);
  }

  .row-name {
    align-content: center;
    min-height: var(--app-touch-target);
  }

  .item-row .name-input {
    min-height: var(--app-touch-target);
  }

  .paycheck-options,
  .line-actions,
  .paycheck-toggle,
  .quiet-action {
    min-height: var(--app-touch-target);
  }

  .derived-value {
    min-width: 6.5rem;
  }
}

/* Phones: an overview of the plan, then one part of it at a time. */
.on-phone .plan-body {
  border-top: 0;
}

.on-phone .plan-form {
  padding-top: 0.25rem;
}

.on-phone .plan-spending {
  flex: 1;
  width: auto;
  background: var(--app-surface);
  border-left: 0;
}

.on-phone .buckets {
  display: block;
}

.on-phone .plan-block,
.on-phone .plan-spending {
  animation: part-in 260ms cubic-bezier(0.22, 1, 0.36, 1);
}

.overview {
  animation: overview-in 260ms cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes part-in {
  from {
    opacity: 0;
    transform: translateX(1.5rem);
  }
}

@keyframes overview-in {
  from {
    opacity: 0;
    transform: translateX(-1.5rem);
  }
}

/* The dialog's title already names the part that's open. */
.on-phone .bucket-title {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.on-phone .bucket-total {
  font-size: var(--text-4xl);
  line-height: 1.15;
}

.on-phone .income-block {
  display: block;
  padding: 0;
  border: 0;
}

.on-phone .income-row {
  justify-content: space-between;
  min-height: 3.5rem;
}

.overview-label {
  color: var(--app-text-secondary);
}

.overview-amount {
  margin: 0;
  font-size: var(--text-4xl);
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.overview-split {
  margin-top: 1rem;
}

.part-list {
  margin: 0.75rem 0 0;
  padding: 0;
  list-style: none;
}

.part-list li + li {
  border-top: 1px solid var(--app-divider);
}

.part-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 4.25rem;
  padding: 0.5rem 0;
  color: var(--app-text);
  background: transparent;
  border: 0;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.part-row > svg {
  flex: none;
  color: var(--app-text-secondary);
}

.part-name {
  display: grid;
  flex: 1;
  min-width: 0;
  font-weight: 500;
}

.part-note {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  font-weight: 400;
}

.part-amount {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.on-phone .footer-row {
  flex-wrap: wrap;
  gap: 0.5rem;
}

.on-phone .footer-tools {
  flex-basis: 100%;
}

.on-phone .footer-tools :deep(.p-button) {
  flex: 1;
}

/* On the overview, Save spans the sheet; in a part it shares the row with what's left. */
.on-phone .footer-tools ~ .save-button {
  flex: 1;
}

.on-phone .plan-footer :deep(.p-button) {
  min-height: var(--app-touch-target);
}
</style>
