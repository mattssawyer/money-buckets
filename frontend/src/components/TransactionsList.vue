<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable, { type DataTablePageEvent } from 'primevue/datatable'
import Message from 'primevue/message'
import PayeeIcon from './PayeeIcon.vue'
import SkeletonRows from './SkeletonRows.vue'
import TransactionPanel from './TransactionPanel.vue'
import {
  getTransactionPage,
  type PlaidAccount,
  type PlaidTransaction,
  type TransactionType,
} from '../api/PlaidService'
import {
  BUCKET_STYLES,
  bucketStyle,
  categoryLabel,
  formatTransactionAmount,
  transactionLabel,
} from '../api/plaidLabels'
import { NARROW_QUERY, PHONE_QUERY, useMediaQuery } from '../useMediaQuery'

const PAGE_SIZE = 50

/** What the list can be narrowed to, buckets in the sidebar's order. */
const TYPES: { id?: TransactionType; label: string; color?: string; empty: string }[] = [
  { label: 'All', empty: 'No transactions yet. They’ll appear here once your bank sends them.' },
  {
    id: 'FIXED_COSTS',
    label: 'Fixed costs',
    color: BUCKET_STYLES.FIXED_COSTS.color,
    empty: 'No fixed costs yet.',
  },
  {
    id: 'GUILT_FREE',
    label: 'Guilt-free',
    color: BUCKET_STYLES.GUILT_FREE.color,
    empty: 'No guilt-free spending yet.',
  },
  {
    id: 'SAVINGS',
    label: 'Savings',
    color: BUCKET_STYLES.SAVINGS.color,
    empty: 'Nothing put into savings yet.',
  },
  {
    id: 'INVESTMENTS',
    label: 'Investments',
    color: BUCKET_STYLES.INVESTMENTS.color,
    empty: 'Nothing invested yet.',
  },
  { id: 'MONEY_IN', label: 'Money in', empty: 'No money in yet.' },
]

/**
 * Every transaction: a table a page at a time, or on phones one list that keeps going. Picking one
 * shows it beside the list, or over it on narrower screens.
 */
const { accountId } = defineProps<{
  accountId?: string
  accounts?: readonly PlaidAccount[]
}>()
const emit = defineEmits<{
  /** A payee was corrected or answered, so other views of it should load again. */
  changed: []
}>()
const total = ref(0)
/** The one type of transaction listed, or all of them. */
const type = defineModel<TransactionType>('type')

const transactions = ref<PlaidTransaction[]>([])
const first = ref(0)
/** The page last asked for, which is the one to ask for again if it fails. */
const asked = ref(0)
const loading = ref(false)
const loadingMore = ref(false)
const moreFailed = ref(false)
const error = ref('')
const picked = ref<PlaidTransaction>()
const panelVisible = ref(false)
const overlaid = useMediaQuery(NARROW_QUERY)
const compact = useMediaQuery(PHONE_QUERY)
const end = useTemplateRef<HTMLElement>('end')

const shown = computed(() => TYPES.find((option) => option.id === type.value) ?? TYPES[0]!)
const listLabel = computed(() =>
  type.value ? `Transactions: ${shown.value.label}` : 'All transactions',
)

function chooseType(event: MouseEvent, next?: TransactionType) {
  type.value = next
  // On a phone the types run past the edge, so one that's half out of sight comes into view.
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }
}

function pick(transaction: PlaidTransaction) {
  picked.value = transaction
  panelVisible.value = true
}

/** Whether a row is the one beside the list. */
function isPicked(transaction: PlaidTransaction) {
  return (
    !overlaid.value &&
    panelVisible.value &&
    transaction.transaction_id === picked.value?.transaction_id
  )
}

function onPanelChanged() {
  void refresh()
  emit('changed')
}

// Only the newest request may fill the list, in case pages or accounts change mid-flight.
let latestRequest = 0

watch(
  [() => accountId, compact],
  () => {
    transactions.value = []
    void loadPage(0)
  },
  { immediate: true },
)
// The last list stays up, dimmed, until the next one is here, so the page doesn't jump.
watch(type, () => loadPage(0))

