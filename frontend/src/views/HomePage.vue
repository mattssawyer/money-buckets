<script setup lang="ts">
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChartPie,
  ChevronDown,
  Landmark,
  Plus,
  Wallet,
} from '@lucide/vue'
import { computed, onDeactivated, onMounted, onUnmounted, ref, useTemplateRef } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import BalanceTimeline from '../components/BalanceTimeline.vue'
import GuiltFreeProgress from '../components/GuiltFreeProgress.vue'
import PlanCheckIn from '../components/PlanCheckIn.vue'
import InfoTip from '../components/InfoTip.vue'
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery'
import PageHeader from '../components/PageHeader.vue'
import RollingFigure from '../components/RollingFigure.vue'
import SpendingRing from '../components/SpendingRing.vue'
import SpendingPlanDialog from '../components/SpendingPlanDialog.vue'
import SameInstitutionNotices from '../components/SameInstitutionNotices.vue'
import SkeletonRows from '../components/SkeletonRows.vue'
import TransactionPanel from '../components/TransactionPanel.vue'
import ReconnectNotice from '../components/ReconnectNotice.vue'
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
import {
  getBalanceHistory,
  type BalanceHistory,
  type BalancePoint,
} from '../api/InvestmentsService'
import { DAYS_AHEAD, comingDays, lastPayday, leftUntilPay } from '../accounts/forecast'
import { PHONE_TREND_DAYS, TREND_DAYS, balanceTrend, trendChange } from '../accounts/balanceTrend'
import { daysBefore, formatDay } from '../investments/history'
import { useAuth } from '../auth'
import { fromSaved, type SavedPlan } from '../spendingPlan/savedPlan'
import {
  BUCKET_STYLES,
  bucketStyle,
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
  isoDate,
  periodName,
  periodRange,
  recallPeriod,
  rememberPeriod,
  type SpendingPeriod,
} from '../spending/period'
import { isConfirmedCandidate, withConfirmed } from '../spending/recurring'
import { refreshSidebar } from '../sidebar'
import { usePlanChanges } from '../spendingPlan/planChanges'

const RECENT_TRANSACTION_COUNT = 25
// Home shows the latest few; View all has the rest.
const RECENT_SHOWN = 8
const UPCOMING_SHOWN = 4
const RECURRING_STREAM_COUNT = 20
// New transactions are sorted in the background, so check back while any are still waiting.
const UNSORTED_RECHECK_MS = 4000
const UNSORTED_RECHECK_LIMIT = 15

const linking = ref(false)
const linkError = ref('')
const initialLoading = ref(true)
const loadingTransactions = ref(false)
const loadingRecurring = ref(false)
// Until it has loaded once, what's ahead of the balance isn't known.
const recurringLoaded = ref(false)
const loadingSpending = ref(false)
const connectionError = ref('')
const transactionsError = ref('')
const recurringError = ref('')
const spendingError = ref('')
const itemIds = ref<string[]>([])
const transactions = ref<PlaidTransaction[]>([])
// The transaction whose payee the user is correcting or saying repeats.
const editing = ref<PlaidTransaction>()
const editorVisible = ref(false)
const recurring = ref<RecurringStream[]>([])
const candidates = ref<RecurringCandidate[]>([])
// The candidate whose answer is being saved; answers are saved one at a time.
const answeringKey = ref<string>()
const answerError = ref('')
// Where the recurring payments are on the plan, once the user has confirmed one here.
const {
  changes: planChanges,
  load: loadPlanChanges,
  answer: answerPlan,
  undo: undoPlan,
} = usePlanChanges()
// Payments confirmed here that went on the plan, which their Undo takes off again.
const putOnPlan = ref(new Set<string>())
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
  balanceAccounts,
  leavesOutShared,
  loading: loadingAccounts,
  failed: accountsFailed,
  load: loadAccountList,
  select: selectAccount,
  follow: followAccountChoice,
} = useSelectedAccount()
const balanceError = computed(() =>
  accountsFailed.value ? 'We couldn’t load your accounts. Please try again.' : '',
)
// Every account's daily balances, so switching accounts redraws the trend without asking again.
const balanceHistory = ref<BalanceHistory>()
const balanceHistoryFailed = ref(false)
const loadingBalanceHistory = ref(false)
const onPhone = useMediaQuery(PHONE_QUERY)
const trendDays = computed(() => (onPhone.value ? PHONE_TREND_DAYS : TREND_DAYS) + 1)
const trend = computed(() =>
  balanceHistory.value
    ? (balanceTrend(balanceAccounts.value, balanceHistory.value, balance.value)?.slice(
        -trendDays.value,
      ) ?? null)
    : null,
)
// A payment that doesn't count toward spending still moves the balance.
const balanceStreams = computed(() =>
  recurringError.value ? [] : withConfirmed(recurring.value, candidates.value),
)
/** The balance over the next two weeks as far as known bills and pay go, once those load. */
const coming = computed(() =>
  balance.value == null || recurringError.value || !recurringLoaded.value
    ? []
    : comingDays(balance.value, balanceAccounts.value, balanceStreams.value, isoDate(new Date())),
)
const ahead = computed(() =>
  balance.value != null && coming.value.length ? leftUntilPay(balance.value, coming.value) : null,
)
// The chart picks out the days since the last paycheck, or two weeks when no pay is known.
const payPeriodStart = computed(
  () => lastPayday(balanceStreams.value) ?? daysBefore(new Date(), DAYS_AHEAD),
)
const CHANGE_DAYS = 30
const recentTrend = computed(() => trend.value?.slice(-(CHANGE_DAYS + 1)) ?? [])
const change = computed(() => trendChange(recentTrend.value))
// Recurring payments carry no logo of their own, so they borrow one from a transaction.
const logos = computed(
  () =>
    new Map(
      transactions.value.flatMap(({ merchant_name, logo_url }) =>
        merchant_name && logo_url ? [[merchant_name, logo_url] as const] : [],
      ),
    ),
)
/** The day of the payment being pointed at under Coming up, lit on the timeline too. */
const pointedPayment = ref<string | null>(null)
// The day being pointed at on the balance chart, whose balance stands in for today's meanwhile.
const pointedDay = ref<(BalancePoint & { events?: string[] }) | null>(null)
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
  withConfirmed(
    recurring.value.filter((stream) => stream.status !== 'NOT_COUNTED'),
    candidates.value,
  ).slice(0, RECURRING_STREAM_COUNT),
)
// A payment the user just confirmed stays in view, with its Undo, even when others come sooner.
const justConfirmed = ref<string>()
const upcoming = computed(() => {
  const soonest = recurringList.value.slice(0, UPCOMING_SHOWN)
  const confirmed = recurringList.value.find((stream) => stream.stream_id === justConfirmed.value)
  if (!confirmed || soonest.includes(confirmed)) return soonest
  return [...soonest.slice(0, UPCOMING_SHOWN - 1), confirmed]
})
const recentTransactions = computed(() => transactions.value.slice(0, RECENT_SHOWN))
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
// The bucket pointed at in the ring or its legend; the ring's centre shows it meanwhile.
const pointedBucket = ref<string | null>(null)
const POINTER_SETTLES_MS = 120
let pointing: ReturnType<typeof setTimeout> | undefined
const pointedEntry = computed(() =>
  spendingLegend.value.find((entry) => entry.key === pointedBucket.value),
)
let disposed = false
// Each card keeps only its latest request's answer, so a slower earlier one can't land on top.
const startTransactions = latestRequest()
const startSpending = latestRequest()
const startGuiltFreeLeft = latestRequest()
const startRecurring = latestRequest()
const startBalanceHistory = latestRequest()

