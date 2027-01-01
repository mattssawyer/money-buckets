<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ChevronDown } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import PayeeIcon from './PayeeIcon.vue'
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
import { frequencyLabel, formatStreamAmount, recurringLabel, yourAmount } from '../api/plaidLabels'
import { formatDay } from '../investments/history'
import { formatWholeDollars } from '../money'
import { recurringGroups, type RecurringGroup } from '../spending/recurringGroups'
import { NARROW_QUERY, useMediaQuery } from '../useMediaQuery'

/** The most streams the server sends. */
const STREAM_LIMIT = 50
/** Guesses shown before the rest wait behind a button. */
const GUESSES_SHOWN = 3

/**
 * What repeats, by what it's for. Guesses waiting on an answer come first, and what the user ruled
 * out is folded away last. Picking one shows it beside the list, or over it on narrower screens.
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
const overlaid = computed(() => props.inDialog || narrow.value)
const showsAllGuesses = ref(false)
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
const shownGuesses = computed(() =>
  showsAllGuesses.value ? guesses.value : guesses.value.slice(0, GUESSES_SHOWN),
)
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
  let saved = false
  try {
    if (repeats === null) await undoRecurringAnswer(payee)
    else await answerRecurringCandidate(payee, repeats)
    saved = true
  } catch {
    setStatus(stream, previous)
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
defineExpose({ refresh: () => load(!error.value && rows.value.length > 0) })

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

function yours(stream: RecurringStream) {
  return formatStreamAmount({ ...stream, amount: yourAmount(stream) })
}

/** What it's on in the plan, unless its group already says so, and the user's part of it. */
function meta(stream: RecurringStream) {
  return [
    stream.plan_line === 'Subscriptions' ? '' : stream.plan_line,
    stream.share_percent < 100 ? `Your ${stream.share_percent}%` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function question(stream: RecurringStream) {
  const name = recurringLabel(stream)
  return stream.kind === 'PAYCHECK' ? `Is ${name} your pay?` : `Does ${name} repeat?`
}

/** "$89.00 · Looks monthly" */
function guess(stream: RecurringStream) {
  const often = stream.frequency === 'UNKNOWN' ? '' : frequencyLabel(stream.frequency).toLowerCase()
  return [yours(stream), often ? `Looks ${often}` : ''].filter(Boolean).join(' · ')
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
        </p>

        <section v-if="guesses.length" class="panel guesses" aria-label="Possibly recurring">
          <ul class="rows">
            <li v-for="row in shownGuesses" :key="row.stream_id" class="guess">
              <PayeeIcon :category="row.category" :category-detailed="row.category_detailed" />
              <span class="text">
                <button
                  type="button"
                  class="question"
                  :aria-haspopup="overlaid ? 'dialog' : undefined"
                  @click="pick(row)"
                >
                  {{ question(row) }}
                </button>
                <span class="meta">{{ guess(row) }}</span>
              </span>
              <span class="answers">
                <Button
                  label="Yes"
                  size="small"
                  :aria-label="
                    row.kind === 'PAYCHECK'
                      ? `Yes, ${recurringLabel(row)} is my pay`
                      : `Yes, ${recurringLabel(row)} repeats`
                  "
                  @click="answer(row, true)"
                />
                <Button
                  label="No"
                  size="small"
                  severity="secondary"
                  :aria-label="
                    row.kind === 'PAYCHECK'
                      ? `No, ${recurringLabel(row)} isn’t my pay`
                      : `No, ${recurringLabel(row)} doesn’t repeat`
                  "
                  @click="answer(row, false)"
                />
              </span>
            </li>
          </ul>
          <Button
            v-if="guesses.length > GUESSES_SHOWN"
            :label="showsAllGuesses ? 'Show fewer' : `Show all ${guesses.length}`"
            class="more"
            size="small"
            severity="secondary"
            text
            :aria-expanded="showsAllGuesses"
            @click="showsAllGuesses = !showsAllGuesses"
          />
        </section>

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
                        <span v-if="meta(row)" class="meta-part">{{ meta(row) }}</span>
                        <span v-if="when(row)" class="meta-part when-under">{{ when(row) }}</span>
                      </span>
                    </span>
                    <span class="when-beside" aria-hidden="true">{{ when(row) }}</span>
                    <span class="figures">
                      <span class="amount" :class="{ 'amount-in': row.amount < 0 }">
                        {{ yours(row) }}
                      </span>
                      <span class="meta">{{ frequencyLabel(row.frequency) }}</span>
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

.answers {
  display: flex;
  flex: none;
  gap: 0.5rem;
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
  .guess .text {
    position: relative;
  }

  .question::after {
    position: absolute;
    inset: -0.25rem 0;
    content: '';
  }
}

@media (max-width: 640px) {
  /* A guess's Yes and No go under it, where there's room for them. */
  .guess:has(.answers) {
    flex-wrap: wrap;
  }

  .answers {
    flex-basis: 100%;
  }

  .answers .p-button {
    flex: 1;
    min-height: var(--app-touch-target);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dismissed-toggle svg {
    transition: none;
  }
}
</style>
