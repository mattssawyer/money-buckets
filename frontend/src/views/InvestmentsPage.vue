<script setup lang="ts">
import { CloudOff, Minus, Plus, TrendingDown, TrendingUp } from '@lucide/vue'
import { computed, onDeactivated, onMounted, onUnmounted, ref, useTemplateRef } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import PageHeader from '../components/PageHeader.vue'
import SkeletonCard from '../components/SkeletonCard.vue'
import AccountTile from '../components/AccountTile.vue'
import BalanceChart from '../components/BalanceChart.vue'
import BalanceSparkline from '../components/BalanceSparkline.vue'
import SkeletonRows from '../components/SkeletonRows.vue'
import AddInvestments from '../components/AddInvestments.vue'
import SameInstitutionNotices from '../components/SameInstitutionNotices.vue'
import {
  getAccounts,
  getLinkedItems,
  updateAccountTracking,
  type PlaidAccount,
  type PlaidItem,
} from '../api/PlaidService'
import {
  getBalanceHistory,
  type BalanceHistory,
  type BalancePoint,
} from '../api/InvestmentsService'
import { accountLabel } from '../accounts/useSelectedAccount'
import {
  RANGES,
  changeOver,
  formatChange,
  formatDay,
  formatShortChange,
  latestValue,
  rangeStart,
  sumOfPoints,
  type Change,
  type Range,
} from '../investments/history'
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery'
import { formatMoney, formatWholeDollars } from '../money'
import { gray } from '../palette'
import { PLAN_COLORS } from '../spendingPlan/plan'
import { closePlaidLink, linkItem } from '../plaid/plaidLink'

const NET_WORTH_COLOR = gray[900]

/** What net worth is made of, in the order it's listed: what's invested, what's in the bank, what's owed. */
type Group = 'investments' | 'bank' | 'debts'

const GROUPS: { id: Group; heading: string; color: string }[] = [
  { id: 'investments', heading: 'Invested', color: PLAN_COLORS.investments },
  // Blue is for fixed costs, so cash is drawn in ink like net worth.
  { id: 'bank', heading: 'Cash', color: gray[900] },
  // Mid gray against cash's ink, so the two read apart at the same weight.
  { id: 'debts', heading: 'Owed', color: gray[500] },
]

// "brokerage" is Plaid's legacy name for the investment type.
const GROUP_OF: Record<string, Group> = {
  investment: 'investments',
  brokerage: 'investments',
  depository: 'bank',
  credit: 'debts',
  loan: 'debts',
}

const SUBTYPE_LABELS: Record<string, string> = {
  '401k': '401(k)',
  '403B': '403(b)',
  '457b': '457(b)',
  '529': '529',
  brokerage: 'Brokerage',
  hsa: 'HSA',
  ira: 'IRA',
  roth: 'Roth IRA',
  'roth 401k': 'Roth 401(k)',
  'sep ira': 'SEP IRA',
  'simple ira': 'SIMPLE IRA',
  crypto: 'Crypto',
  'credit card': 'Credit card',
  'cash management': 'Cash management',
  'money market': 'Money market',
  cd: 'CD',
}

const GROUP_KIND: Record<Group, string> = {
  investments: 'Investment',
  bank: 'Bank account',
  debts: 'Loan',
}

const phone = useMediaQuery(PHONE_QUERY)
const range = ref<Range>('3M')
const loading = ref(true)
const loadError = ref(false)
const historyLoading = ref(false)
const historyError = ref(false)
const items = ref<PlaidItem[]>([])
const accounts = ref<PlaidAccount[]>([])
const history = ref<BalanceHistory>()
const linking = ref(false)
const linkError = ref('')
const sameInstitution = ref<PlaidItem[]>([])
// What the big chart shows instead of net worth, if the user picked something: an account, or one of
// the groups by its id.
const focusedId = ref<string>()
const figure = useTemplateRef<HTMLElement>('figure')
// The account being left out of net worth or added back; one is saved at a time.
const savingId = ref<string>()
const leaveOutError = ref('')
let disposed = false
let latestHistoryRequest = 0

const netWorth = computed(() => history.value?.net_worth ?? [])
const netWorthValue = computed(() => latestValue(netWorth.value))
const netWorthChange = computed(() => changeOver(netWorth.value))
const leftOutCount = computed(() => history.value?.left_out_of_net_worth.length ?? 0)
const accountChanges = computed(() =>
  [
    ...(history.value?.accounts_added ?? []).map((change) => ({ ...change, verb: 'added' })),
    ...(history.value?.accounts_dropped ?? []).map((change) => ({ ...change, verb: 'removed' })),
  ].sort((a, b) => a.date.localeCompare(b.date)),
)

