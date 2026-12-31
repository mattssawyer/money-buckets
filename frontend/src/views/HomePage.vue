<script setup lang="ts">
import { ArrowRight, ChevronDown, Landmark, Plus, Wallet } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { ChartOptions } from 'chart.js'
import Button from 'primevue/button'
import Chart from 'primevue/chart'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import AppSidebar from '../components/AppSidebar.vue'
import GuiltFreeProgress from '../components/GuiltFreeProgress.vue'
import InfoTip from '../components/InfoTip.vue'
import { gray } from '../palette'
import { useMediaQuery } from '../useMediaQuery'
import SpendingPlanDialog from '../components/SpendingPlanDialog.vue'
import SameInstitutionNotices from '../components/SameInstitutionNotices.vue'
import SkeletonRows from '../components/SkeletonRows.vue'
import TransactionEditor from '../components/TransactionEditor.vue'
import RecurringDialog from '../components/RecurringDialog.vue'
import ReconnectNotice from '../components/ReconnectNotice.vue'
import TransactionsDialog from '../components/TransactionsDialog.vue'
import UserMenu from '../components/UserMenu.vue'
import PayeeIcon from '../components/PayeeIcon.vue'
import { closePlaidLink, openMultiItemLink } from '../plaid/plaidLink'
import {
  createLinkToken,
  finishLinkSession,
  getLinkedItemIds,
  getSpendingByBucket,
  getTransactions,
  answerRecurringCandidate,
  getRecurringCandidates,
  getRecurringTransactions,
  undoRecurringAnswer,
  type PlaidItem,
  type PlaidTransaction,
  type RecurringCandidate,
  type RecurringStream,
  type SpendingByBucket,
} from '../api/PlaidService'
import {
  getGuiltFreeLeft,
  getSpendingPlan,
  type GuiltFreeLeftResponse,
} from '../api/SpendingPlanService'
import { useAuth } from '../auth'
import { fromSaved, type SavedPlan } from '../spendingPlan/savedPlan'
import {
  BUCKET_STYLES,
  categoryLabel,
  formatTransactionAmount,
  frequencyLabel,
  recurringLabel,
  transactionLabel,
  yourAmount,
  formatStreamAmount,
} from '../api/plaidLabels'
import { formatMoney, formatWholeDollars } from '../money'
import { accountLabel, useSelectedAccount } from '../accounts/useSelectedAccount'
import {
  SPENDING_PERIODS,
  periodName,
  periodRange,
  recallPeriod,
  rememberPeriod,
  type SpendingPeriod,
} from '../spending/period'
import { isConfirmedCandidate, withConfirmed } from '../spending/recurring'

const RECENT_TRANSACTION_COUNT = 25
const RECURRING_STREAM_COUNT = 20
// New transactions are sorted in the background, so check back while any are still waiting.
const UNSORTED_RECHECK_MS = 4000
const UNSORTED_RECHECK_LIMIT = 15

const linking = ref(false)
const linkError = ref('')
const initialLoading = ref(true)
const loadingTransactions = ref(false)
const loadingRecurring = ref(false)
const loadingSpending = ref(false)
const connectionError = ref('')
const transactionsError = ref('')
const recurringError = ref('')
const spendingError = ref('')
const itemIds = ref<string[]>([])
const transactions = ref<PlaidTransaction[]>([])
const allTransactionsVisible = ref(false)
const allRecurringVisible = ref(false)
const recurringStartTab = ref<'recurring' | 'possible'>('recurring')
// The transaction whose payee the user is correcting or saying repeats.
const editing = ref<PlaidTransaction>()
const editorVisible = ref(false)
const recurring = ref<RecurringStream[]>([])
const candidates = ref<RecurringCandidate[]>([])
// The candidate whose answer is being saved; answers are saved one at a time.
const answeringKey = ref<string>()
const answerError = ref('')
const spending = ref<SpendingByBucket>()
// What's left of the plan's guilt-free spending for the card's month, from the server. The plan
// covers every tracked account, so what's left of it does too, whichever account the card shows.
const guiltFreeLeftLoaded = ref<{ period: SpendingPeriod; left: GuiltFreeLeftResponse | null }>()
const guiltFreeLeftFailed = ref(false)
// Undefined until loaded, so the plan prompt never flashes for someone who has a plan.
const savedPlan = ref<SavedPlan | null>()
const planFailed = ref(false)
// Banks that need the user to sign in again, so their spending has stopped updating.
const banksNeedingSignIn = ref(0)
const hasSpendingPlan = computed(() =>
  savedPlan.value === undefined ? undefined : savedPlan.value !== null,
)
// Onboarding leaves the plan for later, so until there is one it's a to-do here.
const planDialogVisible = ref(false)
// Legend rows the user has opened or closed. Every row starts closed, so the card shows four bucket
// totals before any detail. Category keys include the bucket, since the same category can appear
// under two buckets.
const toggledRows = ref(new Set<string>())
let unsortedRecheck: ReturnType<typeof setTimeout> | undefined
let unsortedRechecks = 0
const {
  accounts,
  selectedAccountId,
  selectedAccount,
  balance,
  leavesOutShared,
  loading: loadingAccounts,
  failed: accountsFailed,
  load: loadAccountList,
  select: selectAccount,
} = useSelectedAccount()
const balanceError = computed(() =>
  accountsFailed.value ? 'We couldn’t load your accounts. Please try again.' : '',
)
/** A Link session whose banks still need saving, kept so Try again can save them. */
const pendingLinkToken = ref<string>()
const sameInstitution = ref<PlaidItem[]>([])
const { user } = useAuth()
const hasConnections = computed(() => itemIds.value.length > 0)
const hasMultipleAccounts = computed(() => accounts.value.length > 1)
/**
 * Whether Home offers a choice of account. A lone shared account still gets one, since all
 * tracked accounts leave it out of the balance and picking it shows the user's share.
 */
