<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { X } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import AppDialog from './AppDialog.vue'
import InfoTip from './InfoTip.vue'
import PayeeIcon from './PayeeIcon.vue'
import {
  answerRecurringCandidate,
  correctPayee,
  getPayeeTransactions,
  getRecurringCandidates,
  getRecurringTransactions,
  setTransactionCounting,
  undoPayeeCorrection,
  undoRecurringAnswer,
  type PayeeRef,
  type PlaidAccount,
  type PlaidTransaction,
  type RecurringStream,
  type SpendingBucket,
} from '../api/PlaidService'
import {
  BUCKET_STYLES,
  FREQUENCIES,
  SPENDING_CATEGORIES,
  categoryLabel,
  formatStreamAmount,
  formatTransactionAmount,
  frequencyLabel,
  recurringLabel,
  transactionLabel,
  yourAmount,
} from '../api/plaidLabels'
import { accountLabel } from '../accounts/useSelectedAccount'
import { formatDay } from '../investments/history'
import { formatMoney } from '../money'

/**
 * One transaction, or one recurring payment, and everything the user can set about it: what holds
 * for every transaction with its payee, then what's only about this one. Each choice saves as it's
 * made, with an undo. It sits beside the list it was picked from, or in a dialog without room.
 */
const visible = defineModel<boolean>('visible', { required: true })
const { transaction, stream, docked, accounts } = defineProps<{
  transaction?: PlaidTransaction
  /** A recurring payment, in place of a single transaction. */
  stream?: RecurringStream
  /** Beside a list, rather than over the page. */
  docked?: boolean
  /** To name the account; left out when that isn't known. */
  accounts?: readonly PlaidAccount[]
}>()
const emit = defineEmits<{
  /** Something was saved, so what's on screen should load again. */
  changed: []
}>()

/** The buckets spending can be moved to, in the plan's order. */
const BUCKETS: SpendingBucket[] = [
  'FIXED_COSTS',
  'GUILT_FREE',
  'SAVINGS',
  'INVESTMENTS',
  'NOT_COUNTED',
]
const OTHERS_SHOWN = 3
/** The most the server sends at once. */
const OTHERS_LIMIT = 100

const id = useId()
/** Everything with the payee, newest first; undefined until loaded. */
const related = ref<PlaidTransaction[]>()
const relatedTotal = ref(0)
const relatedFailed = ref(false)
const showsAll = ref(false)
/** How often a transaction's payee repeats, when it's known to. */
const schedule = ref<RecurringStream>()
/** What a save changed about a transaction Plaid named nobody on, which can't be loaded again. */
const counted = ref<Pick<PlaidTransaction, 'excluded' | 'future_excluded'>>()

const saving = ref(false)
const error = ref('')
const undo = ref<() => Promise<void>>()

const subject = computed(() => stream?.stream_id ?? transaction?.transaction_id)
const payee = computed<PayeeRef | undefined>(() => {
  const kind = stream ? stream.kind : transaction?.payee_kind
  const key = stream ? stream.merchant_key : transaction?.payee_key
  return kind && key ? { kind, merchant_key: key } : undefined
})
/** The transaction as the server last had it, or for a recurring payment its latest one. */
const current = computed<PlaidTransaction | undefined>(() => {
  if (stream) return related.value?.[0]
  if (!transaction) return undefined
  const loaded = related.value?.find((each) => each.transaction_id === transaction.transaction_id)
  return loaded ?? { ...transaction, ...counted.value }
})
const others = computed(() =>
  (related.value ?? []).filter((each) => stream || each.transaction_id !== subject.value),
)
const othersTotal = computed(() => Math.max(relatedTotal.value - (stream ? 0 : 1), 0))
const shownOthers = computed(() =>
  showsAll.value ? others.value : others.value.slice(0, OTHERS_SHOWN),
)