async function loadPage(page: number) {
  const request = ++latestRequest
  asked.value = page
  loading.value = true
  loadingMore.value = false
  moreFailed.value = false
  error.value = ''
  try {
    const result = await getTransactionPage(page, PAGE_SIZE, accountId, type.value)
    if (request !== latestRequest) return
    transactions.value = result.transactions
    total.value = result.total
    first.value = page * PAGE_SIZE
  } catch {
    if (request === latestRequest) error.value = 'We couldn’t load your transactions.'
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

/** Adds the next page to the phone list. */
async function loadMore() {
  if (loading.value || loadingMore.value || transactions.value.length >= total.value) return
  const request = ++latestRequest
  loadingMore.value = true
  moreFailed.value = false
  try {
    const page = Math.floor(transactions.value.length / PAGE_SIZE)
    const result = await getTransactionPage(page, PAGE_SIZE, accountId, type.value)
    if (request !== latestRequest) return
    // A transaction that arrived since moves the rest along, so some may come twice.
    const shown = new Set(transactions.value.map((transaction) => transaction.transaction_id))
    const added = result.transactions.filter(({ transaction_id: id }) => !shown.has(id))
    transactions.value = [...transactions.value, ...added]
    // An empty page is the end of the list, whatever the count said.
    total.value = result.transactions.length ? result.total : transactions.value.length
  } catch {
    if (request === latestRequest) moreFailed.value = true
  } finally {
    if (request === latestRequest) {
      loadingMore.value = false
      // Watching afresh reports the end again if it's still on screen.
      await nextTick()
      watchEnd()
    }
  }
}

/** Loads what's shown again in place. If that fails, the list stays as it was. */
async function refresh() {
  if (error.value || !transactions.value.length) return loadPage(0)
  // Mid-switch, what's on screen belongs to the last type, so there's nothing to keep.
  if (loading.value) return loadPage(asked.value)
  const start = first.value / PAGE_SIZE
  const pages = compact.value ? Math.ceil(transactions.value.length / PAGE_SIZE) : 1
  const request = ++latestRequest
  loadingMore.value = false
  try {
    const results = await Promise.all(
      Array.from({ length: pages }, (_, page) =>
        getTransactionPage(start + page, PAGE_SIZE, accountId, type.value),
      ),
    )
    if (request !== latestRequest) return
    const byId = new Map(
      results.flatMap((result) => result.transactions.map((row) => [row.transaction_id, row])),
    )
    // The last page can empty when its transactions move to another bucket.
    if (!byId.size && start) return loadPage(0)
    transactions.value = [...byId.values()]
    total.value = results[results.length - 1]!.total
  } catch {
    // What's on screen is still the last answer.
  } finally {
    if (request === latestRequest) loading.value = false
  }
}
defineExpose({ refresh })

let endObserver: IntersectionObserver | undefined
function watchEnd() {
  endObserver?.disconnect()
  if (!end.value || moreFailed.value || typeof IntersectionObserver === 'undefined') return
  endObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore()
    },
    { rootMargin: '600px 0px' },
  )
  endObserver.observe(end.value)
}
watch(end, watchEnd)
onBeforeUnmount(() => {
  latestRequest++
  endObserver?.disconnect()
})

function onPage(event: DataTablePageEvent) {
  void loadPage(event.page)
}