const offersAccountChoice = computed(
  () => hasMultipleAccounts.value || accounts.value.some((account) => account.share_percent < 100),
)
const greeting = computed(() => {
  const hour = new Date().getHours()
  const timeOfDay = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
  const firstName = user.value?.firstName
  return firstName ? `Good ${timeOfDay}, ${firstName}` : `Good ${timeOfDay}`
})
const selectedAccountLabel = computed(() => {
  const account =
    selectedAccount.value ?? (hasMultipleAccounts.value ? undefined : accounts.value[0])
  if (account) return accountLabel(account)
  return accounts.value.length ? 'All tracked accounts' : ''
})
const recurringList = computed(() =>
  withConfirmed(recurring.value, candidates.value).slice(0, RECURRING_STREAM_COUNT),
)
const suggestedCandidates = computed(() =>
  candidates.value.filter((candidate) => candidate.status === 'SUGGESTED'),
)
// Home asks about a few at a time; the rest wait in the Recurring dialog.
const CANDIDATES_SHOWN = 3
const shownCandidates = computed(() => suggestedCandidates.value.slice(0, CANDIDATES_SHOWN))
const moreCandidates = computed(
  () => suggestedCandidates.value.length - shownCandidates.value.length,
)
const spendingTotal = computed(() => spending.value?.total ?? 0)
// What the spending card covers; remembered across visits.
const spendingPeriod = ref<SpendingPeriod>(recallPeriod())
const spendingPeriodName = computed(() => periodName(spendingPeriod.value))
// The plan is monthly, so guilt-free spending is only measured against it for a calendar month:
// what's left of this month, or how last month ended.
const PLAN_MONTHS: readonly SpendingPeriod[] = ['THIS_MONTH', 'LAST_MONTH']
const showsPlanMonth = computed(() => PLAN_MONTHS.includes(spendingPeriod.value))
// The answer for the month the card shows, if it has come back.
const planMonth = computed(() =>
  showsPlanMonth.value && guiltFreeLeftLoaded.value?.period === spendingPeriod.value
    ? guiltFreeLeftLoaded.value.left
    : null,
)
const guiltFree = computed(() => {
  const month = planMonth.value
  if (!savedPlan.value || month?.planned == null || month.left == null) return null
  return { planned: month.planned, spent: month.spent, left: month.left }
})
const guiltFreeMissing = computed(
  () => showsPlanMonth.value && !!savedPlan.value && guiltFreeLeftFailed.value,
)
// Why what's left may not be the final word yet, shown under the bar.
const guiltFreeNote = computed(() => {
  if (banksNeedingSignIn.value > 0) {
    return banksNeedingSignIn.value === 1
      ? 'A bank needs you to sign in again, so this may be out of date.'
      : 'Some banks need you to sign in again, so this may be out of date.'
  }
  const unsorted = planMonth.value?.unsorted
  return unsorted
    ? `${formatWholeDollars(unsorted)} is still being sorted, so this may change.`
    : ''
})
// A plan with rolling periods picked still has a guilt-free amount; it's just measured by month.
const guiltFreeByMonthOnly = computed(
  () => !showsPlanMonth.value && !!savedPlan.value && savedPlan.value.takeHome != null,
)
// Without take-home pay the plan has no guilt-free budget, so say what's missing.
const needsTakeHome = computed(
  () => showsPlanMonth.value && !!savedPlan.value && savedPlan.value.takeHome == null,
)
// Transactions are sorted into buckets with or without a plan, so spending is always charted by
// bucket, the same buckets the transactions list shows.
const spendingLegend = computed(() => {
  if (!spending.value) return []
  return spending.value.buckets.map((entry) => ({
    ...entry,
    ...BUCKET_STYLES[entry.bucket],
    key: entry.bucket,
    startsOpen: false,
    categories: entry.categories.map((category) => ({
      ...category,
      key: `${entry.bucket}/${category.category}`,
      label: categoryLabel(category.category),
      startsOpen: false,
    })),
  }))
})
// With nothing spent yet, the card keeps its shape: an empty ring and every bucket at $0.
const spendingEmpty = computed(() => !spendingLegend.value.length)
const EMPTY_BUCKETS = (['FIXED_COSTS', 'GUILT_FREE', 'SAVINGS', 'INVESTMENTS'] as const).map(
  (bucket) => ({ key: bucket, ...BUCKET_STYLES[bucket] }),
)
const EMPTY_RING_COLOR = gray[200]
const spendingChartData = computed(() => {
  const slices = spendingEmpty.value
    ? [{ label: '', amount: 1, color: EMPTY_RING_COLOR }]
    : spendingLegend.value
  return {
    labels: slices.map((entry) => entry.label),
    datasets: [
      {
        data: slices.map((entry) => entry.amount),
        backgroundColor: slices.map((entry) => entry.color),
        hoverBackgroundColor: slices.map((entry) => entry.color),
        borderColor: gray[0],
        borderWidth: spendingEmpty.value ? 0 : 3,
        hoverOffset: 0,
      },
    ],
  }
})
const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const spendingChartOptions = computed<ChartOptions<'doughnut'>>(() => ({
  ...SPENDING_CHART_OPTIONS,
  plugins: {
    ...SPENDING_CHART_OPTIONS.plugins,
    // The empty ring is only a placeholder, so there's nothing to point at.
    tooltip: { ...SPENDING_CHART_OPTIONS.plugins?.tooltip, enabled: !spendingEmpty.value },
  },
  // The ring sweeps in on every load; CSS can't reach a canvas, so reduced motion is honoured here.
  ...(prefersReducedMotion.value ? { animation: false as const } : {}),
}))
const SPENDING_CHART_OPTIONS: ChartOptions<'doughnut'> = {
  responsive: true,
  maintainAspectRatio: false,
  cutout: '76%',
  layout: { padding: 0 },
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: gray[900],
      titleFont: { family: 'Geist Variable', weight: 500 },
      bodyFont: { family: 'Geist Variable' },
      padding: 10,
      cornerRadius: 8,
      displayColors: false,
      callbacks: { label: (context) => formatBalance(context.parsed) },
    },
  },
}
let disposed = false
// Each card keeps only its latest request's answer, so a slower earlier one can't land on top.
const startTransactions = latestRequest()
const startSpending = latestRequest()
const startGuiltFreeLeft = latestRequest()
const startRecurring = latestRequest()

onMounted(loadConnections)
onUnmounted(() => {
  disposed = true
  clearTimeout(unsortedRecheck)
  closePlaidLink()
})

function edit(transaction: PlaidTransaction) {
  editing.value = transaction
  editorVisible.value = true
}

function openRecurring(tab: 'recurring' | 'possible') {
  recurringStartTab.value = tab
  allRecurringVisible.value = true
}

function isOpen(row: { key: string; startsOpen: boolean }) {
  return row.startsOpen !== toggledRows.value.has(row.key)
}

function toggle(row: { key: string }) {
  if (!toggledRows.value.delete(row.key)) toggledRows.value.add(row.key)
}

/** A spending row's date, noting the user's share when the transaction is from a shared account. */
function spendingDate(transaction: PlaidTransaction) {
  const date = formatTransactionDate(transaction.date)
  return transaction.share_percent < 100 ? `${date} · Your ${transaction.share_percent}%` : date
}

function formatBalance(amount: number | null) {
  if (amount === null) return '—'
  return formatMoney(amount)
}

// Plaid dates are calendar days, so parse them locally instead of as UTC instants.
function formatTransactionDate(date: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(
    new Date(`${date}T00:00:00`),
  )
}

function recurringMeta(stream: RecurringStream) {
  const cadence = frequencyLabel(stream.frequency)
  if (stream.next_date) return `${cadence} · Next ${formatTransactionDate(stream.next_date)}`
  if (stream.last_date) return `${cadence} · Last ${formatTransactionDate(stream.last_date)}`
  return cadence
}

// A guess is only as good as the last charge it came from, so say when that was.
function candidateMeta(candidate: RecurringCandidate) {
  const cadence = frequencyLabel(candidate.frequency)
  return candidate.last_date
    ? `${cadence}? · Last ${formatTransactionDate(candidate.last_date)}`
    : `${cadence}?`
}

/**
 * Asks for everything at once, for the account remembered from last time, rather than waiting
 * on the account list first. The dashboard shows once the connections and accounts are known;
 * each card fills in as its data arrives.
 */
async function loadConnections() {
  initialLoading.value = true
  connectionError.value = ''
  const requested = selectedAccountId.value
  const savedItemIds = getLinkedItemIds()
  void loadCards()
  // The plan check only decides whether to show a nudge, so the dashboard doesn't wait on it.
  void loadSpendingPlan()
  try {
    const [linked] = await Promise.all([savedItemIds, loadAccountList()])
    if (disposed) return
    itemIds.value = linked
    // The remembered account may be gone or no longer tracked; load what's shown instead.
    if (selectedAccountId.value !== requested) void loadCards()
  } catch {
    if (!disposed)
      connectionError.value = 'We couldn’t load your connected accounts. Please try again.'
  } finally {
    if (!disposed) initialLoading.value = false
  }
}

function loadCards() {
  return Promise.all([loadTransactions(), loadSpending(), loadRecurring()])
}