const name = computed(() => {
  if (stream) return recurringLabel(stream)
  return transaction ? transactionLabel(transaction) : ''
})
const isPay = computed(() => payee.value?.kind === 'PAYCHECK')
// Spending has a bucket and category; money coming in only has whether it repeats.
const isSpending = computed(
  () => payee.value?.kind === 'BILL' && (stream ?? transaction)!.amount > 0,
)
const corrected = computed(
  () => !!current.value && (current.value.bucket_corrected || current.value.category_corrected),
)

const amount = computed(() => {
  if (stream) return formatStreamAmount(stream)
  return transaction ? formatTransactionAmount(transaction) : ''
})
const share = computed(() => {
  const entry = stream ?? transaction
  if (!entry || entry.share_percent === 100) return ''
  const yours = formatMoney(Math.abs(yourAmount(entry)), entry.iso_currency_code ?? 'USD')
  return `Your ${entry.share_percent}% is ${yours}`
})
const detail = computed(() => {
  const entry = stream ?? transaction
  const account = accounts?.find((each) => each.account_id === entry?.account_id)
  let when = ''
  if (transaction && !stream) when = formatDate(transaction.date)
  else if (stream?.next_date) when = `Next ${formatDay(stream.next_date)}`
  else if (stream?.last_date) when = `Last ${formatDate(stream.last_date)}`
  return [when, transaction?.pending ? 'Pending' : '', account ? accountLabel(account) : '']
    .filter(Boolean)
    .join(' · ')
})

const categories = computed(() => {
  const chosen = current.value?.category
  // Keep whatever Plaid said on the list, even a category it added after this list was written.
  return chosen && !SPENDING_CATEGORIES.includes(chosen)
    ? [chosen, ...SPENDING_CATEGORIES]
    : SPENDING_CATEGORIES
})

const repeatsFrom = computed(() => stream ?? schedule.value)
const recurring = computed(() => repeatsFrom.value?.status ?? current.value?.recurring ?? null)
/** The choice showing under Repeats: a frequency, YES when it isn't known, NO, or none yet. */
const repeatsNow = computed(() => {
  if (recurring.value === 'DISMISSED') return 'NO'
  if (recurring.value === 'DETECTED' || recurring.value === 'CONFIRMED') {
    return repeatsFrom.value?.frequency ?? 'YES'
  }
  return ''
})
const frequencies = computed(() => {
  const chosen = repeatsNow.value
  // Keep whatever Plaid said on the list, even a frequency the user can't pick, like unknown.
  return ['', 'YES', 'NO', ...FREQUENCIES].includes(chosen) ? FREQUENCIES : [chosen, ...FREQUENCIES]
})
/** What the user said earlier can be taken back: first how often, then whether it repeats. */
const resetLabel = computed(() => {
  if (repeatsFrom.value?.frequency_set) return 'Work out how often'
  return recurring.value === 'CONFIRMED' || recurring.value === 'DISMISSED' ? 'Clear my answer' : ''
})
const repeatsNote = computed(() => {
  const source = repeatsFrom.value?.frequency_set
    ? 'You’ve set how often yourself.'
    : `How often is worked out from when ${name.value} has been paid.`
  return `${source} Your spending plan uses it to turn the amount into a monthly one.`
})

// What the controls show. They follow the server, and go back to it when a save fails.
const bucket = ref('')
const category = ref('')
const repeats = ref('')
const counts = ref(true)
const countsFuture = ref(true)
function showClassification() {
  bucket.value = current.value?.bucket ?? ''
  category.value = current.value?.category ?? ''
  counts.value = !current.value?.excluded
  countsFuture.value = !current.value?.future_excluded
}
function showRepeats() {
  repeats.value = repeatsNow.value
}
watch(current, showClassification, { immediate: true })
watch(repeatsNow, showRepeats, { immediate: true })

