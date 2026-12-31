<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import RecurringList from '../components/RecurringList.vue'
import TransactionsList from '../components/TransactionsList.vue'
import type { TransactionType } from '../api/PlaidService'
import { accountLabel, useSelectedAccount } from '../accounts/useSelectedAccount'
import { refreshSidebar } from '../sidebar'

type List = 'transactions' | 'recurring'

const route = useRoute()
const list = ref<List>('transactions')
/** The one type of transaction listed, or all of them. */
const transactionType = ref<TransactionType>()
const recurringStart = ref<'recurring' | 'possible'>('recurring')
// Both lists keep their place once opened, like the pages themselves.
const opened = ref(new Set<List>())
const transactions = useTemplateRef('transactions')
const recurring = useTemplateRef('recurring')
const { accounts, selectedAccountId, load, follow, select } = useSelectedAccount()
void load()

const offersAccountChoice = computed(() => accounts.value.length > 1)

function show(next: List) {
  list.value = next
  opened.value.add(next)
}
show('transactions')

// Home links to one list or the other; opening the page from its tab keeps the last one.
watch(
  () => (route.name === 'activity' ? route.fullPath : undefined),
  () => {
    const asked = route.query.show
    if (route.name !== 'activity' || typeof asked !== 'string') return
    if (asked === 'recurring' || asked === 'possible') recurringStart.value = asked
    // Home's View all means every transaction, whatever was picked here last.
    if (asked === 'transactions') transactionType.value = undefined
    show(asked === 'transactions' ? 'transactions' : 'recurring')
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
function onChanged(from: List) {
  void refreshSidebar()
  void (from === 'transactions' ? recurring.value : transactions.value)?.refresh()
}
</script>

<template>
  <main class="activity-page page-scroller" aria-labelledby="activity-heading">
    <PageHeader title="Activity" heading-id="activity-heading" />

    <div class="controls">
      <div class="lists" role="group" aria-label="What to list">
        <button
          type="button"
          class="list-option"
          :aria-pressed="list === 'transactions'"
          @click="show('transactions')"
        >
          Transactions
        </button>
        <button
          type="button"
          class="list-option"
          :aria-pressed="list === 'recurring'"
          @click="show('recurring')"
        >
          Recurring
        </button>
      </div>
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
  min-height: var(--app-touch-target);
  padding: 0;
  color: var(--app-text-secondary);
  font: inherit;
  font-size: var(--text-base);
  font-weight: 500;
  cursor: pointer;
  background: none;
  border: 0;
}

.list-option[aria-pressed='true'] {
  color: var(--app-text);
}

.list-option[aria-pressed='true']::after {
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