/** Tries loading the account list again, and the cards too if that changes what's shown. */
async function retryAccounts() {
  const shown = selectedAccountId.value
  await loadAccountList()
  if (!disposed && selectedAccountId.value !== shown) void loadCards()
}

/**
 * Numbers a loader's requests; the check each start returns is true only while its request is
 * the latest and the page is still open.
 */
function latestRequest() {
  let latest = 0
  return () => {
    const request = ++latest
    return () => !disposed && request === latest
  }
}

function onAccountChange(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  if (!selectAccount(target.value || undefined)) return
  void loadCards()
}

async function loadSpendingPlan() {
  try {
    const plan = await getSpendingPlan()
    if (disposed) return
    savedPlan.value = plan && fromSaved(plan)
    planFailed.value = false
  } catch {
    // The card still shows spending; the foot says what's missing and offers to try again.
    if (!disposed) planFailed.value = true
  }
}

/** The new plan's lines change how spending is sorted into buckets, so the card loads again. */
function onPlanSaved(plan: SavedPlan) {
  savedPlan.value = plan
  planDialogVisible.value = false
  void loadSpending()
}

function onSpendingPeriodChange(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  choosePeriod(target.value as SpendingPeriod)
}

function choosePeriod(period: SpendingPeriod) {
  spendingPeriod.value = period
  rememberPeriod(period)
  void loadSpending()
}

async function loadSpending() {
  clearTimeout(unsortedRecheck)
  unsortedRechecks = 0
  loadingSpending.value = true
  spendingError.value = ''
  const accountId = selectedAccountId.value
  const range = periodRange(spendingPeriod.value)
  const current = startSpending()
  const guiltFreeLoad = showsPlanMonth.value
    ? loadGuiltFreeLeft(spendingPeriod.value)
    : Promise.resolve()
  let loaded = false
  try {
    const summary = await getSpendingByBucket(accountId, range)
    if (!current()) return
    spending.value = summary
    loaded = true
  } catch {
    if (current()) spendingError.value = 'We couldn’t load your spending breakdown.'
  } finally {
    if (current()) loadingSpending.value = false
  }
  // Both answers say whether spending is still being sorted, so wait for both before deciding.
  await guiltFreeLoad
  if (loaded && current()) recheckUnsorted(accountId, range, current)
}

// A failure leaves the last answer in place and says so at the foot of the card.
async function loadGuiltFreeLeft(period: SpendingPeriod) {
  const current = startGuiltFreeLeft()
  try {
    const left = await getGuiltFreeLeft(periodRange(period))
    if (!current()) return
    guiltFreeLeftLoaded.value = { period, left }
    guiltFreeLeftFailed.value = false
  } catch {
    if (current()) guiltFreeLeftFailed.value = true
  }
}

// Refreshes quietly in place, and gives up after a while in case sorting is switched off. Stops
// once another load has started, such as for a different account or period.
function recheckUnsorted(
  accountId: string | undefined,
  range: { start: string; end: string },
  current: () => boolean,
) {
  const chartWaiting = spending.value?.buckets.some((entry) => entry.bucket === 'UNSORTED')
  // The guilt-free answer is fetched separately, so it can still be waiting on sorting the chart
  // has already caught up with.
  const guiltFreeWaiting = !!planMonth.value?.unsorted
  if ((!chartWaiting && !guiltFreeWaiting) || unsortedRechecks >= UNSORTED_RECHECK_LIMIT) return
  unsortedRecheck = setTimeout(async () => {
    unsortedRechecks++
    try {
      const summary = await getSpendingByBucket(accountId, range)
      if (!current()) return
      // New data rebuilds the chart and replays its animation, so only swap it in when it changed.
      const changed = JSON.stringify(summary) !== JSON.stringify(spending.value)
      if (changed) spending.value = summary
      // Sorting moved on, so what's left of guilt-free spending may have changed too.
      if ((changed || guiltFreeWaiting) && showsPlanMonth.value) {
        await loadGuiltFreeLeft(spendingPeriod.value)
        if (!current()) return
      }
      recheckUnsorted(accountId, range, current)
    } catch {
      // Keep showing what loaded; the next visit tries again.
    }
  }, UNSORTED_RECHECK_MS)
}

async function loadTransactions() {
  loadingTransactions.value = true
  transactionsError.value = ''
  const current = startTransactions()
  try {
    const recent = await getTransactions(RECENT_TRANSACTION_COUNT, selectedAccountId.value)
    if (current()) transactions.value = recent
  } catch {
    if (current()) transactionsError.value = 'We couldn’t load your recent transactions.'
  } finally {
    if (current()) loadingTransactions.value = false
  }
}

async function loadRecurring() {
  loadingRecurring.value = true
  recurringError.value = ''
  answerError.value = ''
  const accountId = selectedAccountId.value
  const current = startRecurring()
  try {
    // Candidates are only guesses, so Plaid's streams still show when they can't be loaded.
    const [streams, found] = await Promise.all([
      getRecurringTransactions(accountId, RECURRING_STREAM_COUNT),
      getRecurringCandidates(accountId).catch(() => []),
    ])
    if (!current()) return
    recurring.value = streams.slice(0, RECURRING_STREAM_COUNT)
    candidates.value = found
  } catch {
    if (current()) recurringError.value = 'We couldn’t load your recurring transactions.'
  } finally {
    if (current()) loadingRecurring.value = false
  }
}

/**
 * Saves the user's yes or no, or with null forgets it. The list changes straight away and goes
 * back if the save fails.
 */
async function answerCandidate(candidate: RecurringCandidate, confirmed: boolean | null) {
  if (answeringKey.value) return
  const previous = candidate.status
  answeringKey.value = candidate.stream_id
  answerError.value = ''
  setStatus(candidate, confirmed === null ? 'SUGGESTED' : confirmed ? 'CONFIRMED' : 'DISMISSED')
  try {
    if (confirmed === null) await undoRecurringAnswer(candidate)
    else await answerRecurringCandidate(candidate, confirmed)
  } catch {
    if (disposed) return
    setStatus(candidate, previous)
    answerError.value = 'We couldn’t save your answer. Please try again.'
  } finally {
    if (!disposed) answeringKey.value = undefined
  }
}

function setStatus(candidate: RecurringCandidate, status: RecurringCandidate['status']) {
  candidates.value = candidates.value.map((entry) =>
    entry.stream_id === candidate.stream_id ? { ...entry, status } : entry,
  )
}

/** Saves the banks added in a Link session. {@code failed} is whether Link closed on an error. */
async function finishLink(linkToken: string, failed = false) {
  linking.value = true
  linkError.value = ''
  pendingLinkToken.value = linkToken
  try {
    const { item_ids: added, same_institution } = await finishLinkSession(linkToken)
    if (disposed) return
    pendingLinkToken.value = undefined
    if (!added.length) {
      if (failed) linkError.value = 'We couldn’t connect your account. Please try again.'
      return
    }
    sameInstitution.value = same_institution
    for (const itemId of added) if (!itemIds.value.includes(itemId)) itemIds.value.push(itemId)
    await loadAccountList()
    if (disposed) return
    void loadSpendingPlan()
    await loadCards()
  } catch {
    if (!disposed) linkError.value = 'We couldn’t finish connecting your account. Please try again.'
  } finally {
    if (!disposed) linking.value = false
  }
}

function forgetOlder(itemIds: string[]) {
  sameInstitution.value = sameInstitution.value.filter((item) => !itemIds.includes(item.item_id))
}

function onOlderRemoved(itemIds: string[]) {
  forgetOlder(itemIds)
  void loadConnections()
}

function retryLink() {
  if (pendingLinkToken.value) void finishLink(pendingLinkToken.value)
  else void openPlaidLink()
}