// Only the newest request may fill the panel, in case another row is picked mid-flight.
let latest = 0
watch(
  [subject, visible],
  ([next, open], [before] = [undefined, false]) => {
    if (!open || !next) return
    if (next !== before) {
      related.value = undefined
      schedule.value = undefined
      counted.value = undefined
    }
    showsAll.value = false
    error.value = ''
    undo.value = undefined
    void load()
  },
  { immediate: true },
)

async function load() {
  const request = ++latest
  const asked = payee.value
  relatedFailed.value = false
  if (!asked) return
  try {
    const page = await getPayeeTransactions(asked, OTHERS_LIMIT)
    if (request !== latest) return
    related.value = page.transactions
    relatedTotal.value = page.total
    if (!stream) await loadSchedule(asked, request)
  } catch {
    if (request === latest && !related.value) relatedFailed.value = true
  }
}

/** Without it, a payee that repeats still says so, only not how often. */
async function loadSchedule(asked: PayeeRef, request: number) {
  const status = current.value?.recurring
  if (status !== 'DETECTED' && status !== 'CONFIRMED') {
    schedule.value = undefined
    return
  }
  try {
    const found = (await Promise.all([getRecurringTransactions(), getRecurringCandidates()]))
      .flat()
      .find((each) => each.kind === asked.kind && each.merchant_key === asked.merchant_key)
    if (request === latest) schedule.value = found
  } catch {
    // It can still be answered.
  }
}

/** Saves a choice, then offers to put back what was there before. */
async function save(change: () => Promise<void>, putBack?: () => Promise<void>) {
  const saved = subject.value
  saving.value = true
  error.value = ''
  undo.value = undefined
  try {
    await change()
    emit('changed')
    // Another row may have been picked while this one saved.
    if (subject.value !== saved) return
    await load()
    if (subject.value === saved) undo.value = putBack
  } catch {
    if (subject.value !== saved) return
    error.value = 'We couldn’t save that. Please try again.'
    showClassification()
    showRepeats()
  } finally {
    saving.value = false
  }
}

function undoLast() {
  if (undo.value) void save(undo.value)
}

/**
 * Saves the bucket and category for every charge from the payee. A part the user didn't touch and
 * hadn't corrected before stays automatic, so sorting and Plaid keep deciding it.
 */
function saveCorrection() {
  const before = current.value
  const key = payee.value?.merchant_key
  if (!before || !key) return
  const newBucket =
    bucket.value !== (before.bucket ?? '') || before.bucket_corrected ? bucket.value : ''
  const newCategory =
    category.value !== (before.category ?? '') || before.category_corrected ? category.value : ''
  void save(
    () => correctPayee(key, (newBucket || null) as SpendingBucket | null, newCategory || null),
    () => restoreCorrection(key, before),
  )
}

function restoreCorrection(key: string, before: PlaidTransaction) {
  if (!before.bucket_corrected && !before.category_corrected) return undoPayeeCorrection(key)
  return correctPayee(
    key,
    before.bucket_corrected ? before.bucket : null,
    before.category_corrected ? before.category : null,
  )
}

function resetCorrection() {
  const before = current.value
  const key = payee.value?.merchant_key
  if (!before || !key) return
  void save(
    () => undoPayeeCorrection(key),
    () => restoreCorrection(key, before),
  )
}

function saveRepeats() {
  const target = payee.value
  const choice = repeats.value
  if (!target || choice === repeatsNow.value) return
  // Taking an answer back can leave what shows as it was.
  if (choice === 'RESET') showRepeats()
  const status = recurring.value
  const chosen = repeatsFrom.value?.frequency_set ? repeatsFrom.value.frequency : null
  void save(
    () => {
      if (choice === 'NO') return answerRecurringCandidate(target, false)
      if (choice === 'YES') return answerRecurringCandidate(target, true)
      // One of Plaid's streams needs no answer; a payee the user confirmed keeps its yes.
      if (choice === 'RESET') {
        return chosen && status === 'CONFIRMED'
          ? answerRecurringCandidate(target, true)
          : undoRecurringAnswer(target)
      }
      // Saying how often a payee is paid says it repeats, too.
      return answerRecurringCandidate(target, true, choice)
    },
    () => {
      if (status === 'DISMISSED') return answerRecurringCandidate(target, false)
      if (chosen) return answerRecurringCandidate(target, true, chosen)
      if (status === 'CONFIRMED') return answerRecurringCandidate(target, true)
      return undoRecurringAnswer(target)
    },
  )
}

