<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronDown } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import ActionRow from './ActionRow.vue'
import PayeeIcon from './PayeeIcon.vue'
import PlanChangeRow from './PlanChangeRow.vue'
import PlanPlace from './PlanPlace.vue'
import SkeletonRows from './SkeletonRows.vue'
import TransactionPanel from './TransactionPanel.vue'
import {
  answerRecurringCandidate,
  getRecurringCandidates,
  getRecurringTransactions,
  undoRecurringAnswer,
  type PlaidAccount,
  type RecurringStatus,
  type RecurringStream,
} from '../api/PlaidService'
import type {
  PlanChange,
  PlanChangesResponse,
  PlanLineName,
  SpendingPlanBucket,
} from '../api/SpendingPlanService'
import { frequencyLabel, formatStreamAmount, recurringLabel, yourAmount } from '../api/plaidLabels'
import { formatDay } from '../investments/history'
import { formatWholeDollars } from '../money'
import {
  isInDollars,
  monthlyAmount,
  recurringGroups,
  type RecurringGroup,
} from '../spending/recurringGroups'
import { formatPlanAmount, roundCents } from '../spendingPlan/money'
import { answerTo, usePlanChanges } from '../spendingPlan/planChanges'
import { NARROW_QUERY, PHONE_QUERY, useMediaQuery } from '../useMediaQuery'

/** The most streams the server sends. */
const STREAM_LIMIT = 50
/** Questions shown before the rest wait behind a button. */
const ASKS_SHOWN = 3
const CARD_PAYMENT = 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'

/**
 * What repeats, by what it's for and where it is on the spending plan. What needs the user comes
 * first: guesses, and bills the plan doesn't have. What they ruled out is folded away last. Picking one shows it beside the list, or over it on narrower screens.
 */
const props = defineProps<{
  accountId?: string
  accounts?: readonly PlaidAccount[]
  /** In a dialog, which has no room beside the list and scrolls by itself. */
  inDialog?: boolean
  /**
   * An answer was saved, so other views of it should load again. A prop rather than an event,
   * since an answer can finish saving after the list is gone, when events no longer go out.
   */
  onChanged?: () => void
}>()

const rows = ref<RecurringStream[]>([])
const loading = ref(false)
const error = ref('')
const picked = ref<RecurringStream>()
const panelVisible = ref(false)
const narrow = useMediaQuery(NARROW_QUERY)
const onPhone = useMediaQuery(PHONE_QUERY)
const overlaid = computed(() => props.inDialog || narrow.value)
const showsAllAsks = ref(false)
const showsDismissed = ref(false)
// The rows whose answers are being saved.
const answering = ref(new Set<string>())
const answerError = ref('')
// Whether an answer was saved that the list hasn't caught up with the server on yet.
let needsCatchUp = false
let disposed = false
onBeforeUnmount(() => (disposed = true))

// Only the newest request may fill the list, in case the account changes mid-flight or an
// answer is given while a load is on its way.
let latestRequest = 0

const byName = (a: RecurringStream, b: RecurringStream) =>
  recurringLabel(a).localeCompare(recurringLabel(b))
const guesses = computed(() => rows.value.filter((row) => row.status === 'SUGGESTED').sort(byName))
const dismissed = computed(() =>
  rows.value.filter((row) => row.status === 'DISMISSED').sort(byName),
)
const groups = computed(() =>
  recurringGroups(
    rows.value.filter((row) => row.status === 'DETECTED' || row.status === 'CONFIRMED'),
  ),
)
/** What goes out in a month, set aside or spent. Pay is a different matter, so it's left out. */
const goesOut = computed(() => {
  const out = groups.value.filter((group) => group.id !== 'pay' && group.monthly != null)
  return out.length ? out.reduce((sum, group) => sum + group.monthly!, 0) : null
})
/** With room for two columns, the bills get one of their own. */
const columns = computed(() => {
  const bills = groups.value.filter((group) => group.id === 'bills')
  const rest = groups.value.filter((group) => group.id !== 'bills')
  return [bills, rest].filter((column) => column.length)
})