async function openPlaidLink() {
  if (linking.value) return
  linking.value = true
  linkError.value = ''

  let token: string
  let failed: boolean
  try {
    token = await createLinkToken()
    if (disposed) return
    // Link stays open while the user adds banks, and hands them over when it closes.
    ;({ failed } = await openMultiItemLink(token))
    if (disposed) return
  } catch {
    if (disposed) return
    linkError.value = 'We couldn’t open the bank connection. Please try again.'
    linking.value = false
    return
  }
  await finishLink(token, failed)
}
</script>

<template>
  <div class="app-shell">
    <AppSidebar />
    <div class="home-page">
      <main class="page-content" aria-label="Dashboard">
        <div class="overview-heading">
          <div class="overview-title">
            <h1>{{ greeting }}</h1>
          </div>
          <div class="overview-actions">
            <!-- Shown while loading so the header doesn't shift, but held until the linked
            accounts load: that load replaces the list and would drop an account linked meanwhile. -->
            <Button
              v-if="hasConnections || initialLoading"
              :label="linking ? 'Connecting…' : 'Add an account'"
              :loading="linking"
              :disabled="linking || initialLoading"
              :aria-busy="linking"
              :aria-label="linking ? 'Connecting…' : 'Add an account'"
              class="add-account-button"
              @click="openPlaidLink"
            >
              <template #icon v-if="!linking">
                <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
              </template>
            </Button>
            <UserMenu />
          </div>
        </div>

        <ReconnectNotice
          class="reconnect-notice"
          @reconnected="loadConnections"
          @signin-needed="banksNeedingSignIn = $event"
        />

        <SameInstitutionNotices
          class="same-institution-notice"
          :items="sameInstitution"
          @removed="onOlderRemoved"
          @dismiss="forgetOlder"
        />

        <section
          v-if="!initialLoading && hasConnections && hasSpendingPlan === false"
          class="panel plan-todo"
          aria-labelledby="plan-todo-heading"
        >
          <div class="plan-todo-icon" aria-hidden="true">
            <Wallet :size="18" :stroke-width="1.75" />
          </div>
          <div class="plan-todo-text">
            <h2 id="plan-todo-heading">Make your spending plan</h2>
            <p>Split your take-home pay into buckets and see what’s free to spend.</p>
          </div>
          <Button
            label="Make my plan"
            icon-pos="right"
            aria-haspopup="dialog"
            @click="planDialogVisible = true"
          >
            <template #icon="{ class: iconClass }">
              <ArrowRight :class="iconClass" :size="16" :stroke-width="1.75" aria-hidden="true" />
            </template>
          </Button>
        </section>

        <div v-if="!initialLoading && connectionError" class="account-notice">
          <Message severity="error">{{ connectionError }}</Message>
          <Button
            label="Try again"
            severity="secondary"
            class="retry-button"
            @click="loadConnections"
          />
        </div>

        <!-- The cards show from the start and fill in as their data arrives. -->
        <div v-else-if="initialLoading || hasConnections" class="dashboard-grid">
          <div class="dashboard-main">
            <section
              class="panel balance-card"
              role="region"
              aria-labelledby="balance-heading"
              :aria-busy="initialLoading || loadingAccounts"
            >
              <div class="balance-heading">
                <div class="card-title-row">
                  <h2 id="balance-heading" class="card-title">Balance</h2>
                  <InfoTip
                    v-if="leavesOutShared"
                    label="About your balance"
                    text="Shared accounts aren't included: money in them is set aside for shared bills. Pick a shared account to see your share of it."
                  />
                </div>
                <select
                  v-if="offersAccountChoice"
                  class="account-select"
                  aria-label="Account"
                  :value="selectedAccountId ?? ''"
                  :disabled="loadingAccounts"
                  @change="onAccountChange($event)"
                >
                  <option value="">All tracked accounts</option>
                  <option
                    v-for="account in accounts"
                    :key="account.account_id"
                    :value="account.account_id"
                  >
                    {{ accountLabel(account) }}
                  </option>
                </select>
              </div>
              <div
                v-if="initialLoading || loadingAccounts"
                role="status"
                aria-label="Loading balances"
              >
                <Skeleton width="min(100%, 12.5rem)" height="calc(var(--text-3xl) * 1.1)" />
              </div>
              <template v-else>
                <p
                  class="balance-amount"
                  aria-live="polite"
                  aria-atomic="true"
                  :aria-label="balance == null ? 'Balance unavailable' : undefined"
                >
                  {{ formatBalance(balance) }}
                </p>
                <p v-if="!offersAccountChoice && selectedAccountLabel" class="balance-account">
                  {{ selectedAccountLabel }}
                </p>
              </template>
            </section>

            <div
              v-if="!initialLoading && !loadingAccounts && (balanceError || !accounts.length)"
              class="account-notice"
            >
              <Message :severity="balanceError ? 'error' : 'secondary'">
                <template v-if="balanceError">{{ balanceError }}</template>
                <template v-else>
                  You’re not tracking spending from any account yet.
                  <RouterLink to="/accounts">Choose accounts</RouterLink>
                </template>
              </Message>
              <Button
                v-if="balanceError"
                label="Try again"
                severity="secondary"
                class="retry-button"
                @click="retryAccounts"
              />
            </div>

            <section
              class="panel transactions-card"
              role="region"
              aria-labelledby="recent-transactions-heading"
              :aria-busy="initialLoading || loadingTransactions"
            >
              <div class="card-heading">
                <h2 id="recent-transactions-heading" class="card-title">Recent transactions</h2>
                <Button
                  v-if="transactions.length || initialLoading || loadingTransactions"
                  label="View all"
                  severity="secondary"
                  size="small"
                  text
                  aria-haspopup="dialog"
                  class="view-all-button"
                  @click="allTransactionsVisible = true"
                />
              </div>
              <div
                v-if="initialLoading || loadingTransactions"
                role="status"
                aria-label="Loading recent transactions"
              >
                <SkeletonRows :rows="5" />
              </div>

              <div v-else-if="transactionsError" class="account-notice">
                <Message severity="error">{{ transactionsError }}</Message>
                <Button
                  label="Try again"
                  severity="secondary"
                  class="retry-button"
                  @click="loadTransactions"
                />
              </div>

              <p v-else-if="!transactions.length" class="transactions-empty">
                No transactions yet. They’ll appear here once your bank sends them.
              </p>

              <ul v-else class="transactions-list" tabindex="0" aria-label="Recent transactions">
                <li v-for="transaction in transactions" :key="transaction.transaction_id">
                  <button
                    type="button"
                    class="transaction-row transaction-button"
                    aria-haspopup="dialog"
                    @click="edit(transaction)"
                  >
                    <PayeeIcon
                      class="transaction-logo"
                      :logo-url="transaction.logo_url"
                      :category="transaction.category"
                      :category-detailed="transaction.category_detailed"
                    />
                    <span class="transaction-details">
                      <span class="transaction-name">{{ transactionLabel(transaction) }}</span>
                      <span class="transaction-meta">
                        {{ formatTransactionDate(transaction.date) }}
                        <template v-if="transaction.pending"> · Pending</template>
                        <template v-if="transaction.share_percent < 100">
                          · Shared, yours {{ transaction.share_percent }}%
                        </template>
                      </span>
                    </span>
                    <span
                      class="transaction-amount"
                      :class="{ 'transaction-amount-inflow': transaction.amount < 0 }"
                    >
                      {{ formatTransactionAmount(transaction) }}
                    </span>
                  </button>
                </li>
              </ul>
            </section>

            <section
              class="panel recurring-card"
              role="region"
              aria-labelledby="recurring-heading"
              :aria-busy="initialLoading || loadingRecurring"
            >
              <div class="card-heading">
                <h2 id="recurring-heading" class="card-title">Recurring</h2>
                <Button
                  label="View all"
                  severity="secondary"
                  size="small"
                  text
                  class="view-all-button"
                  aria-haspopup="dialog"
                  @click="openRecurring('recurring')"
                />
              </div>
              <div
                v-if="initialLoading || loadingRecurring"
                role="status"
                aria-label="Loading recurring transactions"
              >
                <SkeletonRows :rows="5" />
              </div>

              <div v-else-if="recurringError" class="account-notice">
                <Message severity="error">{{ recurringError }}</Message>
                <Button
                  label="Try again"
                  severity="secondary"
                  class="retry-button"
                  @click="loadRecurring"
                />
              </div>

              <template v-else>
                <p
                  v-if="!recurringList.length && !suggestedCandidates.length"
                  class="transactions-empty"
                >
                  No recurring transactions found yet.
                  <InfoTip
                    label="About recurring transactions"
                    text="Bills and paychecks can take up to a day to show up after you link a bank."
                  />
                </p>

                <ul
                  v-if="recurringList.length"
                  class="transactions-list"
                  tabindex="0"
                  aria-label="Recurring transactions"
                >
                  <li
                    v-for="stream in recurringList"
                    :key="stream.stream_id"
                    class="transaction-row"
                  >
                    <PayeeIcon
                      class="transaction-logo"
                      :category="stream.category"
                      :category-detailed="stream.category_detailed"
                    />
                    <span class="transaction-details">
                      <span class="transaction-name">{{ recurringLabel(stream) }}</span>
                      <span class="transaction-meta">
                        {{ recurringMeta(stream) }}
                        <template v-if="isConfirmedCandidate(stream)">
                          · Confirmed by you ·
                          <button
                            type="button"
                            class="candidate-undo hit-area"
                            :disabled="answeringKey !== undefined"
                            :aria-label="`Undo confirming ${recurringLabel(stream)}`"
                            @click="answerCandidate(stream, null)"
                          >
                            Undo
                          </button>
                        </template>
                      </span>
                    </span>
                    <span
                      class="transaction-amount"
                      :class="{ 'transaction-amount-inflow': stream.amount < 0 }"
                    >
                      {{ formatStreamAmount(stream) }}
                    </span>
                  </li>
                </ul>

                <Message v-if="answerError" severity="error" class="candidate-error">
                  {{ answerError }}
                </Message>

                <div
                  v-if="suggestedCandidates.length"
                  class="candidates"
                  role="group"
                  aria-labelledby="candidates-heading"
                >
                  <div class="candidates-title">
                    <h3 id="candidates-heading" class="candidates-heading">Possibly recurring</h3>
                    <InfoTip
                      label="About possibly recurring"
                      text="These have come up more than once, but not enough times to be sure they repeat."
                    />
                  </div>
                  <ul class="transactions-list candidates-list">
                    <li
                      v-for="candidate in shownCandidates"
                      :key="candidate.stream_id"
                      class="transaction-row"
                    >
                      <PayeeIcon
                        class="transaction-logo"
                        :category="candidate.category"
                        :category-detailed="candidate.category_detailed"
                      />
                      <span class="transaction-details">
                        <span class="transaction-name">{{ recurringLabel(candidate) }}</span>
                        <span class="transaction-meta">
                          {{ candidateMeta(candidate) }} · {{ formatStreamAmount(candidate) }}
                        </span>
                      </span>
                      <span class="candidate-actions">
                        <Button
                          label="Yes"
                          size="small"
                          severity="secondary"
                          :disabled="answeringKey !== undefined"
                          :aria-label="`Yes, ${recurringLabel(candidate)} repeats`"
                          @click="answerCandidate(candidate, true)"
                        />
                        <Button
                          label="No"
                          size="small"
                          severity="secondary"
                          text
                          :disabled="answeringKey !== undefined"
                          :aria-label="`No, ${recurringLabel(candidate)} doesn’t repeat`"
                          @click="answerCandidate(candidate, false)"
                        />
                      </span>
                    </li>
                  </ul>
                  <Button
                    v-if="moreCandidates > 0"
                    :label="`${moreCandidates} more`"
                    severity="secondary"
                    size="small"
                    text
                    class="candidates-more"
                    aria-haspopup="dialog"
                    @click="openRecurring('possible')"
                  />
                </div>
              </template>
            </section>
          </div>

          <section
            class="panel spending-card"
            role="region"
            aria-labelledby="spending-heading"
            :aria-busy="initialLoading || loadingSpending"
          >
            <div class="card-heading">
              <div class="card-title-row">
                <h2 id="spending-heading" class="card-title">Spending</h2>
                <InfoTip
                  label="About spending"
                  text="Each purchase lands in one of your plan's four buckets: fixed costs, investments, savings or guilt-free spending. New purchases can show as “Not sorted yet” for a short time. Open a transaction to change its bucket."
                />
              </div>
              <select
                class="period-select"
                aria-label="Spending period"
                :value="spendingPeriod"
                @change="onSpendingPeriodChange($event)"
              >
                <option
                  v-for="period in SPENDING_PERIODS"
                  :key="period.value"
                  :value="period.value"
                >
                  {{ period.label }}
                </option>
              </select>
            </div>
            <!-- Only the first load has nothing to show; later ones keep what's there until they land. -->
            <div
              v-if="(initialLoading || loadingSpending) && !spending"
              class="spending-body"
              role="status"
              aria-label="Loading your spending breakdown"
            >
              <div class="spending-chart">
                <Skeleton class="spending-ring-skeleton" width="100%" height="100%" />
              </div>
              <ul class="spending-legend" aria-hidden="true">
                <li
                  v-for="width in ['6rem', '7.5rem', '5rem']"
                  :key="width"
                  class="spending-legend-row"
                >
                  <Skeleton shape="circle" size="0.5rem" />
                  <Skeleton :width="width" height="0.625rem" />
                  <Skeleton class="spending-legend-amount" width="3.5rem" height="0.625rem" />
                </li>
              </ul>
              <div class="guilt-free-skeleton" aria-hidden="true">
                <span class="guilt-free-skeleton-heading">
                  <Skeleton width="7.5rem" height="0.625rem" />
                  <Skeleton width="4rem" height="0.75rem" />
                </span>
                <Skeleton height="0.375rem" border-radius="999px" />
              </div>
            </div>

            <div v-else-if="spendingError" class="account-notice">
              <Message severity="error">{{ spendingError }}</Message>
              <Button
                label="Try again"
                severity="secondary"
                class="retry-button"
                @click="loadSpending"
              />
            </div>

            <div v-else class="spending-body" :class="{ 'spending-refreshing': loadingSpending }">
              <p v-if="needsTakeHome" class="spending-plan-prompt">
                <RouterLink to="/spending-plan">Add your take-home pay</RouterLink>
                to your plan to see how much guilt-free spending is left.
              </p>
              <div class="spending-chart">
                <Chart
                  type="doughnut"
                  :data="spendingChartData"
                  :options="spendingChartOptions"
                  class="spending-chart-canvas"
                  role="img"
                  :aria-label="`Spending by bucket for ${spendingPeriodName}`"
                />
                <div class="spending-total">
                  <span class="spending-total-amount">{{ formatWholeDollars(spendingTotal) }}</span>
                  <span class="spending-total-label">{{
                    spendingPeriod === 'THIS_MONTH'
                      ? 'out this month'
                      : `out in ${spendingPeriodName}`
                  }}</span>
                </div>
              </div>
              <ul v-if="spendingEmpty" class="spending-legend">
                <li v-for="entry in EMPTY_BUCKETS" :key="entry.key" class="spending-legend-row">
                  <span
                    class="spending-swatch"
                    :style="{ backgroundColor: entry.color }"
                    aria-hidden="true"
                  />
                  <span class="spending-legend-label">{{ entry.label }}</span>
                  <span class="spending-legend-amount spending-legend-zero">{{
                    formatBalance(0)
                  }}</span>
                </li>
              </ul>
              <div v-if="spendingEmpty" class="spending-empty">
                <p>
                  {{
                    spendingPeriod === 'THIS_MONTH'
                      ? `Nothing yet in ${spendingPeriodName}.`
                      : `No spending in ${spendingPeriodName}.`
                  }}
                </p>
                <Button
                  v-if="spendingPeriod === 'THIS_MONTH'"
                  label="See last month"
                  severity="secondary"
                  size="small"
                  text
                  class="spending-empty-action"
                  @click="choosePeriod('LAST_MONTH')"
                />
              </div>
              <ul v-else class="spending-legend">
                <li
                  v-for="entry in spendingLegend"
                  :key="entry.key"
                  :class="{ 'spending-open': isOpen(entry) }"
                >
                  <button
                    type="button"
                    class="spending-legend-row"
                    :aria-expanded="isOpen(entry)"
                    :aria-controls="`spending-row-${entry.key}`"
                    @click="toggle(entry)"
                  >
                    <span
                      class="spending-swatch"
                      :style="{ backgroundColor: entry.color }"
                      aria-hidden="true"
                    />
                    <span class="spending-legend-label">{{ entry.label }}</span>
                    <ChevronDown
                      class="spending-chevron"
                      :size="14"
                      :stroke-width="1.75"
                      aria-hidden="true"
                    />
                    <span class="spending-legend-amount">{{ formatBalance(entry.amount) }}</span>
                  </button>
                  <div
                    :id="`spending-row-${entry.key}`"
                    class="spending-panel"
                    :inert="!isOpen(entry) || undefined"
                  >
                    <ul class="spending-categories" :aria-label="`${entry.label} by category`">
                      <li
                        v-for="category in entry.categories"
                        :key="category.category"
                        :class="{ 'spending-open': isOpen(category) }"
                      >
                        <button
                          type="button"
                          class="spending-legend-row spending-category-row"
                          :aria-expanded="isOpen(category)"
                          :aria-controls="`spending-category-${entry.key}-${category.category}`"
                          @click="toggle(category)"
                        >
                          <span class="spending-legend-label">{{ category.label }}</span>
                          <ChevronDown
                            class="spending-chevron"
                            :size="14"
                            :stroke-width="1.75"
                            aria-hidden="true"
                          />
                          <span class="spending-legend-amount">
                            {{ formatBalance(category.amount) }}
                          </span>
                        </button>
                        <div
                          :id="`spending-category-${entry.key}-${category.category}`"
                          class="spending-panel"
                          :inert="!isOpen(category) || undefined"
                        >
                          <ul
                            class="spending-transactions"
                            :aria-label="`${category.label} transactions`"
                          >
                            <li
                              v-for="transaction in category.transactions"
                              :key="transaction.transaction_id"
                            >
                              <button
                                type="button"
                                class="spending-transaction-row transaction-button"
                                aria-haspopup="dialog"
                                @click="edit(transaction)"
                              >
                                <span class="spending-transaction-name">
                                  {{ transactionLabel(transaction) }}
                                </span>
                                <span class="spending-transaction-date">
                                  {{ spendingDate(transaction) }}
                                </span>
                                <span class="spending-legend-amount">
                                  {{ formatBalance(yourAmount(transaction)) }}
                                </span>
                              </button>
                            </li>
                          </ul>
                        </div>
                      </li>
                    </ul>
                  </div>
                </li>
              </ul>
              <GuiltFreeProgress
                v-if="guiltFree"
                :guilt-free="guiltFree"
                :all-accounts="selectedAccountId !== undefined"
                :note="guiltFreeNote"
              />
              <div v-else-if="planFailed" class="guilt-free-missing" role="status">
                <span>We couldn’t load your spending plan.</span>
                <Button
                  label="Try again"
                  severity="secondary"
                  size="small"
                  text
                  @click="loadSpendingPlan"
                />
              </div>
              <div v-else-if="guiltFreeByMonthOnly" class="guilt-free-missing">
                <span>Guilt-free spending is tracked by calendar month.</span>
                <Button
                  label="See this month"
                  severity="secondary"
                  size="small"
                  text
                  @click="choosePeriod('THIS_MONTH')"
                />
              </div>
              <!-- Shown next to a bar kept from earlier too, so an old answer isn't taken as current. -->
              <div v-if="guiltFreeMissing && !planFailed" class="guilt-free-missing" role="status">
                <span>{{
                  guiltFree
                    ? 'We couldn’t update your guilt-free spending left.'
                    : 'We couldn’t work out your guilt-free spending left.'
                }}</span>
                <Button
                  label="Try again"
                  severity="secondary"
                  size="small"
                  text
                  @click="loadGuiltFreeLeft(spendingPeriod)"
                />
              </div>
            </div>
          </section>
        </div>

        <section v-else class="panel account-prompt" aria-labelledby="account-prompt-heading">
          <div class="account-prompt-content">
            <div class="account-icon" aria-hidden="true">
              <Landmark :size="24" :stroke-width="1.75" />
            </div>
            <h2 id="account-prompt-heading">Add your first account</h2>
            <p>Connect a bank or credit card to see your balance, spending and bills here.</p>
            <Button
              :label="linking ? 'Connecting…' : 'Add an account'"
              :loading="linking"
              :disabled="linking"
              :aria-busy="linking"
              @click="openPlaidLink"
            >
              <template #icon v-if="!linking">
                <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
              </template>
            </Button>
            <span class="connection-note">Connect through Plaid</span>
          </div>
        </section>
        <div v-if="linkError" class="account-notice">
          <Message severity="error">{{ linkError }}</Message>
          <Button
            label="Try again"
            severity="secondary"
            class="retry-button"
            :loading="linking"
            :disabled="linking"
            @click="retryLink"
          />
        </div>
      </main>
    </div>
    <TransactionsDialog
      v-model:visible="allTransactionsVisible"
      :account-id="selectedAccountId"
      :account-label="selectedAccountLabel"
      @changed="loadCards"
    />
    <RecurringDialog
      v-model:visible="allRecurringVisible"
      :start-on="recurringStartTab"
      :account-id="selectedAccountId"
      :account-label="selectedAccountLabel"
      @changed="loadCards"
    />
    <TransactionEditor
      v-model:visible="editorVisible"
      :transaction="editing"
      @changed="loadCards"
    />

    <SpendingPlanDialog
      v-model:visible="planDialogVisible"
      header="Create your spending plan"
      @saved="onPlanSaved"
    />
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  align-items: stretch;
  height: 100svh;
}