interface Counting {
  excluded: boolean
  futureExcluded: boolean
}

function saveCounting() {
  const before = current.value
  if (!before || stream) return
  const from = { excluded: !!before.excluded, futureExcluded: !!before.future_excluded }
  const to = { excluded: !counts.value, futureExcluded: !countsFuture.value }
  const change = (a: Counting, b: Counting) => async () => {
    await setCounting(before.transaction_id, a, b)
    counted.value = { excluded: b.excluded, future_excluded: b.futureExcluded }
  }
  void save(change(from, to), change(to, from))
}

/** A rule for future transactions is set along with this one's own, so the two can take two steps. */
async function setCounting(transactionId: string, from: Counting, to: Counting) {
  if (from.futureExcluded === to.futureExcluded) {
    return setTransactionCounting(transactionId, to.excluded, false)
  }
  await setTransactionCounting(transactionId, to.futureExcluded, true)
  if (to.excluded !== to.futureExcluded) {
    await setTransactionCounting(transactionId, to.excluded, false)
  }
}

// Beside a list, closing hands focus back to the row it was opened from, as a dialog does.
let openedFrom: Element | null = null
watch(
  subject,
  () => {
    if (docked) openedFrom = document.activeElement
  },
  { immediate: true },
)

function close() {
  visible.value = false
  if (openedFrom instanceof HTMLElement && openedFrom.isConnected) openedFrom.focus()
}

/** With the year only when it isn't this year. */
function formatDate(date: string) {
  return formatDay(date, Number(date.slice(0, 4)) !== new Date().getFullYear())
}
defineExpose({ refresh: load })
</script>

