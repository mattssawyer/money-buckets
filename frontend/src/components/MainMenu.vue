<script lang="ts">
import { ref } from 'vue'

// Kept between pages, so a section closed on one stays closed on the next.
const planOpen = ref(true)
const accountsOpen = ref(true)
</script>

<script setup lang="ts">
import { defineAsyncComponent, type Component } from 'vue'
import { RouterLink } from 'vue-router'
import {
  CalendarClock,
  ChevronDown,
  House,
  Landmark,
  ReceiptText,
  Settings,
  TrendingUp,
  Wallet,
} from '@lucide/vue'
import AccountTile from './AccountTile.vue'
import { BUCKET_ICONS } from './bucketIcons'
import type { TransactionType } from '../api/PlaidService'
import { refreshSidebar, useSidebar, type SidebarBucket } from '../sidebar'

/** The full sidebar on wide screens: every page, and the user's buckets and accounts. */
const { starting } = defineProps<{
  /** Shown before sign-in is ready: the pages only, without anything that has to load. */
  starting?: boolean
}>()
const emit = defineEmits<{
  /** A payee was corrected or answered from here, so the page should load its own lists again. */
  changed: []
}>()

const TransactionsDialog = defineAsyncComponent(() => import('./TransactionsDialog.vue'))
const RecurringDialog = defineAsyncComponent(() => import('./RecurringDialog.vue'))

const { buckets, accounts, toConfirm, failed } = useSidebar(!starting)
// Each dialog is loaded the first time it's opened, then kept, so it can close and hand focus back.
const transactionsVisible = ref(false)
const recurringVisible = ref(false)
/** What the transactions dialog was opened on: a bucket, an account, or neither for everything. */
const listedType = ref<TransactionType>()
const listedAccount = ref<{ id: string; label: string }>()
const transactionsOpened = ref(false)
const recurringOpened = ref(false)

const MENU_ICONS: Record<SidebarBucket, Component> = {
  FIXED_COSTS: BUCKET_ICONS.fixedCosts,
  GUILT_FREE: BUCKET_ICONS.guiltFree,
  SAVINGS: BUCKET_ICONS.savings,
  INVESTMENTS: BUCKET_ICONS.investments,
}

function openTransactions(
  on: { type?: TransactionType; account?: { id: string; label: string } } = {},
) {
  listedType.value = on.type
  listedAccount.value = on.account
  transactionsOpened.value = true
  transactionsVisible.value = true
}

function openRecurring() {
  recurringOpened.value = true
  recurringVisible.value = true
}

function onChanged() {
  void refreshSidebar()
  emit('changed')
}
</script>

<template>
  <div class="menu">
    <RouterLink to="/" class="menu-row" exact-active-class="menu-row-active">
      <House class="menu-icon" aria-hidden="true" />
      <span class="menu-name">Home</span>
    </RouterLink>
    <button
      type="button"
      class="menu-row"
      aria-haspopup="dialog"
      :disabled="starting"
      @click="openTransactions()"
    >
      <ReceiptText class="menu-icon" aria-hidden="true" />
      <span class="menu-name">Transactions</span>
    </button>
    <button
      type="button"
      class="menu-row"
      aria-haspopup="dialog"
      :disabled="starting"
      @click="openRecurring"
    >
      <CalendarClock class="menu-icon" aria-hidden="true" />
      <span class="menu-name">Recurring</span>
      <span v-if="toConfirm" class="menu-count"
        >{{ toConfirm }}<span class="menu-hidden"> to confirm</span></span
      >
    </button>
    <RouterLink to="/investments" class="menu-row" exact-active-class="menu-row-active">
      <TrendingUp class="menu-icon" aria-hidden="true" />
      <span class="menu-name">Investments</span>
    </RouterLink>

    <button
      type="button"
      class="menu-section"
      :aria-expanded="planOpen"
      aria-controls="menu-plan"
      @click="planOpen = !planOpen"
    >
      Plan <ChevronDown :size="14" aria-hidden="true" />
    </button>
    <div v-show="planOpen" id="menu-plan" class="menu-group">
      <RouterLink to="/spending-plan" class="menu-row" exact-active-class="menu-row-active">
        <Wallet class="menu-icon" aria-hidden="true" />
        <span class="menu-name">Spending Plan</span>
      </RouterLink>
      <ul v-if="buckets" class="menu-tree" aria-label="Your buckets this month">
        <li v-for="bucket in buckets" :key="bucket.id">
          <button
            type="button"
            class="menu-row"
            aria-haspopup="dialog"
            :title="`See ${bucket.name} transactions`"
            :disabled="starting"
            @click="openTransactions({ type: bucket.id })"
          >
            <span class="tile" :style="{ '--tile': bucket.color }" aria-hidden="true">
              <component :is="MENU_ICONS[bucket.id]" />
            </span>
            <span class="menu-name">{{ bucket.name }}</span>
            <span class="menu-value">{{ bucket.left }}</span>
          </button>
        </li>
      </ul>
    </div>

    <button
      type="button"
      class="menu-section"
      :aria-expanded="accountsOpen"
      aria-controls="menu-accounts"
      @click="accountsOpen = !accountsOpen"
    >
      Accounts <ChevronDown :size="14" aria-hidden="true" />
    </button>
    <div v-show="accountsOpen" id="menu-accounts" class="menu-group">
      <button
        v-for="account in accounts"
        :key="account.id"
        type="button"
        class="menu-row"
        aria-haspopup="dialog"
        :title="`See ${account.name} transactions`"
        :disabled="starting"
        @click="openTransactions({ account })"
      >
        <AccountTile :type="account.type" :subtype="account.subtype" />
        <span class="menu-name">{{ account.name }}</span>
        <span class="menu-value">{{ account.amount }}</span>
      </button>
      <RouterLink to="/accounts" class="menu-row" exact-active-class="menu-row-active">
        <Landmark class="menu-icon" aria-hidden="true" />
        <span class="menu-name">All accounts</span>
      </RouterLink>
    </div>

    <p v-if="failed" class="menu-failed" role="status">
      Some amounts couldn’t load.
      <button type="button" @click="refreshSidebar()">Try again</button>
    </p>
    <RouterLink to="/settings" class="menu-row menu-bottom" exact-active-class="menu-row-active">
      <Settings class="menu-icon" aria-hidden="true" />
      <span class="menu-name">Settings</span>
    </RouterLink>

    <TransactionsDialog
      v-if="transactionsOpened"
      v-model:visible="transactionsVisible"
      v-model:type="listedType"
      :account-id="listedAccount?.id"
      :account-label="listedAccount?.label ?? 'All tracked accounts'"
      @changed="onChanged"
    />
    <RecurringDialog
      v-if="recurringOpened"
      v-model:visible="recurringVisible"
      account-label="All tracked accounts"
      :start-on="toConfirm ? 'possible' : 'recurring'"
      @changed="onChanged"
    />
  </div>