.home-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

.page-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  min-height: 0;
  padding: 1.25rem 1.5rem 1.5rem 0;
}

.overview-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
  min-height: var(--app-control-height);
  margin-bottom: 1.25rem;
}

.reconnect-notice,
.same-institution-notice {
  margin-bottom: 1.25rem;
}

.overview-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.75rem;
}

.plan-todo {
  display: flex;
  flex: none;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1rem;
  padding: 1rem 1.25rem;
}

.plan-todo-icon {
  display: grid;
  flex: none;
  width: 2.5rem;
  height: 2.5rem;
  place-items: center;
  color: var(--app-text-inverse);
  background: var(--app-text);
  border-radius: var(--app-radius-control);
}

.plan-todo-text {
  flex: 1;
  min-width: 0;
}

.plan-todo h2 {
  font-size: var(--text-md);
  font-weight: 550;
  letter-spacing: -0.02em;
}

.plan-todo p {
  margin-top: 0.125rem;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
}

.dashboard-grid {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1.2fr) minmax(18rem, 0.8fr);
  align-items: stretch;
  gap: 1rem;
  min-height: 0;
}

.dashboard-main {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
  min-height: 0;
}

.dashboard-main > .account-notice {
  margin-top: 0;
}

.balance-card,
.transactions-card,
.recurring-card,
.spending-card,
.account-prompt {
  padding: 1.125rem 1.25rem 1.25rem;
}