/**
 * A row for every account that makes up net worth, a shared one at the user's share. Debts are what's
 * owed, above zero, so up always means owing more. Accounts the user left out have no row; they're
 * listed under the rest to add back.
 */
const rows = computed(() =>
  (history.value?.accounts ?? []).flatMap((series) => {
    const account = accounts.value.find((candidate) => candidate.account_id === series.account_id)
    const group = account ? GROUP_OF[account.type] : undefined
    if (!account || !group || !account.counts_in_net_worth) return []
    const points = yourShare(series.points, account)
    return [
      {
        id: series.account_id,
        group,
        name: accountLabel(account),
        shortName: account.name,
        type: account.type,
        subtype: account.subtype,
        kind: kind(account, group, phone.value),
        color: GROUPS.find((candidate) => candidate.id === group)!.color,
        points,
        value: latestValue(points),
        change: changeOver(points),
      },
    ]
  }),
)

/** The three things net worth is made of, each with its accounts and what they add up to. */
const accountGroups = computed(() =>
  GROUPS.map((group) => {
    const listed = rows.value.filter((row) => row.group === group.id)
    const notInDollars = new Set(history.value?.left_out_of_net_worth)
    // Only what net worth counts, so the three explain it: other currencies can't be added in.
    const points = sumOfPoints(
      listed.filter((row) => !notInDollars.has(row.id)).map((row) => row.points),
    )
    return {
      ...group,
      rows: listed,
      points,
      value: latestValue(points),
      change: changeOver(points),
    }
  }),
)

/** Accounts of a kind net worth counts that the user chose to leave out of it. */
const leftOut = computed(() =>
  accounts.value
    .filter((account) => GROUP_OF[account.type] && !account.counts_in_net_worth)
    .map((account) => ({
      id: account.account_id,
      name: accountLabel(account),
      kind: kind(account, GROUP_OF[account.type]!),
    })),
)

// An account that's since been dropped or left out of net worth has no row to focus.
const focused = computed(() => rows.value.find((row) => row.id === focusedId.value))
const focusedGroup = computed(() =>
  accountGroups.value.find((group) => group.id === focusedId.value && group.points.length),
)

/** What the big chart shows: net worth, or the account in focus. */
const shown = computed(() =>
  focused.value
    ? {
        label: focused.value.name,
        detail: focused.value.kind,
        color: focused.value.color,
        points: focused.value.points,
        value: focused.value.value,
        change: focused.value.change,
        debt: focused.value.group === 'debts',
      }
    : focusedGroup.value
      ? {
          label: focusedGroup.value.heading,
          detail: '',
          color: focusedGroup.value.color,
          points: focusedGroup.value.points,
          value: focusedGroup.value.value,
          change: focusedGroup.value.change,
          debt: focusedGroup.value.id === 'debts',
        }
      : {
          label: 'Net worth',
          detail: '',
          color: NET_WORTH_COLOR,
          points: netWorth.value,
          value: netWorthValue.value,
          change: netWorthChange.value,
          debt: false,
        },
)

function yourShare(points: BalancePoint[], account: PlaidAccount) {
  return points.map((point) => ({
    date: point.date,
    value: Math.round(point.value * account.share_percent) / 100,
  }))
}