<template>
  <component
    :is="docked ? 'aside' : AppDialog"
    v-if="!docked || (visible && subject)"
    v-bind="
      docked
        ? { class: 'panel docked' }
        : {
            visible,
            'onUpdate:visible': (open: boolean) => (visible = open),
            class: 'bottom-sheet',
            style: { width: 'min(26rem, calc(100vw - 2rem))' },
          }
    "
    :aria-labelledby="`${id}-title`"
  >
    <template v-if="!docked" #header>
      <div class="heading">
        <PayeeIcon
          :logo-url="current?.logo_url"
          :category="current?.category ?? stream?.category ?? null"
          :category-detailed="current?.category_detailed ?? stream?.category_detailed ?? null"
        />
        <div class="heading-text">
          <!-- Opening focuses the title rather than ringing the close button. -->
          <h2 :id="`${id}-title`" class="title" tabindex="-1" autofocus>{{ name }}</h2>
          <p class="detail">{{ detail }}</p>
        </div>
      </div>
    </template>
    <template #default>
      <div v-if="docked" class="heading">
        <PayeeIcon
          :logo-url="current?.logo_url"
          :category="current?.category ?? stream?.category ?? null"
          :category-detailed="current?.category_detailed ?? stream?.category_detailed ?? null"
        />
        <div class="heading-text">
          <h2 :id="`${id}-title`" class="title">{{ name }}</h2>
          <p class="detail">{{ detail }}</p>
        </div>
        <Button
          class="close"
          severity="secondary"
          text
          size="small"
          aria-label="Close"
          @click="close"
        >
          <template #icon><X :size="18" :stroke-width="1.75" aria-hidden="true" /></template>
        </Button>
      </div>

      <div v-if="subject" class="body" :aria-busy="saving">
        <div class="figure">
          <p class="amount" :class="{ 'amount-in': (stream ?? transaction)!.amount < 0 }">
            {{ amount }}
          </p>
          <p class="saved" role="status">
            <template v-if="undo">
              Saved
              <button type="button" class="undo hit-area" :disabled="saving" @click="undoLast">
                Undo
              </button>
            </template>
          </p>
          <p v-if="share" class="share">{{ share }}</p>
        </div>
        <Message v-if="error" severity="error" size="small">{{ error }}</Message>

        <section v-if="payee" :aria-labelledby="`${id}-payee`">
          <h3 :id="`${id}-payee`" class="section-title">Every {{ name }} transaction</h3>
          <template v-if="isSpending && current">
            <label class="setting">
              <span>Bucket</span>
              <span class="choice">
                <span
                  v-if="bucket"
                  class="swatch"
                  :style="{ backgroundColor: BUCKET_STYLES[bucket as SpendingBucket].color }"
                  aria-hidden="true"
                />
                <select
                  v-model="bucket"
                  class="quiet-select"
                  :disabled="saving"
                  @change="saveCorrection"
                >
                  <option v-if="!current.bucket" value="" disabled>Not sorted yet</option>
                  <option v-for="option in BUCKETS" :key="option" :value="option">
                    {{ BUCKET_STYLES[option].label }}
                  </option>
                </select>
              </span>
            </label>
            <label class="setting">
              <span>Category</span>
              <select
                v-model="category"
                class="quiet-select"
                :disabled="saving"
                @change="saveCorrection"
              >
                <option v-if="!current.category" value="" disabled>Uncategorized</option>
                <option v-for="option in categories" :key="option" :value="option">
                  {{ categoryLabel(option) }}
                </option>
              </select>
            </label>
          </template>
          <template v-else-if="isSpending && !relatedFailed">
            <div v-for="row in 2" :key="row" class="setting" aria-hidden="true">
              <Skeleton width="4rem" height="0.75rem" />
              <Skeleton width="6rem" height="0.75rem" />
            </div>
          </template>
          <div class="setting">
            <span class="setting-name">
              <label :for="`${id}-repeats`">{{ isPay ? 'Regular pay' : 'Repeats' }}</label>
              <InfoTip v-if="repeatsFrom" label="About how often" :text="repeatsNote" />
            </span>
            <select
              :id="`${id}-repeats`"
              v-model="repeats"
              class="quiet-select"
              :disabled="saving"
              @change="saveRepeats"
            >
              <option v-if="!repeatsNow" value="" disabled>
                {{ recurring === 'SUGGESTED' ? 'Possibly' : 'Not set' }}
              </option>
              <option value="NO">No</option>
              <option v-if="['', 'YES', 'NO'].includes(repeatsNow)" value="YES">Yes</option>
              <option v-for="option in frequencies" :key="option" :value="option">
                {{ frequencyLabel(option) }}
              </option>
              <option v-if="resetLabel" value="RESET">{{ resetLabel }}</option>
            </select>
          </div>
          <Button
            v-if="corrected && isSpending"
            label="Reset bucket and category"
            class="reset"
            size="small"
            severity="secondary"
            text
            :disabled="saving"
            @click="resetCorrection"
          />
        </section>
        <p v-else-if="stream" class="note">
          Plaid didn’t say who this is paid to, so it can’t be changed here.
        </p>

        <section v-if="!stream && current" :aria-labelledby="`${id}-one`">
          <h3 :id="`${id}-one`" class="section-title">Just this one</h3>
          <label class="setting">
            <span>{{ isSpending ? 'Count it in spending' : 'Count it' }}</span>
            <input
              v-model="counts"
              type="checkbox"
              role="switch"
              class="switch"
              :disabled="saving"
              @change="saveCounting"
            />
          </label>
          <label v-if="payee && (current.excluded || current.future_excluded)" class="setting">
            <span>Count future ones</span>
            <input
              v-model="countsFuture"
              type="checkbox"
              role="switch"
              class="switch"
              :disabled="saving"
              @change="saveCounting"
            />
          </label>
        </section>

        <section v-if="payee" :aria-labelledby="`${id}-others`">
          <header class="others-heading">
            <h3 :id="`${id}-others`" class="section-title">
              {{ stream ? 'So far' : 'Other transactions' }}
            </h3>
            <Button
              v-if="others.length > OTHERS_SHOWN"
              :label="showsAll ? 'Show fewer' : `Show all ${othersTotal}`"
              size="small"
              severity="secondary"
              text
              :aria-expanded="showsAll"
              @click="showsAll = !showsAll"
            />
          </header>
          <div v-if="relatedFailed" class="note" role="status">
            We couldn’t load the others.
            <Button label="Try again" severity="secondary" size="small" text @click="load" />
          </div>
          <div v-else-if="!related" role="status" aria-label="Loading transactions">
            <div v-for="row in OTHERS_SHOWN" :key="row" class="other">
              <Skeleton width="3.5rem" height="0.75rem" />
              <Skeleton width="4rem" height="0.75rem" />
            </div>
          </div>
          <p v-else-if="!others.length" class="note">This is the only one so far.</p>
          <ul v-else class="others">
            <li v-for="other in shownOthers" :key="other.transaction_id" class="other">
              <span>
                {{ formatDate(other.date) }}
                <span v-if="other.excluded" class="other-note">Not counted</span>
              </span>
              <span class="other-amount" :class="{ 'amount-in': other.amount < 0 }">
                {{ formatTransactionAmount(other) }}
              </span>
            </li>
          </ul>
          <p v-if="showsAll && othersTotal > others.length" class="note">
            Showing the latest {{ others.length }}.
          </p>
        </section>
      </div>
    </template>
  </component>