.balance-card {
  flex: none;
}

.transactions-card,
.recurring-card {
  display: flex;
  flex-direction: column;
  flex: none;
}

.spending-card {
  display: flex;
  flex-direction: column;
  /* As tall as its content, so the guilt-free bar at its foot isn't left below empty space. */
  align-self: start;
  gap: 0.25rem;
  min-width: 0;
  min-height: 0;
  max-height: 100%;
  container-type: inline-size;
}

.spending-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  /* Anchored to the top, so opening a bucket adds rows below without moving the chart. */
  justify-content: flex-start;
  gap: 1.25rem;
  min-height: 0;
}

/* Dimmed while another period or account loads, rather than giving way to a placeholder. */
.spending-refreshing {
  opacity: 0.55;
  transition: opacity 120ms ease;
}

.spending-chart {
  position: relative;
  flex: none;
  width: min(22rem, 85cqi, 100%);
  aspect-ratio: 1;
  height: auto;
  margin: 0.5rem auto 0;
}

/* Stands in for the guilt-free bar at the card's foot while it loads. */
.guilt-free-skeleton {
  display: grid;
  gap: 0.75rem;
  padding-top: 1rem;
  border-top: 1px solid var(--app-divider);
}

.guilt-free-skeleton-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

/* A ring the size of the chart's, while the first breakdown loads. */
.spending-ring-skeleton {
  border-radius: 50%;
  mask: radial-gradient(closest-side, transparent 76%, #000 76.5%);
}

.spending-chart-canvas,
.spending-chart-canvas :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
}