// The plan editor's dialog brings its unsaved plan up to date by itself, so there the saved one
// stays out of it.
const {
  changes: planChanges,
  failed: planFailed,
  load: loadPlanChanges,
  answer: answerPlan,
  undo: undoPlan,
} = usePlanChanges()
const plan = computed(() =>
  props.inDialog ? undefined : (planChanges.value as PlanChangesResponse | null | undefined),
)
const planLines = computed(() => plan.value?.lines ?? [])
const onPlan = computed(
  () => new Map(plan.value?.on_plan.map((place) => [place.stream_id, place]) ?? []),
)

/** What came of something the user answered, which stays in its place for the rest of the visit. */
interface Result {
  state: 'adding' | 'added' | 'noted' | 'pay' | 'updated' | 'skipped'
  id: string
  name: string
  /** Per month. */
  amount: number
  category: string | null
  categoryDetailed: string | null
  /** The guess it answered; without one it was a change to the plan. */
  guess?: RecurringStream
}
const results = ref(new Map<string, Result>())
// Payments confirmed this visit. One that still needs a line keeps its place among the guesses.
const confirmed = ref(new Set<string>())
const said = ref('')
let changing = false

interface Ask {
  key: string
  name: string
  /** Guesses come before changes to the plan. */
  first: boolean
  stream?: RecurringStream
  change?: PlanChange
  result?: Result
}

/** Everything that needs the user, and what came of what they've answered. */
const asks = computed<Ask[]>(() => {
  const listed = new Set(rows.value.map((row) => row.stream_id))
  const changes = (plan.value?.changes ?? []).filter(
    (change) =>
      !results.value.has(change.id) &&
      // Pay is every account's together.
      (change.type === 'ADD' ? listed.has(change.id) : change.type === 'PAY' && !props.accountId),
  )
  return [
    ...guesses.value
      .filter((stream) => !results.value.has(stream.stream_id))
      .map((stream) => ({
        key: stream.stream_id,
        name: recurringLabel(stream),
        first: true,
        stream,
      })),
    ...changes.map((change) => ({
      key: change.id,
      name: change.name ?? '',
      first: confirmed.value.has(change.id),
      change,
    })),
    ...[...results.value.values()].map((result) => ({
      key: result.id,
      name: result.name,
      first: result.guess != null,
      result,
    })),
  ].sort((a, b) => Number(b.first) - Number(a.first) || a.name.localeCompare(b.name))
})
const shownAsks = computed(() =>
  showsAllAsks.value ? asks.value : asks.value.slice(0, ASKS_SHOWN),
)

/** How much of what goes out is on the plan: '' while that isn't known. */
const inPlanText = computed(() => {
  if (!plan.value || goesOut.value == null) return ''
  const inPlan = groups.value
    .filter((group) => group.id !== 'pay')
    .flatMap((group) => group.streams)
    .filter((stream) => isInDollars(stream) && onPlan.value.has(stream.stream_id))
    .reduce((sum, stream) => sum + monthlyAmount(stream), 0)
  if (!inPlan) return 'None of it is in'
  if (roundCents(inPlan) === roundCents(goesOut.value)) return 'All of it is in'
  return `${formatWholeDollars(inPlan)} of it is in`
})

function pick(stream: RecurringStream) {
  picked.value = stream
  panelVisible.value = true
}

/** Whether a row is the one beside the list. */
function isPicked(stream: RecurringStream) {
  return !overlaid.value && panelVisible.value && stream.stream_id === picked.value?.stream_id
}

/** The panel can change a frequency, which only the server can work the next date out from. */
function onPanelChanged() {
  props.onChanged?.()
  void load(true)
}

/**
 * Saves whether a row's payee repeats, or with null forgets the answer. The row moves to its
 * new list straight away, and comes back if the save fails. Once saved, the list quietly catches
 * up with what only the server can work out, like whether a guess is still worth suggesting.
 */