/** A phone's rows have no room for the last digits beside the name, so they go here. */
function kind(account: PlaidAccount, group: Group, withMask = false) {
  const subtype = account.subtype
  const label = subtype
    ? (SUBTYPE_LABELS[subtype] ?? subtype.charAt(0).toUpperCase() + subtype.slice(1))
    : GROUP_KIND[group]
  // An account often carries its kind as its name ("Roth IRA"), which is already on the line above.
  const labelWithMask = label === account.name ? `••${account.mask}` : `${label} ••${account.mask}`
  return [
    withMask && account.mask ? labelWithMask : label,
    account.share_percent < 100 ? `Your\u00a0${account.share_percent}%` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Puts an account or a group on the big chart, or with the one already there, goes back to net worth. */
function focus(id: string) {
  focusedId.value = focusedId.value === id ? undefined : id
  // The big chart may be scrolled out of view above the rows.
  if (focusedId.value) figure.value?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
}

onMounted(() => load())
onDeactivated(closePlaidLink)
onUnmounted(() => {
  disposed = true
  closePlaidLink()
})

/** In place keeps the page showing while it reloads, as after adding investments to a connection. */
async function load({ inPlace = false } = {}) {
  if (!inPlace) loading.value = true
  loadError.value = false
  try {
    const [linked, stored, balances] = await Promise.all([
      getLinkedItems(),
      getAccounts(),
      getBalanceHistory(rangeStart(range.value, new Date())),
    ])
    if (disposed) return
    items.value = linked
    accounts.value = stored
    history.value = balances
  } catch {
    if (!disposed) loadError.value = true
  } finally {
    if (!disposed) loading.value = false
  }
}

/** Loads everything again behind what's on screen, which stays if that fails. */
async function refresh() {
  if (loading.value) return
  if (loadError.value) return load()
  const request = ++latestHistoryRequest
  historyLoading.value = false
  try {
    const [linked, stored, balances] = await Promise.all([
      getLinkedItems(),
      getAccounts(),
      getBalanceHistory(rangeStart(range.value, new Date())),
    ])
    // A range picked or an account left out meanwhile is newer than this.
    if (disposed || request !== latestHistoryRequest) return
    items.value = linked
    accounts.value = stored
    history.value = balances
  } catch {
    // What's on screen is still the last answer.
  }
}
defineExpose({ refresh })

function selectRange(next: Range) {
  if (next === range.value) return
  range.value = next
  return reloadHistory()
}

/**
 * Loads the chosen range again and ignores results or errors from requests that a newer one has
 * replaced: for an earlier range, or from before an account was left out or added back.
 */
async function reloadHistory() {
  const request = ++latestHistoryRequest
  const current = () => !disposed && request === latestHistoryRequest
  historyLoading.value = true
  historyError.value = false
  try {
    const balances = await getBalanceHistory(rangeStart(range.value, new Date()))
    if (current()) history.value = balances
  } catch {
    if (current()) historyError.value = true
  } finally {
    // A newer request still loading owns these flags.
    if (current()) historyLoading.value = false
  }
}

/**
 * Leaves an account out of net worth, or adds it back: the same choice as on the Accounts page.
 * Its row goes or comes back at once, and net worth is worked out again without it.
 */
async function countInNetWorth(accountId: string, counts: boolean) {
  const account = accounts.value.find((candidate) => candidate.account_id === accountId)
  if (!account || savingId.value) return
  savingId.value = accountId
  leaveOutError.value = ''
  try {
    const saved = await updateAccountTracking(accountId, {
      tracks_spending: account.tracks_spending,
      counts_in_net_worth: counts,
      share_percent: account.share_percent,
    })
    if (disposed) return
    accounts.value = accounts.value.map((candidate) =>
      candidate.account_id === accountId ? saved : candidate,
    )
    if (focusedId.value === accountId) focusedId.value = undefined
    void reloadHistory()
  } catch {
    if (!disposed) {
      leaveOutError.value = `We couldn’t ${counts ? 'add' : 'leave out'} ${accountLabel(account)}. Please try again.`
    }
  } finally {
    if (!disposed) savingId.value = undefined
  }
}

async function linkInvestmentAccount() {
  if (linking.value) return
  linking.value = true
  linkError.value = ''
  try {
    const result = await linkItem({ investments: true })
    if (disposed || !result) return
    sameInstitution.value = result.same_institution
    await load()
  } catch {
    if (!disposed) linkError.value = 'We couldn’t connect that account. Please try again.'
  } finally {
    if (!disposed) linking.value = false
  }
}

function forgetOlder(itemIds: string[]) {
  sameInstitution.value = sameInstitution.value.filter((item) => !itemIds.includes(item.item_id))
}

function onOlderRemoved(itemIds: string[]) {
  forgetOlder(itemIds)
  void load()
}

/** Under half a cent rounds to $0.00, which shouldn't look like a rise or a fall. */
function isFlat(change: Change) {
  return Math.abs(change.amount) < 0.005
}

function changeIcon(change: Change) {
  if (isFlat(change)) return Minus
  return change.amount < 0 ? TrendingDown : TrendingUp
}

/** Green is for the better: more of what's owned, or less of what's owed. */
function changeClass(change: Change, debt = false) {
  if (isFlat(change)) return 'flat'
  return change.amount < 0 === debt ? 'better' : 'worse'
}

const rangeName = computed(() => (range.value === 'All' ? 'all time' : range.value))
</script>

<template>
  <main class="investments-page page-scroller" aria-labelledby="investments-heading">
    <PageHeader title="Investments" heading-id="investments-heading">
      <Button
        v-if="items.length || loadError"
        :label="linking ? 'Connecting…' : 'Link investment account'"
        :aria-label="linking ? 'Connecting…' : 'Link investment account'"
        :loading="linking"
        :disabled="linking"
        class="link-button"
        @click="linkInvestmentAccount"
      >
        <template #icon v-if="!linking">
          <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
        </template>
      </Button>
    </PageHeader>

    <SameInstitutionNotices
      :items="sameInstitution"
      @removed="onOlderRemoved"
      @dismiss="forgetOlder"
    />
    <Message v-if="linkError" severity="error">{{ linkError }}</Message>

    <div v-if="loading" class="page-loading" role="status" aria-label="Loading your investments">
      <SkeletonCard height="22rem" :lines="2" />
      <div class="account-columns">
        <SkeletonRows v-for="column in 3" :key="column" :rows="3" />
      </div>
    </div>

    <section v-else-if="loadError" class="panel prompt" aria-labelledby="load-error-heading">
      <div class="prompt-content">
        <div class="prompt-icon" aria-hidden="true">
          <CloudOff :size="24" :stroke-width="1.75" />
        </div>
        <h2 id="load-error-heading">We couldn’t load your investments.</h2>
        <p>Check your connection and try again.</p>
        <Button label="Try again" severity="secondary" @click="load()" />
      </div>
    </section>

    <section v-else-if="!items.length" class="panel prompt" aria-labelledby="empty-heading">
      <div class="prompt-content">
        <div class="prompt-icon" aria-hidden="true">
          <TrendingUp :size="24" :stroke-width="1.75" />
        </div>
        <h2 id="empty-heading">Track your investments</h2>
        <p>
          Link an IRA, 401(k) or brokerage account to follow its balance, alongside your net worth
          across everything you’ve connected.
        </p>
        <Button
          :label="linking ? 'Connecting…' : 'Link investment account'"
          :loading="linking"
          :disabled="linking"
          @click="linkInvestmentAccount"
        />
      </div>
    </section>

    <template v-else>
      <section
        ref="figure"
        class="panel net-worth"
        :class="{ refreshing: historyLoading }"
        aria-labelledby="net-worth-heading"
      >
        <div class="figure-heading">
          <div class="figure-title">
            <h2 id="net-worth-heading" class="figure-label">
              {{ shown.label }}
              <span v-if="shown.detail" class="figure-detail">· {{ shown.detail }}</span>
            </h2>
            <Button
              v-if="focused || focusedGroup"
              label="Back to net worth"
              size="small"
              severity="secondary"
              text
              class="figure-back"
              @click="focusedId = undefined"
            />
          </div>
          <p v-if="shown.value != null" class="hero-figure">{{ formatMoney(shown.value) }}</p>
          <p v-if="shown.change" class="change">
            <component
              :is="changeIcon(shown.change)"
              :size="16"
              :stroke-width="1.75"
              :class="changeClass(shown.change, shown.debt)"
              aria-hidden="true"
            />
            {{ formatChange(shown.change) }}
            <span class="change-range">{{ rangeName }}</span>
          </p>
        </div>

        <div class="range-row">
          <div class="range-picker" role="radiogroup" aria-label="Time range">
            <button
              v-for="option in RANGES"
              :key="option"
              type="button"
              role="radio"
              class="range-option hit-area"
              :aria-checked="range === option"
              @click="selectRange(option)"
            >
              {{ option }}
            </button>
          </div>
          <Message v-if="historyError" severity="error" size="small">
            We couldn’t load that range.
          </Message>
        </div>

        <!-- One day of history still draws, as a flat line at that day's value, at a smaller size
          until there's a trend to show. -->
        <BalanceChart
          v-if="shown.points.length"
          :points="shown.points"
          :label="shown.label"
          :color="shown.color"
          :height="shown.points.length > 1 ? '16rem' : '8rem'"
          :added="focused || focusedGroup ? undefined : history?.accounts_added"
          :dropped="focused || focusedGroup ? undefined : history?.accounts_dropped"
        />
        <p v-else class="history-note">
          Your first balances are recorded the next time your accounts sync.
        </p>

        <Button
          v-if="focused"
          label="Leave out of net worth"
          size="small"
          severity="secondary"
          class="leave-out-button"
          :disabled="savingId !== undefined"
          @click="countInNetWorth(focused.id, false)"
        />
        <template v-else-if="!focusedGroup">
          <ul
            v-if="accountChanges.length"
            class="account-changes"
            aria-label="Accounts added and removed"
          >
            <li v-for="change in accountChanges" :key="`${change.verb}-${change.account_id}`">
              {{ formatDay(change.date, true) }} · {{ change.name }} {{ change.verb }}
            </li>
          </ul>
          <p v-if="leftOutCount" class="footnote">
            Net worth leaves out {{ leftOutCount }}
            {{ leftOutCount === 1 ? 'account that isn’t' : 'accounts that aren’t' }} in US dollars.
          </p>
        </template>
      </section>

      <Message v-if="leaveOutError" severity="error">{{ leaveOutError }}</Message>

      <div class="account-columns">
        <template v-for="group in accountGroups" :key="group.id">
          <section
            v-if="group.rows.length || group.id === 'investments'"
            class="accounts-section"
            :aria-labelledby="`accounts-heading-${group.id}`"
          >
            <div
              class="group-summary"
              :class="{
                'group-pickable': group.points.length,
                'group-focused': focusedId === group.id,
                refreshing: historyLoading,
              }"
              @click="group.points.length && focus(group.id)"
            >
              <h2 :id="`accounts-heading-${group.id}`" class="group-heading">
                <!-- The whole summary takes the click; the name is what a keyboard reaches. -->
                <button
                  v-if="group.points.length"
                  type="button"
                  class="account-focus"
                  :aria-pressed="focusedId === group.id"
                  :aria-label="`${group.heading}: show on the big chart`"
                  @click.stop="focus(group.id)"
                >
                  {{ group.heading }}
                </button>
                <template v-else>{{ group.heading }}</template>
              </h2>
              <template v-if="group.value != null">
                <p class="group-value">{{ formatWholeDollars(group.value) }}</p>
                <p v-if="group.change" class="change small">
                  <component
                    :is="changeIcon(group.change)"
                    :size="14"
                    :stroke-width="1.75"
                    :class="changeClass(group.change, group.id === 'debts')"
                    aria-hidden="true"
                  />
                  {{ formatChange(group.change) }}
                  <span>{{ rangeName }}</span>
                </p>
                <BalanceSparkline class="group-trend" :points="group.points" :color="group.color" />
              </template>
            </div>
            <ul v-if="group.rows.length" class="account-rows">
              <li
                v-for="row in group.rows"
                :key="row.id"
                class="account-row"
                :class="{
                  refreshing: historyLoading,
                  'account-row-focused': focusedId === row.id,
                }"
                :aria-label="row.name"
                @click="focus(row.id)"
              >
                <AccountTile :type="row.type" :subtype="row.subtype" />
                <span class="account-text">
                  <!-- The whole row takes the click; the name is what a keyboard reaches. -->
                  <button
                    type="button"
                    class="account-focus"
                    :aria-pressed="focusedId === row.id"
                    :aria-label="`Show ${row.name} on the big chart`"
                    @click.stop="focus(row.id)"
                  >
                    {{ phone ? row.shortName : row.name }}
                  </button>
                  <span class="account-kind">{{ row.kind }}</span>
                </span>
                <BalanceSparkline
                  v-if="row.points.length"
                  class="account-trend"
                  :points="row.points"
                  :color="row.color"
                />
                <span class="account-figures">
                  <span v-if="row.value != null" class="account-value">
                    {{ formatMoney(row.value) }}
                  </span>
                  <span v-else class="account-kind">No balance yet</span>
                  <span v-if="row.change" class="change small">
                    <component
                      :is="changeIcon(row.change)"
                      :size="14"
                      :stroke-width="1.75"
                      :class="changeClass(row.change, row.group === 'debts')"
                      aria-hidden="true"
                    />
                    {{ phone ? formatShortChange(row.change) : formatChange(row.change) }}
                  </span>
                </span>
              </li>
            </ul>
            <div v-else class="panel prompt compact">
              <div class="prompt-content">
                <h3>No investment accounts yet</h3>
                <p>
                  Link a new one, or add investments from an institution you’ve already connected.
                </p>
              </div>
            </div>
          </section>
        </template>
      </div>

      <section v-if="leftOut.length" class="left-out" aria-labelledby="left-out-heading">
        <h2 id="left-out-heading" class="section-heading">Left out of net worth</h2>
        <ul class="left-out-list">
          <li v-for="account in leftOut" :key="account.id" class="left-out-row">
            <span class="left-out-name">
              {{ account.name }}
              <span class="left-out-kind">· {{ account.kind }}</span>
            </span>
            <Button
              label="Add back"
              size="small"
              severity="secondary"
              outlined
              :disabled="savingId !== undefined"
              :aria-label="`Add ${account.name} back to net worth`"
              @click="countInNetWorth(account.id, true)"
            />
          </li>
        </ul>
      </section>

      <AddInvestments :items="items" @added="load({ inPlace: true })" />
    </template>
  </main>