onMounted(loadConnections)
onDeactivated(closePlaidLink)
onUnmounted(() => {
  disposed = true
  clearTimeout(unsortedRecheck)
  clearTimeout(pointing)
  closePlaidLink()
})

/**
 * Shows a bucket in the ring's centre, or the total again, once the pointer has settled. Passing
 * over the ring, or from one bucket to the next, would otherwise flash a figure for each.
 */
function pointAtBucket(key: string | null) {
  clearTimeout(pointing)
  if (key !== pointedBucket.value) {
    pointing = setTimeout(() => (pointedBucket.value = key), POINTER_SETTLES_MS)
  }
}

function edit(transaction: PlaidTransaction) {
  editing.value = transaction
  editorVisible.value = true
}

const router = useRouter()
const checkIn = useTemplateRef('checkIn')

/** View all means every transaction, whatever that page was narrowed to last. */
function openTransactions() {
  void router.push({ name: 'transactions', query: { show: 'all' } })
}

function openRecurring(show: 'recurring' | 'possible') {
  void router.push({ name: 'recurring', query: { show } })
}

function isOpen(row: { key: string; startsOpen: boolean }) {
  return row.startsOpen !== toggledRows.value.has(row.key)
}

function toggle(row: { key: string }) {
  if (!toggledRows.value.delete(row.key)) toggledRows.value.add(row.key)
}