async function answer(stream: RecurringStream, repeats: boolean | null) {
  if (answering.value.has(stream.stream_id) || !stream.kind || !stream.merchant_key) return
  const payee = { kind: stream.kind, merchant_key: stream.merchant_key }
  const previous = stream.status
  answering.value.add(stream.stream_id)
  answerError.value = ''
  // A load still on its way was asked before this answer, so it mustn't land on top of it.
  latestRequest++
  setStatus(stream, answered(stream, repeats))
  const follows = repeats === true && !props.inDialog
  if (follows) setResult(stream, 'adding')
  let saved = false
  try {
    if (repeats === null) await undoRecurringAnswer(payee)
    else await answerRecurringCandidate(payee, repeats)
    saved = true
    if (follows) await putOnPlan(stream)
  } catch {
    setStatus(stream, previous)
    results.value.delete(stream.stream_id)
    answerError.value = `We couldn’t save your answer for ${recurringLabel(stream)}. Please try again.`
  } finally {
    answering.value.delete(stream.stream_id)
  }
  if (saved) {
    props.onChanged?.()
    needsCatchUp = true
  }
  // While another answer is being saved, a load would show its row as it was. The last one to
  // settle catches up for all of them, even if it failed itself.
  if (needsCatchUp && answering.value.size === 0 && !disposed) {
    needsCatchUp = false
    void load(true)
  }
}

/** Puts a bill the user just confirmed on their plan, or leaves it asking for a line. */
async function putOnPlan(stream: RecurringStream) {
  const id = stream.stream_id
  confirmed.value.add(id)
  if (stream.is_inflow) {
    setResult(stream, 'pay')
    await loadPlanChanges()
  } else if (planChanges.value === null) {
    setResult(stream, 'noted')
  } else {
    try {
      await answerPlan([{ id, type: 'ADD', accepted: true }])
    } catch {
      answerError.value = `${recurringLabel(stream)} repeats, but we couldn’t add it to your plan.`
      await loadPlanChanges()
    }
    if (onPlan.value.has(id)) setResult(stream, 'added')
    else results.value.delete(id)
  }
  const result = results.value.get(id)
  if (result) await announce(result)
}

function setResult(stream: RecurringStream, state: Result['state']) {
  results.value.set(stream.stream_id, {
    state,
    id: stream.stream_id,
    name: recurringLabel(stream),
    amount: monthlyAmount(stream),
    category: stream.category,
    categoryDetailed: stream.category_detailed,
    guess: stream,
  })
}

/** Takes a suggested change to the plan, or skips it. */
async function answerChange(change: PlanChange, accepted: boolean, line?: PlanLineName) {
  if (changing) return
  changing = true
  answerError.value = ''
  try {
    if (await answerPlan([answerTo(change, accepted, line)])) {
      const result: Result = {
        state: accepted ? (change.type === 'PAY' ? 'updated' : 'added') : 'skipped',
        id: change.id,
        name: change.name ?? '',
        amount: change.amount ?? 0,
        category: change.type === 'PAY' ? 'INCOME' : change.category,
        categoryDetailed: change.category_detailed,
      }
      results.value.set(change.id, result)
      await announce(result)
      if (accepted) props.onChanged?.()
    } else {
      answerError.value = 'Something changed since this was loaded. Here’s what it is now.'
    }
  } catch {
    answerError.value = 'We couldn’t save that. Please try again.'
  } finally {
    changing = false
  }
}

/** Takes an answer back: off the plan, and for a guess, back to being one. */
async function undoResult(id: string, result: Result) {
  if (changing) return
  changing = true
  answerError.value = ''
  try {
    if (result.state === 'added' || result.state === 'skipped') {
      await undoPlan(id, result.state === 'added')
    }
    results.value.delete(id)
    confirmed.value.delete(id)
    said.value = ''
    if (result.guess) await answer(result.guess, null)
    else if (result.state === 'added') props.onChanged?.()
  } catch {
    answerError.value = 'We couldn’t undo that. Please try again.'
  } finally {
    changing = false
  }
}