.spending-total {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  pointer-events: none;
}

.spending-total-amount {
  font-size: var(--text-2xl);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.025em;
}

.spending-total-label {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

/* Holds the guilt-free bar's place at the foot of the card when it can't show. */
.guilt-free-missing {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 1rem;
  margin-top: auto;
  padding-top: 1rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  border-top: 1px solid var(--app-divider);
}

.guilt-free-missing .p-button {
  margin-right: -0.5rem;
}

/* Opened buckets scroll within the card instead of stretching it. */
.spending-legend {
  display: grid;
  /* One column that never grows past the card, so a long payee name truncates instead. */
  grid-template-columns: minmax(0, 1fr);
  flex: 0 1 auto;
  align-content: start;
  gap: 0.125rem;
  min-height: 0;
  /* The scrollbar sits in the card's padding, so amounts end at the card's content edge. */
  margin: 0 -1rem 0 0;
  padding: 0 1rem 0 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
  /* Room for the scrollbar up front, so amounts don't shift when the list starts scrolling. */
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  scrollbar-color: var(--app-scrollbar-thumb) transparent;
}

.spending-legend-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 1.75rem;
  padding: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-chip);
}

.spending-legend-row:focus-visible {
  outline: 2px solid var(--app-text);
  outline-offset: 2px;
}

.spending-chevron {
  flex: none;
  color: var(--app-text-secondary);
  transition: transform 120ms cubic-bezier(0.2, 0, 0, 1);
}

.spending-open > .spending-legend-row .spending-chevron {
  transform: rotate(180deg);
}

/*
 * Opening only fades and slides the rows, which the browser can do without laying out the card
 * again each frame; animating the height made it lag. Closing is instant. Child selectors keep
 * an open bucket from opening its categories too.
 */
.spending-panel {
  display: none;
}

.spending-open > .spending-panel {
  display: block;
}

.spending-open > .spending-panel > ul {
  animation: spending-reveal 120ms cubic-bezier(0.2, 0, 0, 1);
}

@keyframes spending-reveal {
  from {
    opacity: 0;
    transform: translateY(-0.25rem);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spending-chevron {
    transition: none;
  }

  .spending-open > .spending-panel > ul {
    animation: none;
  }
}

.spending-categories {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.125rem;
  margin: 0;
  /* Lines category names up with the bucket name, past the swatch. */
  padding: 0 0 0.5rem 1rem;
  list-style: none;
}

.spending-category-row {
  min-height: 1.5rem;
}

.spending-category-row .spending-legend-label,
.spending-category-row .spending-legend-amount {
  color: var(--app-text-secondary);
  font-weight: 400;
}

.spending-transactions {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin: 0;
  padding: 0 0 0.25rem 0.75rem;
  list-style: none;
}

/* Without buckets, transactions sit right under a top row, so indent past its swatch too. */
.spending-legend > li > .spending-panel > .spending-transactions {
  padding-left: 1.75rem;
}

.spending-transaction-row {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  min-height: 1.5rem;
}

/*
 * Over the button reset below, which would put the name at body size beside a caption amount. The
 * browser's own button padding would also pull the amount in from the others' right edge.
 */
.spending-transaction-row.transaction-button {
  padding: 0;
  font-size: var(--text-xs);
}

.spending-transaction-name {
  min-width: 0;
  overflow: hidden;
  color: var(--app-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spending-transaction-date {
  flex: none;
  color: var(--app-text-secondary);
}

.spending-transaction-row .spending-legend-amount {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  font-weight: 400;
}

.spending-swatch {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}

.spending-legend-label {
  min-width: 0;
  overflow: hidden;
  color: var(--app-text);
  font-size: var(--text-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spending-legend-amount {
  margin-left: auto;
  padding-left: 0.5rem;
  color: var(--app-text);
  font-size: var(--text-sm);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.spending-empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 0.75rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  line-height: 1.65;
}

/* The $0 rows aren't buttons; there's nothing to open. */
li.spending-legend-row {
  cursor: default;
}

.spending-legend-zero {
  color: var(--app-text-secondary);
  font-weight: 400;
}

.spending-empty p {
  margin: 0;
}

.spending-empty-action {
  margin-right: -0.5rem;
}

.period-select {
  max-width: 10rem;
  appearance: none;
  padding: 0.375rem 1.75rem 0.375rem 0.625rem;
  color: var(--app-text);
  background-color: var(--app-surface);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23666666' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.75' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-position: right 0.5rem center;
  background-repeat: no-repeat;
  border: 1px solid var(--app-control-border);
  border-radius: var(--app-radius-chip);
  box-shadow: var(--app-shadow-xs);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
}

.spending-plan-prompt {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
  line-height: 1.5;
}

.spending-plan-prompt a {
  color: var(--app-text);
  font-weight: 500;
}

.card-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: var(--app-control-height-sm);
}

.view-all-button {
  margin-right: -0.5rem;
}

.balance-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: var(--app-control-height-sm);
  margin-bottom: 0.75rem;
}

.card-title-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.account-select {
  min-width: 11rem;
  max-width: 16rem;
  appearance: none;
  padding: 0.375rem 1.75rem 0.375rem 0.625rem;
  color: var(--app-text);
  background-color: var(--app-surface);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23666666' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.75' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-position: right 0.5rem center;
  background-repeat: no-repeat;
  border: 1px solid var(--app-control-border);
  border-radius: var(--app-radius-chip);
  box-shadow: var(--app-shadow-xs);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
}

.transactions-empty {
  margin-top: 0.75rem;
  color: var(--app-text-secondary);
  line-height: 1.65;
}

.transactions-list {
  display: grid;
  align-content: start;
  /* Every row keeps its height; a capped grid would otherwise squash them to fit. */
  grid-auto-rows: max-content;
  /* The scrollbar sits in the card's padding, so amounts end at the card's content edge. */
  margin: 0.5rem -1rem 0 0;
  padding: 0 1rem 0 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: var(--app-scrollbar-thumb) transparent;
}

.transactions-card .transactions-list,
.transactions-card :deep(.skeleton-rows) {
  /* Five whole rows, less the last one's divider. */
  max-height: calc(5 * 3.5rem - 1px);
}

.recurring-card .transactions-list,
.recurring-card :deep(.skeleton-rows) {
  /* Four whole rows, less the last one's divider. */
  max-height: calc(4 * 3.5rem - 1px);
}

/* Placeholder rows fill the list's height and are cut off where it scrolls. */
:deep(.skeleton-rows) {
  overflow: hidden;
}

.candidates {
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--app-divider);
}

.candidates-heading {
  margin: 0;
  color: var(--app-text);
  font-size: var(--text-sm);
  font-weight: 550;
}

.candidates-title {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.recurring-card .candidates-list {
  max-height: none;
  margin-top: 0.25rem;
  overflow: visible;
}

.candidates-more {
  margin-left: -0.5rem;
}

.candidate-actions {
  display: flex;
  flex: none;
  gap: 0.25rem;
  margin-left: auto;
}

.candidate-undo {
  padding: 0;
  color: var(--app-text);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  background: none;
  border: 0;
  cursor: pointer;
}

.candidate-undo:disabled {
  cursor: default;
  opacity: 0.5;
}

.candidate-error {
  margin-top: 0.75rem;
}

.transactions-list::-webkit-scrollbar {
  width: 0.375rem;
}

.transactions-list::-webkit-scrollbar-thumb {
  background: var(--app-scrollbar-thumb);
  border-radius: 999px;
}

.transaction-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.5rem;
  padding: 0.5rem 0;
}

.transaction-row:not(:last-child)::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  left: 2.75rem;
  height: 1px;
  background: var(--app-divider);
}

/* A transaction opens its editor, so it's a button that still looks like a list row. */
.transaction-button {
  width: 100%;
  margin: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-chip);
}