</template>

<style scoped>
.investments-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
  min-height: 0;
  padding: var(--app-page-padding);
  overflow: auto;
}

.page-loading {
  display: grid;
  gap: 1.25rem;
}

.prompt {
  display: grid;
  min-height: 24rem;
  padding: 3rem 1.5rem;
  place-items: center;
}

.prompt.compact {
  min-height: 0;
  padding: 2rem 1.5rem;
}

.prompt-content {
  width: min(100%, 27rem);
  text-align: center;
}

.prompt-icon {
  display: grid;
  width: 3rem;
  height: 3rem;
  margin: 0 auto 1.25rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: var(--app-radius-control);
}

.prompt h2 {
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.015em;
}

.prompt h3 {
  font-size: var(--text-md);
  font-weight: 550;
}

.prompt p {
  margin: 0.75rem 0 1.5rem;
  color: var(--app-text-secondary);
  line-height: 1.7;
}

.prompt.compact p {
  margin-bottom: 0;
}

.range-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.range-picker {
  display: inline-flex;
  gap: 0.125rem;
  padding: 0.1875rem;
  background: var(--app-inset);
  border-radius: var(--app-radius-control);
}

.range-option {
  min-width: 2.75rem;
  padding: 0.375rem 0.625rem;
  color: var(--app-text-secondary);
  font: inherit;
  font-weight: 500;
  background: transparent;
  border: 0;
  /* Inside the control by its padding, so its corners are that much tighter. */
  border-radius: calc(var(--app-radius-control) - 0.1875rem);
  cursor: pointer;
}

