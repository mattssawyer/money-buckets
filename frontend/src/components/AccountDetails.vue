<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import BalanceChart from './BalanceChart.vue'
import { getTransactions, type PlaidAccount, type PlaidTransaction } from '../api/PlaidService'
import type { BalancePoint } from '../api/InvestmentsService'
import { formatTransactionAmount, transactionLabel } from '../api/plaidLabels'
import { accountLabel } from '../accounts/useSelectedAccount'
import type { useAccountTracking } from '../accounts/useAccountTracking'
import { changeOver, formatChange, formatDay } from '../investments/history'
import { formatMoney } from '../money'
import { gray } from '../palette'

/** One account: its balance and history, its latest transactions, and what it counts toward. */
const { account, tracking, points, historyFailed } = defineProps<{
  account: PlaidAccount
  tracking: ReturnType<typeof useAccountTracking>
  /** Its balance day by day; undefined until loaded. */
  points?: BalancePoint[]
  historyFailed?: boolean
}>()
const emit = defineEmits<{ openTransactions: [] }>()

const RECENT_SHOWN = 3

const currency = computed(() => account.balances.iso_currency_code ?? 'USD')
const owed = computed(() => account.type === 'credit' || account.type === 'loan')
const shared = computed(() => tracking.isShared(account))
const failed = computed(() =>
  tracking.failedAccounts.value.some((each) => each.account_id === account.account_id),
)
const change = computed(() => (points ? changeOver(points) : null))

const recent = ref<PlaidTransaction[]>()
const recentFailed = ref(false)
let latest = 0

async function loadRecent() {
  const request = ++latest
  recentFailed.value = false
  if (!account.trackable) return
  try {
    const loaded = await getTransactions(RECENT_SHOWN, account.account_id)
    if (request === latest) recent.value = loaded
  } catch {
    if (request === latest) recentFailed.value = true
  }
}

watch(
  () => account.account_id,
  () => {
    recent.value = undefined
    void loadRecent()
  },
  { immediate: true },
)
defineExpose({ refresh: loadRecent })

const headingId = useId()
</script>

<template>
  <div class="account-details" :aria-busy="tracking.saving.value.has(account.account_id)">
    <div>
      <p class="details-balance">
        <template v-if="account.balances.current == null">No balance yet</template>
        <template v-else>
          {{ formatMoney(account.balances.current, currency) }}
          <span v-if="owed" class="details-owed">owed</span>
        </template>
      </p>
      <p v-if="shared && account.balances.current != null" class="details-note">
        Your {{ account.share_percent }}% is
        {{ formatMoney((account.balances.current * account.share_percent) / 100, currency) }}
      </p>
      <p v-if="change" class="details-note">{{ formatChange(change) }} in 3 months</p>
    </div>

    <Skeleton v-if="!points && !historyFailed" height="8rem" />
    <BalanceChart
      v-else-if="points?.length"
      :points="points"
      :label="accountLabel(account)"
      :color="gray[900]"
      height="8rem"
      :y-ticks="3"
    />
    <p v-else class="details-note">
      {{
        historyFailed
          ? 'We couldn’t load this account’s history.'
          : 'Its history starts the next time your accounts sync.'
      }}
    </p>

    <section v-if="account.trackable" :aria-labelledby="`${headingId}-recent`">
      <header class="details-heading">
        <h3 :id="`${headingId}-recent`">Recent</h3>
        <Button
          v-if="recent?.length"
          label="View all"
          severity="secondary"
          size="small"
          text
          aria-haspopup="dialog"
          :aria-label="`View all transactions from ${accountLabel(account)}`"
          @click="emit('openTransactions')"
        />
      </header>
      <div v-if="recentFailed" class="details-failed" role="status">
        <span>We couldn’t load its transactions.</span>
        <Button label="Try again" severity="secondary" size="small" text @click="loadRecent" />
      </div>
      <div
        v-else-if="!recent"
        class="recent-loading"
        role="status"
        aria-label="Loading transactions"
      >
        <Skeleton v-for="row in RECENT_SHOWN" :key="row" height="1rem" />
      </div>
      <p v-else-if="!recent.length" class="details-note">No transactions yet.</p>
      <ul v-else class="recent-list">
        <li v-for="transaction in recent" :key="transaction.transaction_id">
          <span class="recent-text">
            <span class="recent-name">{{ transactionLabel(transaction) }}</span>
            <span class="recent-date">{{ formatDay(transaction.date) }}</span>
          </span>
          <span class="recent-amount" :class="{ 'recent-in': transaction.amount < 0 }">
            {{ formatTransactionAmount(transaction) }}
          </span>
        </li>
      </ul>
    </section>

    <section :aria-labelledby="`${headingId}-counts`">
      <header class="details-heading">
        <h3 :id="`${headingId}-counts`">What it counts toward</h3>
      </header>
      <Message v-if="failed" severity="error" size="small" class="save-error">
        We couldn’t save the change to {{ accountLabel(account) }}. Try again.
      </Message>
      <div class="setting" data-label="Spending">
        <span>Spending</span>
        <input
          v-if="account.trackable"
          type="checkbox"
          role="switch"
          class="switch"
          :checked="account.tracks_spending"
          :aria-label="`Track spending from ${accountLabel(account)}`"
          @change="tracking.onSwitch(account, 'tracks_spending', $event)"
        />
        <span v-else class="setting-none">Not for this kind of account</span>
      </div>
      <div class="setting" data-label="Net worth">
        <span>Net worth</span>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          :checked="account.counts_in_net_worth"
          :aria-label="`Count ${accountLabel(account)} in net worth`"
          @change="tracking.onSwitch(account, 'counts_in_net_worth', $event)"
        />
      </div>
      <div class="setting" data-label="Shared">
        <span>Shared</span>
        <span class="shared-setting">
          <label v-if="shared" class="share-label">
            Your share
            <span class="share-field">
              <input
                type="number"
                min="1"
                max="99"
                step="1"
                inputmode="numeric"
                :value="account.share_percent"
                :aria-label="`Your share of ${accountLabel(account)}, in percent`"
                @change="tracking.onShareChange(account, $event)"
              />
              <span aria-hidden="true">%</span>
            </span>
          </label>
          <input
            type="checkbox"
            role="switch"
            class="switch"
            :checked="shared"
            :aria-label="`${accountLabel(account)} is shared`"
            @change="tracking.onSharedChange(account, $event)"
          />
        </span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.account-details {
  display: grid;
  gap: 1.25rem;
}

.account-details p {
  margin: 0;
}

.details-balance {
  font-size: var(--text-2xl);
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.details-owed {
  color: var(--app-text-secondary);
  font-size: var(--text-base);
  font-weight: 400;
}

.details-note,
.details-failed {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.details-balance + .details-note {
  margin-top: 0.25rem;
}

.details-failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 0.5rem;
}

.details-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: var(--app-control-height-sm);
}

.details-heading .p-button {
  margin-right: -0.625rem;
}

.details-heading h3 {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
}

.recent-loading {
  display: grid;
  gap: 1.25rem;
  padding: 0.75rem 0;
}

.recent-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.recent-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 2.75rem;
}

.recent-text {
  display: grid;
  min-width: 0;
}

.recent-name {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-date {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.recent-amount {
  flex: none;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.recent-in {
  color: var(--app-success);
}

.save-error {
  margin: 0.25rem 0;
}

.setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 2.5rem;
}

.setting-none {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

/* The gap clears the switch's enlarged target, so it doesn't cover the field. */
.shared-setting {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.share-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

@media (max-width: 900px), (pointer: coarse) {
  .setting {
    min-height: var(--app-touch-target);
  }
}
</style>