const resultId = (key: string) => `recurring-result-${key}`

/** Says what came of an answer, and keeps the keyboard's place now that its button is gone. */
async function announce(result: Result) {
  const place = placeOfResult(result)
  said.value = `${resultTitle(result)}. ${
    place ? `${place.amount} under ${place.line}` : resultDetail(result)
  }`
  await nextTick()
  if (document.activeElement && document.activeElement !== document.body) return
  document.getElementById(resultId(result.id))?.focus()
}

function resultTitle({ state, name }: Result) {
  switch (state) {
    case 'adding':
      return `Adding ${name}…`
    case 'added':
      return `${name} is in your plan`
    case 'noted':
      return `${name} repeats`
    case 'pay':
      return `${name} is your pay`
    case 'updated':
      return 'Your plan has your new pay'
    case 'skipped':
      return `${name || 'Your pay'} stays ${name ? 'out of your plan' : 'as it is in your plan'}`
  }
}

function resultDetail({ state, amount }: Result) {
  const monthly = `${formatPlanAmount(roundCents(amount))} a month`
  if (state === 'noted') return `${monthly}, filled in when you make your plan`
  if (state === 'skipped') return 'We’ll ask again if the amount changes'
  return monthly
}

/** What came of it, under the name alone on phones. */
function resultBrief({ state }: Result) {
  return {
    adding: 'Adding to your plan…',
    added: 'In your plan',
    noted: 'Saved for your plan',
    pay: 'Marked as your pay',
    updated: 'Updated in your plan',
    skipped: 'Left as it is',
  }[state]
}

/** "$89 a month under Gym" */
function placeOfResult({ state, id, amount }: Result) {
  const place = state === 'added' ? onPlan.value.get(id) : undefined
  return place && { ...place, amount: `${formatPlanAmount(roundCents(amount))} a month` }
}

const canUndo = ({ state }: Result) => state !== 'adding' && state !== 'updated'

/**
 * Where an answer leaves a row. With the answer forgotten, one of Plaid's streams is recurring
 * again and one of Jev's candidates is a guess again; only candidates carry a probability.
 */
function answered(stream: RecurringStream, repeats: boolean | null): RecurringStatus {
  const fromPlaid = !('probability' in stream)
  if (repeats === false) return 'DISMISSED'
  if (fromPlaid) return 'DETECTED'
  return repeats ? 'CONFIRMED' : 'SUGGESTED'
}

function setStatus(stream: RecurringStream, status: RecurringStatus) {
  rows.value = rows.value.map((row) =>
    row.stream_id === stream.stream_id ? { ...row, status } : row,
  )
}

watch(
  () => props.accountId,
  () => load(),
  { immediate: true },
)
defineExpose({
  refresh: () => {
    // What came of earlier answers was for that visit.
    for (const [id, result] of results.value) {
      if (result.state !== 'adding') results.value.delete(id)
    }
    confirmed.value.clear()
    return load(!error.value && rows.value.length > 0)
  },
})

/**
 * Plaid's streams and Jev's candidates together, answered or not. A quiet load swaps the rows
 * in place, without the list giving way to a loading state.
 */