/** A spending row's date, noting the user's share when the transaction is from a shared account. */
function spendingDate(
  transaction: PlaidTransaction,
  date = formatTransactionDate(transaction.date),
) {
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

/** Whole days from today to a calendar day, negative once it's past. */
function daysUntil(date: string) {
  const today = new Date()
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((new Date(`${date}T00:00:00`).getTime() - midnight.getTime()) / 864e5)
}

function dayName(transaction: PlaidTransaction) {
  const days = daysUntil(transaction.date)
  const near = days === 0 ? 'Today' : days === -1 ? 'Yesterday' : undefined
  return near ?? formatTransactionDate(transaction.date)
}

/** The tag that says how close a payment is: pay in green, a bill within three days in amber. */
function soon(stream: RecurringStream) {
  if (!stream.next_date) return null
  const days = daysUntil(stream.next_date)
  if (days < 0) return null
  const text = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`
  return { text, tone: stream.amount < 0 ? 'pay' : days <= 3 ? 'soon' : 'later' }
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
  void loadBalanceHistory()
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

function loadCards({ quiet = false } = {}) {
  return Promise.all([loadTransactions(quiet), loadSpending(quiet), loadRecurring(quiet)])
}

/** Loads everything again behind what's on screen, which stays wherever that fails. */
async function refresh() {
  if (initialLoading.value) return
  if (connectionError.value) return loadConnections()
  // An account picked on Activity is what Home shows too.
  const quiet = !followAccountChoice()
  const shown = selectedAccountId.value
  void checkIn.value?.refresh()
  await Promise.all([
    loadCards({ quiet }),
    loadSpendingPlan(),
    loadBalanceHistory(),
    loadAccountList({ quiet: !accountsFailed.value }),
    getLinkedItemIds().then(
      (linked) => {
        if (!disposed) itemIds.value = linked
      },
      () => {},
    ),
  ])
  if (!disposed && selectedAccountId.value !== shown) await loadCards()
}
defineExpose({ refresh })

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

async function loadBalanceHistory() {
  loadingBalanceHistory.value = true
  if (!balanceHistory.value) balanceHistoryFailed.value = false
  const current = startBalanceHistory()
  try {
    const history = await getBalanceHistory(daysBefore(new Date(), TREND_DAYS))
    if (current()) balanceHistory.value = history
  } catch {
    if (current() && !balanceHistory.value) balanceHistoryFailed.value = true
  } finally {
    if (current()) loadingBalanceHistory.value = false
  }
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

/** The check-in changed the plan, and with it what's left and how spending is sorted. */
function onPlanChecked() {
  void loadSpendingPlan()
  void refreshSidebar()
  void loadSpending(true)
}

/** The new plan's lines change how spending is sorted into buckets, so the card loads again. */
function onPlanSaved(plan: SavedPlan) {
  savedPlan.value = plan
  planDialogVisible.value = false
  void refreshSidebar()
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

/** A quiet load replaces what's on screen once it answers, and leaves it alone if it fails. */
async function loadSpending(quiet = false) {
  quiet &&= !!spending.value && !spendingError.value
  clearTimeout(unsortedRecheck)
  unsortedRechecks = 0
  loadingSpending.value = !quiet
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
    if (current() && !quiet) spendingError.value = 'We couldn’t load your spending breakdown.'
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
      if (changed) {
        spending.value = summary
        void refreshSidebar()
      }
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

async function loadTransactions(quiet = false) {
  quiet &&= !!transactions.value.length && !transactionsError.value
  loadingTransactions.value = !quiet
  transactionsError.value = ''
  const current = startTransactions()
  try {
    const recent = await getTransactions(RECENT_TRANSACTION_COUNT, selectedAccountId.value)
    if (current()) transactions.value = recent
  } catch {
    if (current() && !quiet) transactionsError.value = 'We couldn’t load your recent transactions.'
  } finally {
    if (current()) loadingTransactions.value = false
  }
}

async function loadRecurring(quiet = false) {
  quiet &&= recurringLoaded.value && !recurringError.value
  loadingRecurring.value = !quiet
  recurringError.value = ''
  answerError.value = ''
  const accountId = selectedAccountId.value
  const current = startRecurring()
  try {
    // Candidates are only guesses, so Plaid's streams still show when they can't be loaded.
    const [streams, found] = await Promise.all([
      getRecurringTransactions(accountId, RECURRING_STREAM_COUNT, false, true),
      getRecurringCandidates(accountId).catch(() => []),
    ])
    if (!current()) return
    recurring.value = streams.slice(0, RECURRING_STREAM_COUNT)
    candidates.value = found
    recurringLoaded.value = true
  } catch {
    if (current() && !quiet) recurringError.value = 'We couldn’t load your recurring transactions.'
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
  justConfirmed.value = confirmed ? candidate.stream_id : undefined
  answerError.value = ''
  setStatus(candidate, confirmed === null ? 'SUGGESTED' : confirmed ? 'CONFIRMED' : 'DISMISSED')
  try {
    if (confirmed === null) {
      if (putOnPlan.value.has(candidate.stream_id)) await undoPlan(candidate.stream_id, true)
      putOnPlan.value.delete(candidate.stream_id)
      await undoRecurringAnswer(candidate)
    } else {
      await answerRecurringCandidate(candidate, confirmed)
      if (confirmed && savedPlan.value) await addToPlan(candidate)
    }
    void refreshSidebar()
  } catch {
    if (disposed) return
    setStatus(candidate, previous)
    answerError.value = 'We couldn’t save your answer. Please try again.'
  } finally {
    if (!disposed) answeringKey.value = undefined
  }
}

/** A confirmed bill goes on the plan; pay is suggested there instead, for the user to take. */
async function addToPlan(candidate: RecurringCandidate) {
  if (candidate.is_inflow) return
  try {
    if (await answerPlan([{ id: candidate.stream_id, type: 'ADD', accepted: true }])) {
      if (planPlace(candidate)) putOnPlan.value.add(candidate.stream_id)
    }
  } catch {
    answerError.value = `${recurringLabel(candidate)} repeats, but we couldn’t add it to your plan.`
    void loadPlanChanges()
  }
}

/** The plan line a payment is on, as far as Home knows. */
function planPlace(stream: RecurringStream) {
  return planChanges.value?.on_plan.find((place) => place.stream_id === stream.stream_id)
}

/** Whether a bill confirmed here is waiting for the user to say which line it goes on. */
function needsPlanLine(stream: RecurringStream) {
  return planChanges.value?.changes.some(
    (change) => change.id === stream.stream_id && change.type === 'ADD',
  )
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
    void loadBalanceHistory()
    void refreshSidebar()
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
  void refreshSidebar()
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
  <div class="page">
    <div class="home-page page-scroller">
      <main class="page-content" aria-label="Dashboard">
        <PageHeader :title="greeting" name="Home">
          <!-- Shown while loading so the header doesn't shift, but held until the linked
            accounts load: that load replaces the list and would drop an account linked meanwhile. -->
          <Button
            v-if="hasConnections || initialLoading"
            :label="linking ? 'Connecting…' : 'Add an account'"
            :loading="linking"
            :disabled="linking || initialLoading"
            :aria-busy="linking"
            :aria-label="linking ? 'Connecting…' : 'Add an account'"
            severity="secondary"
            class="add-account-button"
            @click="openPlaidLink"
          >
            <template #icon v-if="!linking">
              <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
            </template>
          </Button>
        </PageHeader>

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

        <PlanCheckIn
          v-if="hasSpendingPlan"
          ref="checkIn"
          class="plan-check-in"
          @changed="onPlanChecked"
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
                  <span class="tile title-tile" aria-hidden="true"><Wallet /></span>
                  <h2 id="balance-heading" class="card-title card-label">Balance</h2>
                  <InfoTip
                    v-if="leavesOutShared"
                    label="About your balance"
                    text="Shared accounts aren't included: money in them is set aside for shared bills. Pick a shared account to see your share of it."
                  />
                </div>
                <select
                  v-if="offersAccountChoice"
                  class="account-select quiet-select"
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
                class="balance-body"
                role="status"
                aria-label="Loading balances"
              >
                <div>
                  <Skeleton width="min(100%, 14rem)" height="calc(var(--text-4xl) * 1.15)" />
                  <Skeleton
                    class="balance-ahead-skeleton"
                    width="min(100%, 17rem)"
                    height="1.3125rem"
                  />
                </div>
                <Skeleton class="balance-chart-skeleton" height="6rem" />
              </div>
              <div v-else class="balance-body">
                <div>
                  <div class="balance-figure">
                    <p
                      class="balance-amount"
                      aria-live="polite"
                      aria-atomic="true"
                      :aria-label="balance == null ? 'Balance unavailable' : undefined"
                    >
                      <span class="visually-hidden">{{ formatBalance(balance) }}</span>
                      <RollingFigure
                        :text="formatBalance(pointedDay ? pointedDay.value : balance)"
                        :instant="pointedDay !== null"
                      />
                    </p>
                    <p v-if="change && !pointedDay && Math.round(change)" class="change-chip">
                      <span class="visually-hidden">{{ change < 0 ? 'Down' : 'Up' }}</span>
                      <component
                        :is="change < 0 ? ArrowDown : ArrowUp"
                        :size="13"
                        :stroke-width="2.25"
                        :class="{ 'balance-change-up': change > 0 }"
                        aria-hidden="true"
                      />
                      {{ formatWholeDollars(Math.abs(change)) }}
                      <span class="chip-note">{{ recentTrend.length - 1 }} days</span>
                    </p>
                  </div>
                  <p v-if="!offersAccountChoice && selectedAccountLabel" class="balance-account">
                    {{ selectedAccountLabel }}
                  </p>
                  <p v-if="pointedDay" class="balance-ahead" aria-hidden="true">
                    {{ formatDay(pointedDay.date)
                    }}<template v-if="pointedDay.events?.length">
                      · {{ pointedDay.events.join(', ') }}</template
                    >
                  </p>
                  <Skeleton
                    v-else-if="loadingRecurring"
                    class="balance-ahead-skeleton"
                    width="min(100%, 17rem)"
                    height="1.3125rem"
                    aria-hidden="true"
                  />
                  <p v-else-if="recurringError && balance != null" class="balance-ahead">
                    We couldn’t load what’s coming up.
                  </p>
                  <p v-else-if="ahead" class="balance-ahead">
                    <span v-if="ahead.hasBills">
                      <strong>{{ formatWholeDollars(Math.abs(ahead.left)) }}</strong>
                      {{ ahead.left < 0 ? 'short' : 'left' }} after known bills,
                      {{
                        ahead.payday
                          ? `until payday ${formatDay(ahead.payday)}`
                          : `through ${formatDay(coming[coming.length - 1]!.date)}`
                      }}
                    </span>
                    <span v-else>
                      No known bills
                      {{
                        ahead.payday
                          ? `before payday ${formatDay(ahead.payday)}`
                          : 'in the next two weeks'
                      }}
                    </span>
                    <InfoTip
                      label="About what’s ahead"
                      text="Counts only the recurring bills and paychecks we know about, not everyday spending."
                    />
                  </p>
                </div>
                <!-- Too little history has no chart: a few days can make one bill look like a crash. -->
                <BalanceTimeline
                  v-if="trend"
                  :past="trend"
                  :coming="coming"
                  :days="trendDays"
                  :highlight="pointedPayment"
                  :since="payPeriodStart"
                  @point="pointedDay = $event"
                />
                <Skeleton
                  v-else-if="loadingBalanceHistory && !balanceHistory"
                  class="balance-chart-skeleton"
                  height="6rem"
                  aria-hidden="true"
                />
                <!-- The chart's place is kept, with why it's empty, rather than leaving a gap. -->
                <div
                  v-else-if="balanceHistoryFailed || (balanceHistory && balance != null)"
                  class="balance-trend-missing"
                  role="status"
                >
                  <template v-if="balanceHistoryFailed">
                    <span>We couldn’t load your balance over time.</span>
                    <Button
                      label="Try again"
                      severity="secondary"
                      size="small"
                      text
                      @click="loadBalanceHistory"
                    />
                  </template>
                  <span v-else>Your balance over time shows here after two weeks.</span>
                </div>
              </div>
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
            </section>

            <section
              class="transactions-card"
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
                  class="view-all-button"
                  @click="openTransactions"
                />
              </div>
              <div
                v-if="initialLoading || loadingTransactions"
                role="status"
                aria-label="Loading recent transactions"
              >
                <SkeletonRows dated :rows="RECENT_SHOWN" />
              </div>

              <div v-else-if="transactionsError" class="account-notice">
                <Message severity="error">{{ transactionsError }}</Message>
                <Button
                  label="Try again"
                  severity="secondary"
                  class="retry-button"
                  @click="loadTransactions()"
                />
              </div>

              <p v-else-if="!transactions.length" class="transactions-empty">
                No transactions yet. They’ll appear here once your bank sends them.
              </p>

              <ul v-else class="transactions-list" aria-label="Recent transactions">
                <li
                  v-for="(transaction, index) in recentTransactions"
                  :key="transaction.transaction_id"
                >
                  <button
                    type="button"
                    class="transaction-row transaction-button"
                    aria-haspopup="dialog"
                    @click="edit(transaction)"
                  >
                    <span class="ledger-date transaction-day">{{
                      transaction.date === recentTransactions[index - 1]?.date
                        ? ''
                        : dayName(transaction)
                    }}</span>
                    <PayeeIcon
                      class="transaction-logo"
                      :logo-url="transaction.logo_url"
                      :category="transaction.category"
                      :category-detailed="transaction.category_detailed"
                    />
                    <span class="transaction-details">
                      <span class="transaction-title">
                        <span class="transaction-name">{{ transactionLabel(transaction) }}</span>
                        <span v-if="transaction.pending" class="transaction-pending">Pending</span>
                      </span>
                      <span class="transaction-meta">
                        <span
                          class="spending-swatch"
                          :style="{ backgroundColor: bucketStyle(transaction).color }"
                          aria-hidden="true"
                        />
                        <span class="transaction-meta-text"
                          >{{ bucketStyle(transaction).label
                          }}<template v-if="transaction.share_percent < 100">
                            · Your {{ transaction.share_percent }}%</template
                          ></span
                        >
                      </span>
                    </span>
                    <span class="transaction-figures">
                      <span
                        class="transaction-amount"
                        :class="{ 'transaction-amount-inflow': transaction.amount < 0 }"
                      >
                        {{ formatTransactionAmount(transaction) }}
                      </span>
                      <span class="transaction-date">{{ dayName(transaction) }}</span>
                    </span>
                  </button>
                </li>
              </ul>
            </section>
          </div>

          <div class="dashboard-side">
            <section
              class="panel spending-card"
              role="region"
              aria-labelledby="spending-heading"
              :aria-busy="initialLoading || loadingSpending"
            >
              <div class="card-heading">
                <div class="card-title-row">
                  <span class="tile title-tile" aria-hidden="true"><ChartPie /></span>
                  <h2 id="spending-heading" class="card-title card-label">Spending</h2>
                  <InfoTip
                    label="About spending"
                    text="Each purchase lands in one of your plan's four buckets: fixed costs, investments, savings or guilt-free spending. New purchases can show as “Not sorted yet” for a short time. Open a transaction to change its bucket."
                  />
                </div>
                <select
                  class="period-select quiet-select"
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
                    v-for="width in ['6rem', '7.5rem', '5rem', '6.5rem']"
                    :key="width"
                    class="spending-legend-row"
                  >
                    <Skeleton shape="circle" size="0.5rem" />
                    <Skeleton :width="width" height="0.625rem" />
                    <Skeleton class="spending-legend-amount" width="3.5rem" height="0.625rem" />
                  </li>
                </ul>
                <div class="guilt-free-skeleton" aria-hidden="true">
                  <Skeleton width="7.5rem" height="0.75rem" />
                  <Skeleton width="9rem" height="calc(var(--text-xl) * 1.2)" />
                  <Skeleton height="0.875rem" />
                </div>
              </div>

              <div v-else-if="spendingError" class="account-notice">
                <Message severity="error">{{ spendingError }}</Message>
                <Button
                  label="Try again"
                  severity="secondary"
                  class="retry-button"
                  @click="loadSpending()"
                />
              </div>

              <div v-else class="spending-body" :class="{ 'spending-refreshing': loadingSpending }">
                <p v-if="needsTakeHome" class="spending-plan-prompt">
                  <RouterLink to="/spending-plan">Add your take-home pay</RouterLink>
                  to your plan to see how much guilt-free spending is left.
                </p>
                <div class="spending-chart">
                  <SpendingRing
                    :slices="spendingLegend"
                    :label="`Spending by bucket for ${spendingPeriodName}`"
                    :active="pointedBucket"
                    @point="pointAtBucket"
                  >
                    <Transition name="ring-figure" mode="out-in">
                      <div :key="pointedEntry?.key ?? 'total'" class="ring-figure">
                        <span class="spending-total-amount">{{
                          formatWholeDollars(pointedEntry ? pointedEntry.amount : spendingTotal)
                        }}</span>
                        <span class="spending-total-label">{{
                          pointedEntry
                            ? pointedEntry.label
                            : spendingPeriod === 'THIS_MONTH'
                              ? 'out this month'
                              : `out in ${spendingPeriodName}`
                        }}</span>
                      </div>
                    </Transition>
                  </SpendingRing>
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
                      formatWholeDollars(0)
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
                      @pointerenter="$event.pointerType !== 'touch' && pointAtBucket(entry.key)"
                      @pointerleave="pointAtBucket(null)"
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
                      <span class="spending-legend-amount">{{
                        formatWholeDollars(entry.amount)
                      }}</span>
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
                              {{ formatWholeDollars(category.amount) }}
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
                <p v-else-if="hasSpendingPlan === false" class="guilt-free-missing">
                  With a plan, what’s left to spend freely shows here.
                </p>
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
                <div
                  v-if="guiltFreeMissing && !planFailed"
                  class="guilt-free-missing"
                  role="status"
                >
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

            <section
              class="recurring-card"
              role="region"
              aria-labelledby="recurring-heading"
              :aria-busy="initialLoading || loadingRecurring"
            >
              <div class="card-heading">
                <h2 id="recurring-heading" class="card-title">Coming up</h2>
                <Button
                  label="View all"
                  severity="secondary"
                  size="small"
                  text
                  class="view-all-button"
                  @click="openRecurring('recurring')"
                />
              </div>
              <div
                v-if="initialLoading || loadingRecurring"
                role="status"
                aria-label="Loading recurring transactions"
              >
                <SkeletonRows dated :rows="UPCOMING_SHOWN" />
              </div>

              <div v-else-if="recurringError" class="account-notice">
                <Message severity="error">{{ recurringError }}</Message>
                <Button
                  label="Try again"
                  severity="secondary"
                  class="retry-button"
                  @click="loadRecurring()"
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

                <ul v-if="upcoming.length" class="upcoming-list" aria-label="Coming up">
                  <li
                    v-for="stream in upcoming"
                    :key="stream.stream_id"
                    class="upcoming-item"
                    @pointerenter="pointedPayment = stream.next_date"
                    @pointerleave="pointedPayment = null"
                  >
                    <span v-if="stream.next_date" class="ledger-date upcoming-date">{{
                      formatTransactionDate(stream.next_date)
                    }}</span>
                    <PayeeIcon
                      class="upcoming-logo"
                      :logo-url="logos.get(stream.merchant_name ?? '') ?? null"
                      :category="stream.category"
                      :category-detailed="stream.category_detailed"
                    />
                    <span class="upcoming-name">{{ recurringLabel(stream) }}</span>
                    <span
                      class="upcoming-amount"
                      :class="{ 'transaction-amount-inflow': stream.amount < 0 }"
                    >
                      {{ formatStreamAmount(stream) }}
                    </span>
                    <span class="upcoming-meta">
                      {{ frequencyLabel(stream.frequency)
                      }}<template v-if="!stream.next_date && stream.last_date">
                        · Last {{ formatTransactionDate(stream.last_date) }}</template
                      >
                      <span v-if="soon(stream)" class="tag" :class="`tag-${soon(stream)!.tone}`">{{
                        soon(stream)!.text
                      }}</span>
                      <template v-if="isConfirmedCandidate(stream)">
                        ·
                        <template v-if="planPlace(stream)">
                          In your plan under {{ planPlace(stream)!.line }}
                        </template>
                        <RouterLink
                          v-else-if="needsPlanLine(stream)"
                          class="candidate-undo hit-area"
                          to="/recurring"
                          >Add to your plan</RouterLink
                        >
                        <template v-else>Confirmed by you</template>
                        ·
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
                      :text="
                        savedPlan
                          ? 'These have come up more than once, but not enough times to be sure they repeat. Yes adds a bill to your spending plan.'
                          : 'These have come up more than once, but not enough times to be sure they repeat.'
                      "
                    />
                  </div>
                  <ul class="candidates-list">
                    <li
                      v-for="candidate in shownCandidates"
                      :key="candidate.stream_id"
                      class="candidate"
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
                    @click="openRecurring('possible')"
                  />
                </div>
              </template>
            </section>
          </div>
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
    <TransactionPanel
      v-model:visible="editorVisible"
      :transaction="editing"
      :accounts="accounts"
      @changed="loadCards()"
    />

    <SpendingPlanDialog
      v-model:visible="planDialogVisible"
      header="Create your spending plan"
      @saved="onPlanSaved"
    />
  </div>
</template>

<style scoped>
.page-content > :deep(.page-header) {
  margin-bottom: 1.25rem;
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
  max-width: 84rem;
  margin-inline: auto;
  padding: var(--app-page-padding);
}

.reconnect-notice,
.same-institution-notice,
.plan-check-in {
  margin-bottom: 1.25rem;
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
  font-weight: 600;
  letter-spacing: -0.01em;
}

.plan-todo p {
  margin-top: 0.125rem;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
}

/* Two columns that each run at their own length: money you have and spent, then what it's for and next. */
.dashboard-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  align-items: start;
  gap: 1.25rem;
}

.dashboard-main,
.dashboard-side {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
}

.balance-card,
.recurring-card,
.spending-card,
.transactions-card,
.account-prompt {
  padding: 1.125rem 1.25rem 1.25rem;
}

.transactions-card {
  padding-bottom: 0.75rem;
}

.balance-card,
.transactions-card {
  container-type: inline-size;
}

@media (min-width: 901px) {
  .balance-card,
  .spending-card {
    min-height: 21.75rem;
  }
  .balance-card {
    display: flex;
    flex-direction: column;
  }
  .balance-body {
    flex: 1;
    align-content: space-between;
  }
}
/* The figure, over the month behind it. */
.balance-body {
  display: grid;
  gap: 1.25rem;
}

.spending-card {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
  container-type: inline-size;
}

.spending-body {
  display: grid;
  grid-template-columns: 8.5rem minmax(0, 1fr);
  align-items: start;
  gap: 1.5rem 2rem;
  padding-top: 0.25rem;
}

.spending-body > :not(.spending-chart, .spending-legend) {
  grid-column: 1 / -1;
}

/* Lines the closed rows up with the middle of the ring. */
.spending-body > .spending-legend {
  padding-top: 0;
}

/* A smaller ring on small laptops, so bucket names still fit beside it. */
@container (max-width: 28rem) {
  .spending-body {
    grid-template-columns: 8rem minmax(0, 1fr);
    column-gap: 1.25rem;
  }
}

@container (max-width: 25rem) {
  .spending-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .spending-body > .spending-chart {
    width: 10.5rem;
    margin: 0.5rem auto 0;
  }

  .spending-body > .spending-legend {
    padding-top: 0;
  }
}

/* Dimmed while another period or account loads, rather than giving way to a placeholder. */
.spending-refreshing {
  opacity: 0.55;
  transition: opacity 120ms ease;
}

.spending-chart {
  aspect-ratio: 1;
}

/* Stands in for the guilt-free bar at the card's foot while it loads. */
.guilt-free-skeleton {
  display: grid;
  gap: 0.875rem;
  padding-top: 1rem;
  border-top: 1px solid var(--app-divider);
}

/* A ring the size of the chart's, while the first breakdown loads. */
.spending-ring-skeleton {
  border-radius: 50%;
  mask: radial-gradient(closest-side, transparent 85%, #000 85.5%);
}

.ring-figure {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.ring-figure-enter-active {
  transition: opacity 180ms ease-out;
}

.ring-figure-leave-active {
  transition: opacity 100ms ease-in;
}

.ring-figure-enter-from,
.ring-figure-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .ring-figure-enter-active,
  .ring-figure-leave-active {
    transition: none;
  }
}

.spending-total-amount {
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.spending-total-label {
  max-width: 6rem;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  line-height: 1.3;
  text-wrap: balance;
}

.title-tile {
  margin-right: 0.25rem;
}

.balance-amount {
  overflow-wrap: anywhere;
  /* Smaller only when a long balance wouldn't fit on one line of a narrow card. */
  font-size: min(var(--text-4xl), 14cqi);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
}

.balance-ahead {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  /* As tall as the info button, so pointing along the chart doesn't move it. */
  min-height: 1.3125rem;
  margin-top: 0.375rem;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
}

.balance-ahead strong {
  color: var(--app-text);
  font-weight: 600;
}

.balance-ahead-skeleton {
  margin-top: 0.375rem;
}

.balance-figure {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.75rem;
}

.change-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.5rem;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.3;
  background: var(--app-inset);
  border-radius: var(--app-radius-chip);
}
.chip-note {
  color: var(--app-text-secondary);
  font-weight: 400;
}
.tag {
  margin-left: 0.25rem;
  padding: 0.0625rem 0.375rem;
  font-weight: 500;
  border-radius: 0.3125rem;
}
.tag-later {
  color: var(--app-text-secondary);
  background: var(--app-inset);
}
.tag-soon {
  color: var(--app-soon);
  background: var(--app-soon-surface);
}
.tag-pay {
  color: var(--app-success);
  background: var(--app-success-surface);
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

.spending-legend {
  display: grid;
  /* One column that never grows past the card, so a long payee name truncates instead. */
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 0.125rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.spending-legend-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 2rem;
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
  transition:
    transform 120ms cubic-bezier(0.2, 0, 0, 1),
    opacity 120ms ease;
}

/* With a mouse the arrows wait until a row is pointed at; touch and keyboard always see them. */
@media (hover: hover) and (pointer: fine) {
  .spending-legend-row:not(:hover, :focus-visible, [aria-expanded='true']) .spending-chevron {
    opacity: 0;
  }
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

.spending-legend > li > .spending-legend-row > .spending-legend-label,
.spending-legend > li > .spending-legend-row > .spending-legend-amount,
li.spending-legend-row > .spending-legend-label,
li.spending-legend-row > .spending-legend-amount {
  font-size: var(--text-base);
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

/* What a card covers, said quietly in its corner until it's pointed at. */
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

.transactions-empty {
  margin-top: 0.75rem;
  color: var(--app-text-secondary);
  line-height: 1.65;
}

.transactions-list {
  margin: 0.5rem -0.75rem 0;
  padding: 0;
  list-style: none;
}

/* Placeholders line up with the rows that replace them. */
.transactions-card :deep(.skeleton-row) {
  min-height: 3.25rem;
}

.transactions-card :deep(.skeleton-row)::after {
  display: none;
}

.recurring-card :deep(.skeleton-row) {
  min-height: 3.25rem;
}

.recurring-card :deep(.skeleton-row)::after {
  display: none;
}

.upcoming-list {
  margin: 0.5rem 0 0;
  padding: 0;
  list-style: none;
}

.upcoming-item {
  display: grid;
  grid-template:
    'date logo name amount' auto 'date logo meta amount' auto / auto auto minmax(0, 1fr)
    auto;
  align-content: center;
  align-items: center;
  column-gap: 0.75rem;
  min-height: 3.25rem;
}

.upcoming-date {
  grid-area: date;
  width: 2.75rem;
}

.upcoming-logo {
  grid-area: logo;
}

.ledger-date {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.transaction-day {
  display: none;
}
.transactions-card .card-heading,
.recurring-card .card-heading {
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--app-divider);
}
.transactions-list :deep(.payee-icon-fallback),
.candidates-list :deep(.payee-icon-fallback) {
  background: var(--app-surface);
  box-shadow: 0 0 0 1px var(--app-divider);
}

.upcoming-name {
  grid-area: name;
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.upcoming-amount {
  grid-area: amount;
  font-size: var(--text-base);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.upcoming-meta {
  grid-area: meta;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.candidates {
  margin-top: 0.75rem;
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

.candidates-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.candidate {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.25rem;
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

.transaction-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.25rem;
  padding: 0.5rem 0.75rem;
}

.transactions-card :deep(.skeleton-date) {
  display: none;
}

/* With room, a transaction is a single line: who, which bucket, when, how much. */
@container (min-width: 36rem) {
  .transactions-list .transaction-row {
    display: grid;
    grid-template-columns: 4.75rem 2rem minmax(0, 1.3fr) minmax(0, 1fr) 6rem;
  }

  .transactions-list .transaction-day {
    display: block;
  }

  .transactions-list .transaction-details,
  .transactions-list .transaction-figures {
    display: contents;
  }

  .transactions-list .transaction-meta,
  .transactions-list .transaction-date {
    font-size: var(--text-sm);
  }

  .transactions-list .transaction-figures .transaction-date {
    display: none;
  }

  .transactions-list .transaction-amount {
    order: 2;
    justify-self: end;
  }

  .transactions-card :deep(.skeleton-date) {
    display: block;
    width: 4.75rem;
  }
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

.transactions-list .transaction-button {
  border-radius: var(--app-radius-control);
  transition: background-color 120ms ease;
}

@media (hover: hover) {
  .transactions-list .transaction-button:hover {
    background: var(--app-inset-hover);
  }

  .transactions-list .transaction-button:hover :deep(.payee-icon-fallback) {
    background: var(--app-surface);
  }

  .spending-transaction-row:hover .spending-transaction-name {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}

.transaction-button:focus-visible {
  outline: 2px solid var(--app-text);
  outline-offset: 2px;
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

.transaction-title,
.transaction-button .transaction-meta {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
}

.transaction-pending {
  flex: none;
  padding: 0 0.375rem;
  color: var(--app-text-secondary);
  font-size: var(--text-2xs);
  font-weight: 500;
  line-height: 1.6;
  background: var(--app-inset);
  border-radius: calc(var(--app-radius-chip) / 2);
}

.transaction-meta,
.transaction-date {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.transaction-meta-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The amount over its date, both ending at the card's edge. */
.transaction-figures {
  display: grid;
  flex: none;
  gap: 0.0625rem;
  justify-items: end;
  margin-left: auto;
  white-space: nowrap;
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

.balance-account {
  margin-top: 0.375rem;
  color: var(--app-text-secondary);
  font-size: var(--text-base);
}

.balance-change-up {
  color: var(--app-success);
}

/* As tall as the chart it stands in for, with the chart's dots fading in above the message. */
.balance-trend-missing {
  position: relative;
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 0.25rem 1rem;
  min-height: 6rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.balance-trend-missing::before {
  position: absolute;
  inset: 0 0 2.25rem;
  content: '';
  background: radial-gradient(circle, var(--app-dot) 0.125rem, transparent 0.15rem) left bottom /
    0.4375rem 0.4375rem round;
  mask: linear-gradient(transparent, #000);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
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
  font-weight: 600;
  letter-spacing: -0.015em;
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
  .dashboard-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  /* One column, with what's left to spend ahead of the lists. */
  .dashboard-main,
  .dashboard-side {
    display: contents;
  }

  .transactions-card {
    order: 1;
  }

  .recurring-card {
    order: 2;
  }

  .page-content {
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }
}

@media (max-width: 640px) {
  /* The chart has bigger dots here, so it's taller. */
  .balance-chart-skeleton {
    height: 8.25rem !important;
  }

  /* Lists run the width of the page, as everywhere on phones. */
  .transactions-card,
  .recurring-card {
    padding-inline: 0;
  }

  /* Phones show fewer; View all opens the rest. */
  .transactions-card .transactions-list > li:nth-child(n + 6),
  .transactions-card :deep(.skeleton-row:nth-child(n + 6)) {
    display: none;
  }

  /* The button drops under the text, which would otherwise wrap into a narrow column. */
  .plan-todo {
    flex-wrap: wrap;
  }

  .plan-todo .p-button {
    width: 100%;
  }

  .account-prompt {
    min-height: 18rem;
    padding: 2rem 1rem;
  }
}
</style>
