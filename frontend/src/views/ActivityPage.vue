<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import RecurringList from '../components/RecurringList.vue'
import TransactionsList from '../components/TransactionsList.vue'
import { isTransactionType, type TransactionType } from '../api/PlaidService'
import { accountLabel, useSelectedAccount } from '../accounts/useSelectedAccount'
import { lastActivityList, type ActivityList } from '../activityList'
import { refreshSidebar } from '../sidebar'
import { NARROW_QUERY, useMediaQuery } from '../useMediaQuery'

const route = useRoute()
const list = ref<ActivityList>('transactions')
/** The one type of transaction listed, or all of them. */
const transactionType = ref<TransactionType>()
/**
 * What a link narrowed the transactions to: one account or, when empty, every one. It holds only
 * for that visit, so it doesn't change the account the other pages show.
 */
const linkedAccountId = ref<string>()
// Both lists keep their place once opened, like the pages themselves.
const opened = ref(new Set<ActivityList>())
const transactions = useTemplateRef('transactions')
const recurring = useTemplateRef('recurring')
const page = useTemplateRef('page')
const { accounts, selectedAccountId, load, follow, select } = useSelectedAccount()
void load()
const shownAccountId = computed(() =>
  linkedAccountId.value === undefined || list.value === 'recurring'
    ? selectedAccountId.value
    : linkedAccountId.value || undefined,
)
/** The transactions keep their account while the other list shows. */
const transactionsAccountId = computed(() =>
  linkedAccountId.value === undefined
    ? selectedAccountId.value
    : linkedAccountId.value || undefined,
)

/** The full sidebar has both lists; without it they're tabs on a page called Activity. */
const tabbed = useMediaQuery(NARROW_QUERY)
const title = computed(() => {
  if (tabbed.value) return 'Activity'
  return list.value === 'transactions' ? 'Transactions' : 'Recurring'
})
const offersAccountChoice = computed(() => accounts.value.length > 1)

// Which list shows is in the address. A link can also ask for every transaction, one bucket's or one
// account's, or for the top of the recurring list; otherwise each is as it was left.
watch(
  () => (route.name === 'transactions' || route.name === 'recurring' ? route.fullPath : ''),
  async (path) => {
    if (!path) return
    const name = route.name as ActivityList
    const { type, account, show } = route.query
    const asksFor = name === 'transactions' && (type || account || show)
    list.value = name
    lastActivityList.value = name
    opened.value.add(name)
    if (asksFor) {
      transactionType.value = isTransactionType(type) ? type : undefined
      if (typeof account === 'string') linkedAccountId.value = account
      else linkedAccountId.value = type ? '' : undefined
    } else if (name === 'transactions' && linkedAccountId.value !== undefined) {
      // Back to the page itself, without what the last link narrowed it to.
      transactionType.value = undefined
      linkedAccountId.value = undefined
    }
    if (!asksFor && !show) return
    // After the frame has put the page back to where it was scrolled.
    await nextTick()
    if (page.value) page.value.scrollTop = 0
  },
  { immediate: true, flush: 'post' },
)

function onAccountChange(event: Event) {
  if (!(event.target instanceof HTMLSelectElement)) return
  if (list.value === 'transactions') linkedAccountId.value = undefined
  select(event.target.value || undefined)
}

/** Loads the lists again behind what's on screen. */
async function refresh() {
  // A different account loads the lists by itself, unless a link chose the transactions' account.
  const moved = follow()
  const lists = [
    moved && linkedAccountId.value === undefined ? undefined : transactions.value?.refresh(),
    moved ? undefined : recurring.value?.refresh(),
  ]
  await Promise.all([load({ quiet: true }), ...lists])
}
defineExpose({ refresh })

/** An answer in one list shows in the other, and in the sidebar's amounts. */
function onChanged(from: ActivityList) {
  void refreshSidebar()
  void (from === 'transactions' ? recurring.value : transactions.value)?.refresh()
}
</script>

<template>
  <main ref="page" class="activity-page page-scroller" aria-labelledby="activity-heading">
    <PageHeader :title="title" heading-id="activity-heading">
      <select
        v-if="!tabbed && offersAccountChoice"
        class="quiet-select"
        aria-label="Account"
        :value="shownAccountId ?? ''"
        @change="onAccountChange"
      >
        <option value="">All tracked accounts</option>
        <option v-for="account in accounts" :key="account.account_id" :value="account.account_id">
          {{ accountLabel(account) }}
        </option>
      </select>
    </PageHeader>

    <div v-if="tabbed" class="controls">
      <nav class="lists" aria-label="What to list">
        <RouterLink to="/transactions" replace class="list-option" exact-active-class="list-shown">
          Transactions
        </RouterLink>
        <RouterLink to="/recurring" replace class="list-option" exact-active-class="list-shown">
          Recurring
        </RouterLink>
      </nav>
      <select
        v-if="offersAccountChoice"
        class="quiet-select"
        aria-label="Account"
        :value="shownAccountId ?? ''"
        @change="onAccountChange"
      >
        <option value="">All tracked accounts</option>
        <option v-for="account in accounts" :key="account.account_id" :value="account.account_id">
          {{ accountLabel(account) }}
        </option>
      </select>
    </div>

    <TransactionsList
      v-if="opened.has('transactions')"
      v-show="list === 'transactions'"
      ref="transactions"
      v-model:type="transactionType"
      :account-id="transactionsAccountId"
      :accounts="accounts"
      @changed="onChanged('transactions')"
    />
    <RecurringList
      v-if="opened.has('recurring')"
      v-show="list === 'recurring'"
      ref="recurring"
      :account-id="selectedAccountId"
      :accounts="accounts"
      @changed="onChanged('recurring')"
    />
  </main>
</template>

<style scoped>
.activity-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
  min-height: 0;
  padding: var(--app-page-padding);
  overflow: auto;
}

.activity-page > :not(.page-header) {
  flex: none;
}

.controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

/* What each of the two lists holds changes the whole page, so this is underlined tabs. */
.lists {
  display: flex;
  flex: none;
  gap: 1rem;
}

.list-option {
  position: relative;
  display: flex;
  align-items: center;
  min-height: var(--app-touch-target);
  color: var(--app-text-secondary);
  font-size: var(--text-base);
  font-weight: 500;
  text-decoration: none;
}

.list-shown {
  color: var(--app-text);
}

.list-shown::after {
  position: absolute;
  right: 0;
  bottom: 0.375rem;
  left: 0;
  height: 2px;
  content: '';
  background: var(--app-text);
  border-radius: 1px;
}

@media (max-width: 900px) {
  .activity-page {
    gap: 0.5rem;
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }
}
</style>
