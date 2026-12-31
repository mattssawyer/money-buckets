<script setup lang="ts">
import { computed, defineAsyncComponent, ref, useTemplateRef } from 'vue'
import Message from 'primevue/message'
import type { PlaidAccount } from '../api/PlaidService'
import type { BalanceHistory } from '../api/InvestmentsService'
import AccountDetails from './AccountDetails.vue'
import AccountTile from './AccountTile.vue'
import AppDialog from './AppDialog.vue'
import BalanceSparkline from './BalanceSparkline.vue'
import { accountLabel } from '../accounts/useSelectedAccount'
import { kindLabel, useAccountTracking } from '../accounts/useAccountTracking'
import { formatMoney, formatWholeDollars } from '../money'
import { gray } from '../palette'
import { refreshSidebar } from '../sidebar'
import { TAB_BAR_QUERY, useMediaQuery } from '../useMediaQuery'

/**
 * The user's accounts, grouped by kind with what each group adds up to. Picking one shows its
 * details beside the list, or in a sheet on phones.
 */
const accounts = defineModel<PlaidAccount[]>('accounts', { required: true })
/** The account whose details show; without one, the first. */
const selectedId = defineModel<string>('selected')
const { history, historyFailed } = defineProps<{
  /** Undefined until loaded. */
  history?: BalanceHistory
  historyFailed?: boolean
}>()

const TransactionsDialog = defineAsyncComponent(() => import('./TransactionsDialog.vue'))

const GROUPS: Array<{ id: string; title: string; types: string[]; owed?: boolean }> = [
  { id: 'bank', title: 'Bank accounts', types: ['depository'] },
  // "brokerage" is Plaid's legacy name for the investment type.
  { id: 'investment', title: 'Investments', types: ['investment', 'brokerage'] },
  { id: 'owed', title: 'Cards and loans', types: ['credit', 'loan'], owed: true },
]

const tracking = useAccountTracking(accounts)
const { saving, failedAccounts, isShared } = tracking

const groups = computed(() => {
  const known = new Set(GROUPS.flatMap((group) => group.types))
  return [
    ...GROUPS.map((group) => ({
      ...group,
      accounts: accounts.value.filter((account) => group.types.includes(account.type)),
    })),
    {
      id: 'other',
      title: 'Other accounts',
      owed: false,
      accounts: accounts.value.filter((account) => !known.has(account.type)),
    },
  ]
    .filter((group) => group.accounts.length)
    .map((group) => ({ ...group, total: groupTotal(group.accounts, group.owed) }))
})

/** What the group's accounts hold at the user's share. Only US dollars can be added together. */
function groupTotal(listed: PlaidAccount[], owed = false) {
  const counted = listed.filter(
    (account) => account.balances.current != null && account.balances.iso_currency_code === 'USD',
  )
  if (!counted.length) return ''
  const total = counted.reduce((sum, account) => sum + yourBalance(account)!, 0)
  const some = counted.length < listed.length ? ' in US dollars' : ''
  return `${formatWholeDollars(total)}${owed ? ' owed' : ''}${some}`
}

/** The user's part of the balance, which is a positive amount for what's owed too. */
function yourBalance(account: PlaidAccount) {
  const { current } = account.balances
  return current == null ? null : (current * account.share_percent) / 100
}

function money(account: PlaidAccount, amount: number) {
  return formatMoney(amount, account.balances.iso_currency_code ?? 'USD')
}

/** What kind it is, or for a shared account what it's part of, and what it's left out of. */
function detail(account: PlaidAccount) {
  const shared =
    isShared(account) && account.balances.current != null
      ? `Your\u00a0${account.share_percent}% of ${money(account, account.balances.current)}`
      : ''
  // An account often carries its kind as its name ("Roth IRA").
  const kind = kindLabel(account) === account.name ? '' : kindLabel(account)
  const mask = account.mask ? `••${account.mask}` : ''
  return [[shared || kind, mask].filter(Boolean).join(' '), leftOutOf(account)]
    .filter(Boolean)
    .join(' · ')
}

/** Most accounts count toward everything they can, so only an exception is worth saying. */
function leftOutOf(account: PlaidAccount) {
  const spendingOff = account.trackable && !account.tracks_spending
  if (!account.counts_in_net_worth) {
    return account.tracks_spending ? 'Not in net worth' : 'Not counted'
  }
  return spendingOff ? 'Not in spending' : ''
}

const points = computed(
  () => new Map(history?.accounts.map((series) => [series.account_id, series.points])),
)

/** Undefined while the history loads, and empty for an account without any. */
function pointsOf(account: PlaidAccount) {
  return history ? (points.value.get(account.account_id) ?? []) : undefined
}

const inSheet = useMediaQuery(TAB_BAR_QUERY)
const sheetVisible = ref(false)
/** Beside the list there's always one showing; the first one until another is picked. */
const selected = computed(
  () =>
    accounts.value.find((account) => account.account_id === selectedId.value) ??
    groups.value[0]?.accounts[0],
)

function select(account: PlaidAccount) {
  selectedId.value = account.account_id
  if (inSheet.value) sheetVisible.value = true
}

const details = useTemplateRef<{ refresh: () => Promise<void> }>('details')
// The dialog is loaded the first time it's opened, then kept, so it can close and hand focus back.
const transactionsOpened = ref(false)
const transactionsVisible = ref(false)

function openTransactions() {
  transactionsOpened.value = true
  transactionsVisible.value = true
}

function onTransactionsChanged() {
  void details.value?.refresh()
  void refreshSidebar()
}
defineExpose({ refresh: async () => details.value?.refresh() })
</script>