</template>

<style scoped>
.menu,
.menu-group {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.menu {
  flex: 1;
  min-height: 0;
  /* Focus outlines need room inside the scrolling box. */
  margin: -0.25rem;
  padding: 0.25rem;
  overflow-y: auto;
  scrollbar-width: thin;
}

.menu-group {
  flex: none;
}

.menu-row {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.625rem;
  width: 100%;
  min-height: 2.25rem;
  padding: 0 0.5rem;
  color: var(--app-text);
  font: inherit;
  font-size: var(--text-base);
  font-weight: 500;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-control);
}

.menu-row:hover {
  background: rgb(11 11 11 / 4%);
}

.menu-row:active,
.menu-row-active,
.menu-row-active:hover {
  background: linear-gradient(100deg, rgb(11 11 11 / 5%), rgb(11 11 11 / 9%));
}

.menu-icon {
  width: 1.125rem;
  height: 1.125rem;
  margin: 0 0.1875rem;
  color: var(--app-text-secondary);
  stroke-width: 1.75;
}

.menu-row-active .menu-icon {
  color: var(--app-text);
}

.menu-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.menu-value {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.menu-count {
  min-width: 1.25rem;
  padding: 0 0.3125rem;
  color: var(--app-text-inverse);
  font-size: var(--text-2xs);
  font-weight: 600;
  line-height: 1.25rem;
  text-align: center;
  background: var(--app-text);
  border-radius: 1rem;
}

.menu-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.menu-section {
  display: flex;
  flex: none;
  align-items: center;
  align-self: flex-start;
  gap: 0.25rem;
  margin-top: 0.875rem;
  padding: 0.25rem 0.6875rem;
  color: var(--app-text-secondary);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-chip);
}

.menu-section:hover {
  color: var(--app-text);
}

.menu-section svg {
  transition: transform 120ms ease;
}

.menu-section[aria-expanded='false'] svg {
  transform: rotate(-90deg);
}

.menu-tree {
  margin: 0 0 0 1.1875rem;
  padding: 0;
  list-style: none;
}

.menu-tree li {
  position: relative;
  padding-left: 0.875rem;
}

/* A line runs down past every row but the last, and curves into each. */
.menu-tree li::before {
  position: absolute;
  top: 0;
  left: 0;
  width: 0.75rem;
  height: 50%;
  content: '';
  border: solid var(--app-tree);
  border-width: 0 0 1px 1px;
  border-radius: 0 0 0 0.5rem;
}

.menu-tree li:not(:last-child)::after {
  position: absolute;
  inset: 0 auto 0 0;
  content: '';
  border-left: 1px solid var(--app-tree);
}

.menu-failed {
  margin: 0.75rem 0.6875rem;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.menu-failed button {
  padding: 0;
  color: var(--app-text);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  background: none;
  border: 0;
}

.menu-bottom {
  margin-top: auto;
}

@media (pointer: coarse) {
  .menu-row,
  .menu-section {
    min-height: var(--app-touch-target);
  }
}

@media (prefers-reduced-motion: reduce) {
  .menu-section svg {
    transition: none;
  }
}
</style>