.range-option:hover {
  color: var(--app-text);
}

.range-option[aria-checked='true'] {
  color: var(--app-text);
  background: var(--app-surface);
  box-shadow: var(--app-shadow-border);
}

.net-worth {
  display: grid;
  gap: 1.25rem;
  padding: 1.125rem 1.25rem 1.25rem;
}

.refreshing {
  opacity: 0.6;
  transition: opacity 150ms;
}

.figure-label,
.section-heading {
  font-size: var(--text-md);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
}

.figure-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 1.75rem;
}

.figure-detail {
  color: var(--app-text-secondary);
  font-weight: 400;
}

.figure-back {
  flex: none;
  margin-right: -0.5rem;
}

.hero-figure {
  margin-top: 0.25rem;
  font-size: var(--text-4xl);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}

.change {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin-top: 0.5rem;
  font-variant-numeric: tabular-nums;
}

.change.small {
  justify-content: flex-end;
  margin-top: 0.125rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.change .better {
  color: var(--app-success);
}

.change .worse {
  color: var(--app-text);
}

.change .flat {
  color: var(--app-text-secondary);
}

.change-range {
  color: var(--app-text-secondary);
}

.history-note {
  padding: 2.5rem 1rem;
  color: var(--app-text-secondary);
  text-align: center;
  background: var(--app-inset);
  border-radius: var(--app-radius-control);
}

.account-changes {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1.25rem;
  padding: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  list-style: none;
}

.footnote {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

/* Lists sit on the page under a ruled heading, in line with the text in the card above. */
.account-columns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2.25rem 2.5rem;
  align-items: start;
  margin-top: 0.5rem;
  padding: 0 1.25rem;
}

.accounts-section {
  /* Rows fit themselves to the column they're in. */
  container-type: inline-size;
}

.left-out {
  padding: 0 1.25rem;
}

/* What the accounts below add up to. Picking it puts the total on the big chart. */
.group-summary {
  position: relative;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--app-divider);
}

