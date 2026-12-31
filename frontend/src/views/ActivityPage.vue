<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import RecurringList from '../components/RecurringList.vue'
import TransactionsList from '../components/TransactionsList.vue'
import type { TransactionType } from '../api/PlaidService'
import { accountLabel, useSelectedAccount } from '../accounts/useSelectedAccount'
import { lastActivityList, type ActivityList } from '../activityList'
import { refreshSidebar } from '../sidebar'
import { NARROW_QUERY, useMediaQuery } from '../useMediaQuery'

const route = useRoute()
const list = ref<ActivityList>('transactions')
/** The one type of transaction listed, or all of them. */
const transactionType = ref<TransactionType>()
const recurringStart = ref<'recurring' | 'possible'>('recurring')
// Both lists keep their place once opened, like the pages themselves.
const opened = ref(new Set<ActivityList>())
const transactions = useTemplateRef('transactions')
const recurring = useTemplateRef('recurring')
const { accounts, selectedAccountId, load, follow, select } = useSelectedAccount()
void load()

/** The full sidebar has both lists; without it they're tabs on a page called Activity. */
const tabbed = useMediaQuery(NARROW_QUERY)
const title = computed(() => {
  if (tabbed.value) return 'Activity'
  return list.value === 'transactions' ? 'Transactions' : 'Recurring'
})
const offersAccountChoice = computed(() => accounts.value.length > 1)

// Which list shows is in the address. A link can also ask for every transaction, or for one of the
// recurring lists; otherwise each is as it was left.
watch(
  () => [route.name, route.query.show] as const,
  ([name, asked]) => {
    if (name !== 'transactions' && name !== 'recurring') return
    list.value = name
    lastActivityList.value = name
    opened.value.add(name)
    if (name === 'transactions' && asked === 'all') transactionType.value = undefined
    if (name === 'recurring' && (asked === 'recurring' || asked === 'possible')) {
      recurringStart.value = asked
      recurring.value?.show(asked)
    }
  },
  { immediate: true },
)

function onAccountChange(event: Event) {
  if (event.target instanceof HTMLSelectElement) select(event.target.value || undefined)
}

/** Loads the lists again behind what's on screen. */
async function refresh() {
  // A different account loads the lists by itself.
  const lists = follow() ? [] : [transactions.value?.refresh(), recurring.value?.refresh()]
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
  <main class="activity-page page-scroller" aria-labelledby="activity-heading">
    <PageHeader :title="title" heading-id="activity-heading">
      <select
        v-if="!tabbed && offersAccountChoice"
        class="quiet-select"
        aria-label="Account"
        :value="selectedAccountId ?? ''"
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
        :value="selectedAccountId ?? ''"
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
      inline
      :account-id="selectedAccountId"
      @changed="onChanged('transactions')"
    />
    <RecurringList
      v-if="opened.has('recurring')"
      v-show="list === 'recurring'"
      ref="recurring"
      class="recurring-list"
      inline
      :account-id="selectedAccountId"
      :start-on="recurringStart"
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

/* A name and an amount are easier to match up when they aren't a whole screen apart. */
.recurring-list {
  width: 100%;
  max-width: 52rem;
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