</template>

<style scoped>
.docked {
  position: sticky;
  top: 0;
  display: grid;
  gap: 1rem;
  max-height: calc(100dvh - 2.5rem);
  padding: 1.125rem 1.25rem 1.25rem;
  overflow-y: auto;
  scrollbar-width: thin;
}

.heading {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
}

.heading-text {
  flex: 1;
  min-width: 0;
}

.title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.title:focus {
  outline: none;
}

.body p {
  margin: 0;
}

.detail {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.close {
  flex: none;
  align-self: flex-start;
  margin-right: -0.5rem;
}

.body {
  display: grid;
  gap: 1.125rem;
}

.figure {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 0.75rem;
}

.amount {
  font-size: var(--text-2xl);
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.amount-in {
  color: var(--app-success);
}

.saved,
.share,
.note {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.share {
  flex-basis: 100%;
  font-variant-numeric: tabular-nums;
}

.undo {
  margin-left: 0.25rem;
  padding: 0;
  color: var(--app-text);
  font: inherit;
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  background: none;
  border: 0;
}

.section-title {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 2.75rem;
}

.setting + .setting,
.other + .other {
  border-top: 1px solid var(--app-divider);
}

.setting-name,
.choice {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
}

.setting .quiet-select {
  color: var(--app-text);
  font-size: var(--text-base);
}

.choice .quiet-select {
  padding-left: 0.25rem;
}

.swatch {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}

.reset {
  margin-left: -0.625rem;
}

.others-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: var(--app-control-height-sm);
}

.others-heading .p-button {
  margin-right: -0.625rem;
}

.others {
  margin: 0;
  padding: 0;
  list-style: none;
}

.other {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 2.5rem;
}

.other-note {
  margin-left: 0.375rem;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.other-amount {
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 900px), (pointer: coarse) {
  .setting,
  .setting .quiet-select {
    min-height: var(--app-touch-target);
  }
}
</style>