async function load(quiet = false) {
  const request = ++latestRequest
  loading.value = !quiet
  if (!quiet) error.value = ''
  try {
    const [streams, candidates] = await Promise.all([
      getRecurringTransactions(props.accountId, STREAM_LIMIT, true),
      // Candidates are only guesses, so Plaid's streams still show when they can't be loaded.
      getRecurringCandidates(props.accountId).catch(() => []),
      // The list is worth showing without the plan, and says so when it can't be compared.
      props.inDialog ? undefined : loadPlanChanges(),
    ])
    if (request !== latestRequest) return
    rows.value = [...streams, ...candidates]
    // What's beside the list follows along, and stays as it was if it's no longer listed.
    const again = rows.value.find((row) => row.stream_id === picked.value?.stream_id)
    if (again) picked.value = again
  } catch {
    // A quiet load that fails leaves what's on screen; it was only catching up.
    if (request === latestRequest && !quiet) {
      error.value = 'We couldn’t load your recurring transactions.'
    }
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

/** "$30 a month · $360 a year"; only a subscription's year adds up to something surprising. */
function totalText(group: RecurringGroup) {
  if (group.monthly == null) return ''
  const monthly = `${formatWholeDollars(group.monthly)} a month`
  return group.id === 'subscriptions'
    ? `${monthly} · ${formatWholeDollars(group.monthly * 12)} a year`
    : monthly
}

/** When it's next due, or when it was last paid if that can't be told. */
function when(stream: RecurringStream) {
  if (stream.next_date) return `Next ${formatDay(stream.next_date)}`
  return stream.last_date ? `Last ${formatDay(stream.last_date)}` : ''
}

/** On phones, the date goes under the amount, with how often only when it isn't monthly. */
function dueShort(stream: RecurringStream) {
  const date = stream.next_date ? formatDay(stream.next_date) : when(stream)
  const often = stream.frequency === 'MONTHLY' ? '' : frequencyLabel(stream.frequency)
  return [often, date].filter(Boolean).join(' · ') || frequencyLabel(stream.frequency)
}

/** Whether a payment's place on the plan only repeats its group's heading. */
function saysItself(stream: RecurringStream, group: RecurringGroup) {
  const line = planPlace(stream)?.line
  return line === 'Income' || (group.id === 'subscriptions' && line === group.title)
}

function yours(stream: RecurringStream) {
  return formatStreamAmount({ ...stream, amount: yourAmount(stream) })
}

/**
 * Where a payment is on the saved plan, or that it isn't, which stands out while that's waiting
 * on the user. Undefined when there's no plan to compare with.
 */
function planPlace(
  stream: RecurringStream,
): { line: string; bucket?: SpendingPlanBucket; missing?: boolean } | undefined {
  if (!plan.value) return undefined
  const place = onPlan.value.get(stream.stream_id)
  if (place) return { line: place.line, bucket: place.bucket }
  if (stream.is_inflow) return stream.category === 'TRANSFER_IN' ? undefined : { line: 'Income' }
  if (stream.category_detailed === CARD_PAYMENT) return undefined
  return {
    line: 'Not in your plan',
    missing: plan.value.changes.some(
      (change) =>
        change.id === stream.stream_id ||
        (change.type === 'ADD' &&
          rows.value.some((row) => row.stream_id === change.id && isSameBill(row, stream))),
    ),
  }
}

/** One bill paid twice a month can be two streams, which the plan asks about once. */
function isSameBill(a: RecurringStream, b: RecurringStream) {
  return (
    a.merchant_key != null &&
    a.merchant_key === b.merchant_key &&
    a.kind === b.kind &&
    recurringLabel(a).toLowerCase() === recurringLabel(b).toLowerCase()
  )
}

/** The line it would be on, unless that or its group already says so, and the user's part of it. */
function meta(stream: RecurringStream) {
  return [
    plan.value || stream.plan_line === 'Subscriptions' ? '' : stream.plan_line,
    stream.share_percent < 100 ? `Your ${stream.share_percent}%` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function question(stream: RecurringStream) {
  const name = recurringLabel(stream)
  if (onPhone.value) return name
  return stream.kind === 'PAYCHECK' ? `Is ${name} your pay?` : `Does ${name} repeat?`
}

/** "$89.00 · Looks monthly" */
function guess(stream: RecurringStream) {
  if (onPhone.value) {
    const amount = formatPlanAmount(roundCents(Math.abs(yourAmount(stream))))
    if (stream.kind === 'PAYCHECK') return `Is this your pay? ${amount}`
    return stream.frequency === 'UNKNOWN'
      ? `Repeats at ${amount}?`
      : `Repeats ${frequencyLabel(stream.frequency).toLowerCase()} at ${amount}?`
  }
  const often = stream.frequency === 'UNKNOWN' ? '' : frequencyLabel(stream.frequency).toLowerCase()
  const looks = [yours(stream), often ? `Looks ${often}` : ''].filter(Boolean).join(' · ')
  return plan.value && !stream.is_inflow ? `${looks}. Yes adds it to your plan.` : looks
}
</script>

<template>
  <div :class="{ 'beside-panel': !overlaid && panelVisible }">
    <div class="recurring" :class="{ 'recurring-in-dialog': inDialog }">
      <div v-if="error" class="notice">
        <Message severity="error">{{ error }}</Message>
        <Button label="Try again" severity="secondary" @click="load()" />
      </div>

      <div v-else-if="loading" role="status" aria-label="Loading recurring">
        <SkeletonRows :rows="6" />
      </div>

      <template v-else>
        <Message v-if="answerError" severity="error">{{ answerError }}</Message>

        <p v-if="goesOut != null" class="goes-out">
          <span class="goes-out-amount">{{ formatWholeDollars(goesOut) }}</span>
          <span class="goes-out-label">goes out a month</span>
          <span v-if="inPlanText" class="in-plan">
            {{ inPlanText }}
            <RouterLink class="hit-area" to="/spending-plan">your spending plan</RouterLink>
          </span>
          <span v-else-if="plan === null" class="in-plan">
            <RouterLink class="hit-area" to="/spending-plan">Make a spending plan</RouterLink> with
            these filled in
          </span>
          <span v-else-if="planFailed && !inDialog" class="in-plan">
            We couldn’t check your spending plan.
            <button type="button" class="retry hit-area" @click="loadPlanChanges">Try again</button>
          </span>
        </p>

        <section v-if="asks.length" class="panel guesses" aria-label="For you to answer">
          <ul class="rows">
            <template v-for="ask in shownAsks" :key="ask.key">
              <ActionRow v-if="ask.stream">
                <template #icon>
                  <PayeeIcon
                    :category="ask.stream.category"
                    :category-detailed="ask.stream.category_detailed"
                  />
                </template>
                <template #title>
                  <button
                    type="button"
                    class="question"
                    :aria-haspopup="overlaid ? 'dialog' : undefined"
                    @click="pick(ask.stream)"
                  >
                    {{ question(ask.stream) }}
                  </button>
                </template>
                {{ guess(ask.stream) }}
                <template #actions>
                  <Button
                    label="Yes"
                    size="small"
                    :aria-label="
                      ask.stream.kind === 'PAYCHECK'
                        ? `Yes, ${recurringLabel(ask.stream)} is my pay`
                        : `Yes, ${recurringLabel(ask.stream)} repeats`
                    "
                    @click="answer(ask.stream, true)"
                  />
                  <Button
                    label="No"
                    size="small"
                    severity="secondary"
                    :aria-label="
                      ask.stream.kind === 'PAYCHECK'
                        ? `No, ${recurringLabel(ask.stream)} isn’t my pay`
                        : `No, ${recurringLabel(ask.stream)} doesn’t repeat`
                    "
                    @click="answer(ask.stream, false)"
                  />
                </template>
              </ActionRow>
              <PlanChangeRow
                v-else-if="ask.change"
                :change="ask.change"
                :lines="planLines"
                names-line
                @accept="answerChange(ask.change, true, $event)"
                @ignore="answerChange(ask.change, false)"
              />
              <ActionRow v-else-if="ask.result" :id="resultId(ask.key)" tabindex="-1">
                <template #icon>
                  <PayeeIcon
                    :category="ask.result.category"
                    :category-detailed="ask.result.categoryDetailed"
                  />
                </template>
                <template #title>{{
                  onPhone ? ask.result.name || 'Your pay' : resultTitle(ask.result)
                }}</template>
                <PlanPlace
                  v-if="placeOfResult(ask.result)"
                  v-bind="placeOfResult(ask.result)!"
                  :amount="onPhone ? 'In your plan' : placeOfResult(ask.result)!.amount"
                />
                <template v-else>{{
                  onPhone ? resultBrief(ask.result) : resultDetail(ask.result)
                }}</template>
                <template v-if="canUndo(ask.result)" #actions>
                  <Button
                    label="Undo"
                    size="small"
                    severity="secondary"
                    :aria-label="`Undo: ${resultTitle(ask.result)}`"
                    @click="undoResult(ask.key, ask.result)"
                  />
                </template>
              </ActionRow>
            </template>
          </ul>
          <Button
            v-if="asks.length > ASKS_SHOWN"
            :label="showsAllAsks ? 'Show fewer' : `Show all ${asks.length}`"
            class="more"
            size="small"
            severity="secondary"
            text
            :aria-expanded="showsAllAsks"
            @click="showsAllAsks = !showsAllAsks"
          />
        </section>
        <p class="visually-hidden" role="status">{{ said }}</p>

        <p v-if="!groups.length" class="empty">
          No recurring transactions found yet. Plaid can take up to a day to find them after you
          link a bank.
        </p>
        <div v-else class="columns" :class="{ 'columns-two': columns.length > 1 }">
          <div v-for="(column, index) in columns" :key="index" class="column">
            <section
              v-for="group in column"
              :key="group.id"
              :aria-labelledby="`recurring-${group.id}`"
            >
              <header class="group-heading">
                <h2 :id="`recurring-${group.id}`" class="card-title">{{ group.title }}</h2>
                <span class="group-total">{{ totalText(group) }}</span>
              </header>
              <ul class="rows">
                <li v-for="row in group.streams" :key="row.stream_id">
                  <button
                    type="button"
                    class="row"
                    :class="{ 'row-picked': isPicked(row) }"
                    :aria-haspopup="overlaid ? 'dialog' : undefined"
                    :aria-pressed="overlaid ? undefined : isPicked(row)"
                    @click="pick(row)"
                  >
                    <PayeeIcon
                      :category="row.category"
                      :category-detailed="row.category_detailed"
                    />
                    <span class="text">
                      <span class="name">{{ recurringLabel(row) }}</span>
                      <span class="meta">
                        <PlanPlace
                          v-if="planPlace(row) && !(onPhone && saysItself(row, group))"
                          class="meta-part"
                          v-bind="planPlace(row)!"
                        />
                        <span v-if="meta(row)" class="meta-part">{{ meta(row) }}</span>
                        <span v-if="when(row) && !onPhone" class="meta-part when-under">{{
                          when(row)
                        }}</span>
                      </span>
                    </span>
                    <span class="when-beside" aria-hidden="true">{{ when(row) }}</span>
                    <span class="figures">
                      <span class="amount" :class="{ 'amount-in': row.amount < 0 }">
                        {{ yours(row) }}
                      </span>
                      <span class="meta">{{
                        onPhone ? dueShort(row) : frequencyLabel(row.frequency)
                      }}</span>
                    </span>
                  </button>
                </li>
              </ul>
            </section>
          </div>
        </div>

        <section v-if="dismissed.length">
          <button
            type="button"
            class="dismissed-toggle"
            :aria-expanded="showsDismissed"
            aria-controls="recurring-dismissed"
            @click="showsDismissed = !showsDismissed"
          >
            Not recurring ({{ dismissed.length }})
            <ChevronDown :size="14" aria-hidden="true" />
          </button>
          <ul v-if="showsDismissed" id="recurring-dismissed" class="rows">
            <li v-for="row in dismissed" :key="row.stream_id" class="guess">
              <PayeeIcon :category="row.category" :category-detailed="row.category_detailed" />
              <span class="text">
                <span class="name">{{ recurringLabel(row) }}</span>
                <span class="meta">
                  {{
                    [yours(row), row.last_date && `Last ${formatDay(row.last_date)}`]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </span>
              </span>
              <Button
                label="Undo"
                size="small"
                severity="secondary"
                :aria-label="`Undo dismissing ${recurringLabel(row)}`"
                @click="answer(row, null)"
              />
            </li>
          </ul>
        </section>
      </template>
    </div>
    <TransactionPanel
      v-model:visible="panelVisible"
      :stream="picked"
      :accounts="accounts"
      :docked="!overlaid"
      @changed="onPanelChanged"
    />
  </div>
</template>

<style scoped>
.recurring {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem;
  max-width: 84rem;
  container-type: inline-size;
}

/* The scrollbar sits in the dialog's padding, with room for it up front so amounts don't shift. */
.recurring-in-dialog {
  align-content: start;
  height: 100%;
  margin-right: -1rem;
  padding-right: 1rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
}

.recurring :deep(.p-message) {
  margin: 0;
}

.notice {
  display: grid;
  justify-items: start;
  gap: 0.75rem;
}

.goes-out {
  display: grid;
  margin: 0;
}

.goes-out-amount {
  font-size: var(--text-2xl);
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.goes-out-label {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.in-plan {
  margin-top: 0.5rem;
  color: var(--app-text-secondary);
}

.in-plan :is(a, .retry) {
  padding: 0;
  color: var(--app-text);
  font: inherit;
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
  background: none;
  border: 0;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip-path: inset(50%);
}

.guesses {
  padding: 0.375rem 1.125rem;
}

.columns,
.column {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2rem;
  align-content: start;
}

@container (min-width: 50rem) {
  .columns-two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2.5rem;
  }
}

.group-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--app-divider);
}

.group-total {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.group-heading + .rows {
  margin-top: 0.375rem;
}

/* The highlight reaches past the text. */
.row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: calc(100% + 1rem);
  min-height: 3.5rem;
  margin: 0 -0.5rem;
  padding: 0.5rem;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-control);
}

.row:hover,
.row:active {
  background: var(--app-inset);
}

.row-picked,
.row-picked:hover {
  background: var(--app-inset-hover);
}

.row:focus-visible {
  outline-offset: -2px;
}

.text {
  display: grid;
  flex: 1;
  gap: 0.125rem;
  justify-items: start;
  min-width: 0;
}

.name {
  max-width: 100%;
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta,
.when-beside {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.meta-part {
  white-space: nowrap;
}

.meta-part + .meta-part::before {
  content: ' · ';
}

/* When it's due has a column of its own where there's room, and joins the second line elsewhere. */
.when-beside {
  display: none;
  flex: none;
  width: 5rem;
}

@container (min-width: 36rem) {
  .when-beside {
    display: block;
  }

  .when-under {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}

.figures {
  display: grid;
  flex: none;
  gap: 0.125rem;
  min-width: 6rem;
  text-align: right;
}

.amount {
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.amount-in {
  color: var(--app-success);
}

.guess {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.5rem;
  padding: 0.5rem 0;
}

.guess + .guess {
  border-top: 1px solid var(--app-divider);
}

.guesses [tabindex='-1']:focus:not(:focus-visible) {
  outline: none;
}

/* The question opens the payee, for someone who needs to see its payments to answer. */
.question {
  padding: 0;
  color: inherit;
  font: inherit;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
}

.question:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.more {
  margin: 0 0 0.375rem -0.625rem;
}

.empty {
  margin: 0.5rem 0;
  color: var(--app-text-secondary);
  line-height: 1.65;
}

.dismissed-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  min-height: var(--app-control-height-sm);
  padding: 0;
  color: var(--app-text-secondary);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
  background: none;
  border: 0;
}

.dismissed-toggle:hover {
  color: var(--app-text);
}

.dismissed-toggle svg {
  transition: transform 120ms ease;
}

.dismissed-toggle[aria-expanded='false'] svg {
  transform: rotate(-90deg);
}

@media (max-width: 900px), (pointer: coarse) {
  .dismissed-toggle {
    min-height: var(--app-touch-target);
  }

  /* The question's target takes in the line under it. */
  .question::after {
    position: absolute;
    inset: -0.25rem 0;
    content: '';
  }
}

@media (prefers-reduced-motion: reduce) {
  .dismissed-toggle svg {
    transition: none;
  }
}
</style>