.transaction-button:hover .transaction-name,
.transaction-button:hover .spending-transaction-name {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.transaction-button:focus-visible {
  outline: 2px solid var(--app-text);
  outline-offset: 2px;
}

.transactions-list > li:not(:last-child) > .transaction-button::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  left: 2.75rem;
  height: 1px;
  background: var(--app-divider);
}

.transaction-details {
  display: grid;
  gap: 0.0625rem;
  min-width: 0;
}

.transaction-name {
  overflow: hidden;
  color: var(--app-text);
  font-size: var(--text-base);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.transaction-meta {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.transaction-amount {
  margin-left: auto;
  padding-left: 0.5rem;
  color: var(--app-text);
  font-size: var(--text-base);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.transaction-amount-inflow {
  color: var(--app-success);
}

.balance-amount {
  overflow-wrap: anywhere;
  color: var(--app-text);
  font-size: var(--text-3xl);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
  letter-spacing: -0.025em;
}

.balance-account {
  margin-top: 0.375rem;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
}

.retry-button {
  margin-top: 1rem;
}

.account-prompt {
  display: grid;
  flex: 1;
  min-height: 20rem;
  place-items: center;
  padding: 3rem 1.5rem;
}

.account-prompt-content {
  width: min(100%, 22rem);
  text-align: center;
}

.account-icon {
  display: grid;
  width: 2.75rem;
  height: 2.75rem;
  place-items: center;
  margin: 0 auto 1.25rem;
  background: var(--app-inset);
  color: var(--app-text-secondary);
  border-radius: var(--app-radius-control);
}

.account-prompt h2 {
  font-size: var(--text-xl);
  font-weight: 550;
  letter-spacing: -0.04em;
}

.account-prompt p {
  margin: 0.5rem 0 1.25rem;
  color: var(--app-text-secondary);
  line-height: 1.6;
}

.connection-note {
  display: block;
  margin-top: 0.75rem;
  font-size: var(--text-xs);
  color: var(--app-text-secondary);
}

.account-notice {
  margin-top: 1rem;
  text-align: left;
}

/* A tap shows where it landed, since touch has no hover. The highlight reaches past the row's edges
   so the content doesn't look cramped inside it. */
.transaction-button:active,
.spending-legend-row:active {
  background: var(--app-inset);
  box-shadow: 0 0 0 0.375rem var(--app-inset);
}

/*
 * On touch screens every target is finger-sized. Rows grow to the full height; buttons get an
 * invisible hit area from the shared rule in main.css.
 */
@media (max-width: 900px), (pointer: coarse) {
  .spending-legend-row,
  .spending-transaction-row {
    min-height: var(--app-touch-target);
  }

  .spending-transaction-row {
    align-items: center;
  }

  .candidate-actions {
    gap: 0.5rem;
  }

  .candidate-actions .p-button {
    min-width: 2.75rem;
  }
}

@media (max-width: 900px) {
  .app-shell {
    height: auto;
    min-height: 100svh;
  }

  .dashboard-grid {
    grid-template-columns: 1fr;
    align-items: start;
  }

  .transactions-card,
  .recurring-card,
  .spending-card,
  .account-prompt {
    flex: none;
    overflow: visible;
  }

  .page-content {
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }
}

@media (max-width: 640px) {
  /* The greeting keeps the row, with adding an account shrunk to an icon beside the avatar. */
  .overview-heading {
    flex-wrap: nowrap;
  }

  .overview-title {
    min-width: 0;
  }

  .overview-actions {
    gap: 0.5rem;
  }

  .add-account-button {
    width: 2.5rem;
    height: 2.5rem;
    padding: 0;
  }

  .add-account-button :deep(.p-button-label) {
    display: none;
  }

  /*
   * A list that scrolls inside a page that scrolls is awkward on a phone, so each list shows its
   * first few rows in full and View all opens the rest.
   */
  .transactions-list,
  .transactions-card .transactions-list,
  .recurring-card .transactions-list,
  .recurring-card .candidates-list {
    max-height: none;
    overflow: visible;
  }

  .transactions-card :deep(.skeleton-rows),
  .recurring-card :deep(.skeleton-rows) {
    max-height: none;
  }

  :deep(.skeleton-row:nth-child(n + 6)) {
    display: none;
  }

  .transactions-card .transactions-list > li:nth-child(n + 6),
  .recurring-card .transactions-list:not(.candidates-list) > li:nth-child(n + 6) {
    display: none;
  }

  .transactions-list > li:nth-child(5) > .transaction-button::after,
  .recurring-card .transactions-list:not(.candidates-list) > li:nth-child(5)::after {
    display: none;
  }

  .account-select {
    min-width: 0;
    max-width: 12rem;
  }

  /* The button drops under the text, which would otherwise wrap into a narrow column. */
  .plan-todo {
    flex-wrap: wrap;
  }

  .plan-todo .p-button {
    width: 100%;
  }

  .spending-chart {
    width: min(100%, 18rem);
  }

  .account-prompt {
    min-height: 18rem;
    padding: 2rem 1rem;
  }
}
</style>