.group-pickable {
  cursor: pointer;
}

/* The highlight reaches past the text, as on the rows. */
.group-pickable::before {
  position: absolute;
  inset: -0.625rem -0.75rem 0.375rem;
  z-index: -1;
  content: '';
  border-radius: var(--app-radius-control);
  transition: background-color 120ms ease;
}

.group-pickable:hover::before,
.group-pickable:active::before {
  background: var(--app-inset);
}

.group-focused::before,
.group-focused:hover::before {
  background: var(--app-inset-hover);
}

.group-heading {
  font-size: var(--text-base);
  font-weight: 500;
}

.group-value {
  margin-top: 0.25rem;
  font-size: var(--text-xl);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.group-summary .change {
  justify-content: flex-start;
}

.group-trend {
  width: 100%;
  height: 2.5rem;
  margin-top: 0.875rem;
}

.accounts-section > .prompt {
  margin-top: 0.75rem;
}

.account-rows {
  margin: 0.5rem 0 0;
  padding: 0;
  list-style: none;
}

/* A row puts its account on the big chart. The highlight reaches past the text. */
.account-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.5rem;
  margin: 0 -0.75rem;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  border-radius: var(--app-radius-control);
  transition: background-color 120ms ease;
}

.account-row:hover,
.account-row:active {
  background: var(--app-inset);
}