<template>
  <div class="account-settings">
    <Message
      v-for="failed in failedAccounts.filter(
        (each) => each.account_id !== selected?.account_id || (inSheet && !sheetVisible),
      )"
      :key="failed.account_id"
      severity="error"
      class="save-error"
    >
      We couldn’t save the change to {{ accountLabel(failed) }}. Try again.
    </Message>

    <div class="account-columns">
      <div class="account-groups">
        <section
          v-for="group in groups"
          :key="group.id"
          :aria-labelledby="`account-group-${group.id}`"
        >
          <header class="group-heading">
            <h2 :id="`account-group-${group.id}`" class="card-title">{{ group.title }}</h2>
            <span class="group-total">{{ group.total }}</span>
          </header>
          <ul class="account-list">
            <li v-for="account in group.accounts" :key="account.account_id">
              <button
                type="button"
                class="account-row"
                :class="{ 'account-selected': !inSheet && account === selected }"
                :aria-pressed="inSheet ? undefined : account === selected"
                :aria-haspopup="inSheet ? 'dialog' : undefined"
                :aria-busy="saving.has(account.account_id)"
                @click="select(account)"
              >
                <AccountTile :type="account.type" :subtype="account.subtype" />
                <span class="account-text">
                  <span class="account-name">{{ account.name }}</span>
                  <span class="account-detail">{{ detail(account) }}</span>
                </span>
                <BalanceSparkline
                  v-if="pointsOf(account)?.length"
                  class="account-trend"
                  :points="pointsOf(account)!"
                  :color="gray[900]"
                />
                <span class="account-balance">{{
                  account.balances.current == null ? '—' : money(account, yourBalance(account)!)
                }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>

      <aside
        v-if="!inSheet && selected"
        class="panel details-panel"
        :aria-label="accountLabel(selected)"
      >
        <h2 class="details-title">
          <AccountTile :type="selected.type" :subtype="selected.subtype" />
          <span>{{ accountLabel(selected) }}</span>
        </h2>
        <AccountDetails
          ref="details"
          :account="selected"
          :tracking="tracking"
          :points="pointsOf(selected)"
          :history-failed="historyFailed"
          @open-transactions="openTransactions"
        />
      </aside>
    </div>

    <AppDialog
      v-if="inSheet"
      v-model:visible="sheetVisible"
      class="bottom-sheet"
      aria-labelledby="account-sheet-title"
      :style="{ width: 'min(28rem, calc(100vw - 2rem))' }"
    >
      <template #header>
        <!-- Opening focuses the title rather than ringing the close button. -->
        <h2 v-if="selected" id="account-sheet-title" class="details-title" tabindex="-1" autofocus>
          <AccountTile :type="selected.type" :subtype="selected.subtype" />
          <span>{{ accountLabel(selected) }}</span>
        </h2>
      </template>
      <AccountDetails
        v-if="selected"
        ref="details"
        :account="selected"
        :tracking="tracking"
        :points="pointsOf(selected)"
        :history-failed="historyFailed"
        @open-transactions="openTransactions"
      />
    </AppDialog>

    <TransactionsDialog
      v-if="transactionsOpened && selected"
      v-model:visible="transactionsVisible"
      :account-id="selected.account_id"
      :account-label="accountLabel(selected)"
      @changed="onTransactionsChanged"
    />
  </div>
</template>

<style scoped>
.account-settings {
  display: grid;
  gap: 1.25rem;
}

.save-error {
  margin: 0;
}

.account-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(19rem, 1fr);
  gap: 2rem;
  align-items: start;
  padding-left: 1.25rem;
}

.account-groups {
  display: grid;
  gap: 2rem;
  min-width: 0;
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

.account-list {
  margin: 0.375rem 0 0;
  padding: 0;
  list-style: none;
}

/* The highlight reaches past the text. */
.account-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) 5rem minmax(6.5rem, auto);
  align-items: center;
  gap: 0.75rem;
  width: calc(100% + 1.5rem);
  min-height: 3.5rem;
  margin: 0 -0.75rem;
  padding: 0.5rem 0.75rem;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-control);
  transition: background-color 120ms ease;
}

.account-row:hover,
.account-row:active {
  background: var(--app-inset);
}

.account-selected,
.account-selected:hover {
  background: var(--app-inset-hover);
}

.account-row:focus-visible {
  outline-offset: -2px;
}

.account-text {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
}

.account-name {
  font-weight: 500;
  overflow-wrap: anywhere;
}

.account-detail {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.account-trend {
  width: 100%;
  height: 1.5rem;
}

.account-balance {
  grid-column: 4;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.details-panel {
  position: sticky;
  top: 0;
  display: grid;
  gap: 0.75rem;
  padding: 1.125rem 1.25rem 1.25rem;
}

.details-title {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.details-title:focus {
  outline: none;
}

@media (max-width: 1100px) {
  .account-row {
    grid-template-columns: auto minmax(0, 1fr) 0 auto;
    gap: 0.75rem 0.375rem;
  }

  .account-row > .account-text {
    margin-left: 0.375rem;
  }

  .account-trend {
    display: none;
  }
}

@media (max-width: 900px) {
  .account-columns {
    grid-template-columns: minmax(0, 1fr);
    padding: 0 1.25rem;
  }

  .account-row {
    grid-template-columns: auto minmax(0, 1fr) 3.5rem auto;
    gap: 0.75rem;
  }

  .account-row > .account-text {
    margin-left: 0;
  }

  .account-trend {
    display: block;
  }
}

@media (max-width: 640px) {
  /* Lists run the width of the page, which leaves names the room they need. */
  .account-columns {
    padding: 0;
  }

  .account-row {
    width: calc(100% + 1rem);
    margin: 0 -0.5rem;
    padding: 0.5rem;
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

  .account-balance {
    grid-column: 3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .account-row {
    transition: none;
  }
}
</style>