// Plaid dates are calendar days, so parse them locally instead of as UTC instants.
function formatDate(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${date}T00:00:00`))
}

/** The day under an amount in the phone list, with the year only when it isn't this year. */
function formatDay(date: string) {
  const day = new Date(`${date}T00:00:00`)
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  }).format(day)
}

/** The bucket and category in one line, said once when they're the same word, as for income. */
function compactMeta(transaction: PlaidTransaction) {
  const category = categoryLabel(transaction.category ?? 'UNCATEGORIZED')
  if (type.value) return category
  const bucket = bucketStyle(transaction).label
  return bucket === category ? bucket : `${bucket} · ${category}`
}
</script>

<template>
  <div :class="{ 'beside-panel': !overlaid && panelVisible }">
    <div class="transactions">
      <div class="types" role="group" aria-label="Type of transaction">
        <button
          v-for="option in TYPES"
          :key="option.label"
          type="button"
          class="type"
          :aria-pressed="type === option.id"
          @click="chooseType($event, option.id)"
        >
          <span
            v-if="option.color"
            class="swatch"
            :style="{ backgroundColor: option.color }"
            aria-hidden="true"
          />
          {{ option.label }}
        </button>
      </div>

      <div v-if="error" class="dialog-notice">
        <Message severity="error">{{ error }}</Message>
        <Button label="Try again" severity="secondary" @click="loadPage(asked)" />
      </div>

      <template v-else-if="compact">
        <div v-if="loading && !transactions.length" role="status" aria-label="Loading transactions">
          <SkeletonRows :rows="10" />
        </div>
        <p v-else-if="!transactions.length" class="table-empty">{{ shown.empty }}</p>
        <ul
          v-else
          class="compact-list"
          :class="{ 'compact-list-changing': loading }"
          :aria-label="listLabel"
          :aria-busy="loading"
        >
          <li v-for="transaction in transactions" :key="transaction.transaction_id">
            <button
              type="button"
              class="compact-row"
              aria-haspopup="dialog"
              @click="pick(transaction)"
            >
              <PayeeIcon
                :logo-url="transaction.logo_url"
                :category="transaction.category"
                :category-detailed="transaction.category_detailed"
              />
              <span class="compact-details">
                <span class="compact-name">
                  <span class="name">{{ transactionLabel(transaction) }}</span>
                  <span v-if="transaction.pending" class="pending">Pending</span>
                </span>
                <span class="compact-meta">
                  <span
                    v-if="!type"
                    class="swatch"
                    :style="{ backgroundColor: bucketStyle(transaction).color }"
                    aria-hidden="true"
                  />
                  <span class="compact-meta-text">
                    {{ compactMeta(transaction) }}
                  </span>
                </span>
              </span>
              <span class="compact-figures">
                <span class="amount" :class="{ 'amount-inflow': transaction.amount < 0 }">
                  {{ formatTransactionAmount(transaction) }}
                </span>
                <span class="compact-date">{{ formatDay(transaction.date) }}</span>
              </span>
            </button>
          </li>
        </ul>
        <!-- More load as the end of the list comes near. -->
        <div v-if="!loading && transactions.length < total" ref="end" class="list-end">
          <Button
            v-if="moreFailed"
            label="Couldn’t load more. Try again"
            severity="secondary"
            @click="loadMore"
          />
          <div v-else role="status" aria-label="Loading more transactions">
            <SkeletonRows :rows="2" />
          </div>
        </div>
      </template>

      <DataTable
        v-else
        :value="transactions"
        data-key="transaction_id"
        lazy
        paginator
        :rows="PAGE_SIZE"
        :first="first"
        :total-records="total"
        :loading="loading"
        :row-class="(row: PlaidTransaction) => ({ 'row-picked': isPicked(row) })"
        class="transactions-table"
        :always-show-paginator="total > PAGE_SIZE"
        :aria-label="listLabel"
        @page="onPage"
        @row-click="pick($event.data)"
      >
        <template #empty>
          <p class="table-empty">{{ loading ? '' : shown.empty }}</p>
        </template>

        <Column header="Date" class="date-column">
          <template #body="{ data }: { data: PlaidTransaction }">
            {{ formatDate(data.date) }}
          </template>
        </Column>

        <Column header="Description">
          <template #body="{ data }: { data: PlaidTransaction }">
            <span class="description">
              <PayeeIcon
                class="logo"
                :logo-url="data.logo_url"
                :category="data.category"
                :category-detailed="data.category_detailed"
              />
              <button
                type="button"
                class="name name-button"
                :aria-haspopup="overlaid ? 'dialog' : undefined"
                :aria-pressed="overlaid ? undefined : isPicked(data)"
                @click.stop="pick(data)"
              >
                {{ transactionLabel(data) }}
              </button>
              <span v-if="data.pending" class="pending">Pending</span>
            </span>
          </template>
        </Column>

        <Column header="Category" class="category-column">
          <template #body="{ data }: { data: PlaidTransaction }">
            <span class="secondary">{{ categoryLabel(data.category ?? 'UNCATEGORIZED') }}</span>
          </template>
        </Column>

        <!-- One type's list would say the same thing on every row. -->
        <Column v-if="!type" header="Bucket">
          <template #body="{ data }: { data: PlaidTransaction }">
            <span class="bucket">
              <span
                class="swatch"
                :style="{ backgroundColor: bucketStyle(data).color }"
                aria-hidden="true"
              />
              {{ bucketStyle(data).label }}
            </span>
          </template>
        </Column>

        <Column header="Amount" class="amount-column">
          <template #body="{ data }: { data: PlaidTransaction }">
            <span class="amount" :class="{ 'amount-inflow': data.amount < 0 }">
              {{ formatTransactionAmount(data) }}
            </span>
          </template>
        </Column>
      </DataTable>
    </div>
    <TransactionPanel
      v-model:visible="panelVisible"
      :transaction="picked"
      :accounts="accounts"
      :docked="!overlaid"
      @changed="onPanelChanged"
    />
  </div>
</template>

<style scoped>
.transactions {
  display: flex;
  flex-direction: column;
  min-width: 0;
  container-type: inline-size;
}

/* The page around these is padded, so on phones they scroll out to its edges. */
.types {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin-bottom: 0.75rem;
}

.type {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.5rem;
  min-height: 2rem;
  padding: 0.25rem 0.75rem;
  color: var(--app-text-secondary);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: var(--app-radius-chip);
}

.type:hover {
  color: var(--app-text);
}

.type[aria-pressed='true'] {
  color: var(--app-text);
  background: var(--app-inset);
}

.compact-list-changing {
  opacity: 0.5;
}

@media (max-width: 900px) {
  .types {
    flex-wrap: nowrap;
    margin-bottom: 0.25rem;
    margin-inline: -1.25rem;
    padding-inline: 1.25rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  /* Slimmer than a finger needs, so each one's target reaches above and below it. */
  .type {
    position: relative;
    min-height: 2.25rem;
    margin-block: 0.25rem;
  }

  .type::after {
    position: absolute;
    inset: -0.25rem 0;
    content: '';
  }
}

.list-end {
  padding: 0.75rem 0;
}

.dialog-notice {
  display: grid;
  justify-items: start;
  gap: 0.75rem;
}

.transactions-table {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.transactions-table :deep(th) {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
}

.transactions-table :deep(td) {
  font-size: var(--text-base);
}

/* The whole row opens the transaction; its name is the button for it. */
.transactions-table :deep(tbody tr:not(.p-datatable-empty-message)) {
  cursor: pointer;
}

.transactions-table :deep(tbody tr:not(.p-datatable-empty-message):hover) {
  background: var(--app-inset);
}

.transactions-table :deep(tbody tr.row-picked) {
  background: var(--app-inset-hover);
}

/* With a transaction open beside it, the table drops what the panel says. */
@container (max-width: 42rem) {
  .transactions-table :deep(.category-column) {
    display: none;
  }
}

/* The table's text starts and ends with the page's. */
.transactions-table :deep(:is(th, td):first-child) {
  padding-left: 0;
}

.transactions-table :deep(:is(th, td):last-child) {
  padding-right: 0;
}

/* The table ends the page, so nothing below needs separating. */
.transactions-table :deep(.p-datatable-paginator-bottom) {
  border-bottom: 0;
}

.transactions-table :deep(.date-column) {
  white-space: nowrap;
}

.transactions-table :deep(.amount-column) {
  text-align: right;
}

.transactions-table :deep(th.amount-column .p-datatable-column-header-content) {
  justify-content: flex-end;
}

.description {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  min-width: 0;
}

.logo {
  width: 1.75rem;
  height: 1.75rem;
}

.name {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The name opens the transaction. */
.name-button {
  min-width: 0;
  padding: 0;
  color: inherit;
  font: inherit;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
}

.name-button:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.name-button:focus-visible {
  outline: 2px solid var(--app-text);
  outline-offset: 2px;
  border-radius: var(--app-radius-chip);
}

.pending {
  flex: none;
  padding: 0.125rem 0.375rem;
  color: var(--app-text-secondary);
  font-size: var(--text-2xs);
  font-weight: 500;
  background: var(--app-inset);
  border-radius: calc(var(--app-radius-chip) / 2);
}

.secondary {
  color: var(--app-text-secondary);
}

.bucket {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  white-space: nowrap;
}

.swatch {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}

.amount {
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.amount-inflow {
  color: var(--app-success);
}

/* The phone list: each transaction one tappable row, with its day under the amount. */
.compact-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.compact-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 3.5rem;
  padding: 0.625rem 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
}

/* A tap shows where it landed, as on Home's lists. */
.compact-row:active {
  background: var(--app-inset);
  border-radius: var(--app-radius-chip);
  box-shadow: 0 0 0 0.375rem var(--app-inset);
}

.compact-row:focus-visible {
  outline-offset: -2px;
  border-radius: var(--app-radius-chip);
}

.compact-details {
  display: grid;
  flex: 1;
  gap: 0.125rem;
  min-width: 0;
}

.compact-figures {
  display: grid;
  flex: none;
  gap: 0.125rem;
  text-align: right;
}

.compact-date {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.compact-name {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
}

.compact-meta {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}

.compact-meta-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table-empty {
  margin: 0;
  padding: 1rem 0;
  color: var(--app-text-secondary);
}
</style>