.account-row-focused,
.account-row-focused:hover {
  background: var(--app-inset-hover);
}

.account-text,
.account-figures {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
}

/* A narrow column leaves the shape to the total above it. */
.account-trend {
  display: none;
  width: 100%;
  height: 1.5rem;
}

@container (min-width: 32rem) {
  .account-row {
    grid-template-columns: auto minmax(0, 1fr) 5rem 10.5rem;
  }

  .account-trend {
    display: block;
  }
}

/* Three columns don't fit beside the rail, or on phones. */
@media (max-width: 1100px) {
  .account-columns {
    grid-template-columns: minmax(0, 1fr);
  }

  .group-summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    column-gap: 1rem;
  }

  .group-summary > :not(.group-trend) {
    grid-column: 1;
  }

  .group-trend {
    grid-row: 1 / span 3;
    grid-column: 2;
    align-self: center;
    margin-top: 0;
  }
}

/* Beside the figure where there's room, and under the chart on a phone. */
@media (min-width: 641px) {
  .net-worth {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .net-worth > :not(.figure-heading, .range-row) {
    grid-column: 1 / -1;
  }

  .net-worth > .range-row {
    flex-direction: column;
    align-items: flex-end;
    align-self: start;
  }
}

.leave-out-button {
  justify-self: start;
}

.left-out {
  display: grid;
  gap: 0.5rem;
}

.left-out-list {
  display: grid;
  padding: 0;
  list-style: none;
}

.left-out-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  max-width: 34rem;
  padding: 0.5rem 0;
  border-top: 1px solid var(--app-divider);
}

.left-out-name {
  min-width: 0;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.left-out-kind {
  color: var(--app-text-secondary);
  font-weight: 400;
}

.account-focus {
  padding: 0;
  color: inherit;
  background: none;
  border: 0;
  font: inherit;
  font-weight: 500;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.account-focus:focus-visible {
  outline: 2px solid var(--app-text);
  outline-offset: 2px;
  border-radius: var(--app-radius-chip);
}

.account-kind {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.account-figures {
  text-align: right;
}

.account-value {
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .investments-page {
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }
}

@media (max-width: 640px) {
  /* The range goes under the chart, as wide as it, where a thumb reaches. */
  .net-worth > .range-row {
    order: 1;
  }

  .range-picker {
    display: flex;
    width: 100%;
  }

  .range-option {
    flex: 1;
    min-width: 0;
  }

  .account-row {
    grid-template-columns: auto minmax(0, 1fr) 3.5rem 5.25rem;
  }

  .account-trend {
    display: block;
  }

  .prompt {
    min-height: 20rem;
    padding: 2rem 1.25rem;
  }
}

@media (max-width: 640px) {
  /* Lists run the width of the page, which leaves names the room they need. */
  .account-columns,
  .left-out {
    padding: 0;
  }

  .account-row {
    margin: 0 -0.5rem;
    padding: 0.5rem;
  }

  /* The change stays on one line, and the trend line has what's left. */
  .group-summary {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .group-summary .change {
    white-space: nowrap;
  }
}

@media (max-width: 360px) {
  /* The smallest phones have room for the name or the line, not both. */
  .account-row {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }

  .account-trend {
    display: none;
  }
}
</style>
