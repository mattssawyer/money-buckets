<script setup lang="ts">
import { ChevronRight, Search } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import Skeleton from 'primevue/skeleton'
import InfoTip from './InfoTip.vue'
import { getSpendingHistory } from '../api/SpendingPlanService'
import { formatPlanAmount } from '../spendingPlan/money'
import {
  HISTORY_MONTHS,
  currentMonth,
  labelHistory,
  searchHistory,
  type CategoryGroup,
  type CategoryHistory,
  type HistoryMonths,
  type SpendingHistory,
} from '../spendingPlan/spendingHistory'

const period = ref<HistoryMonths>(3)
const loading = ref(true)
const loadError = ref(false)
const history = ref<SpendingHistory | null>(null)
const query = ref('')
const openCategories = ref(new Set<string>())
let latestLoad = 0

const groups = computed(() => searchHistory(history.value?.groups ?? [], query.value))
const searching = computed(() => query.value.trim() !== '')

/**
 * A bucket's plan lines, then its spending on no line by category. The second part is only
 * headed where there are lines above it; guilt-free spending has none.
 */
function parts(group: CategoryGroup) {
  const lines = group.categories.filter((category) => category.onLine)
  const others = group.categories.filter((category) => !category.onLine)
  return [
    { heading: null, categories: lines },
    { heading: lines.length ? 'On no line' : null, categories: others },
  ].filter((part) => part.categories.length > 0)
}

onMounted(load)

/** Spending from every tracked account, as the plan draws on all of them. */
async function load() {
  // Changing the period again before an answer arrives starts a newer load; only the newest
  // one's answer is shown, whichever order they come back in.
  const request = ++latestLoad
  loading.value = true
  loadError.value = false
  try {
    const spending = await getSpendingHistory(currentMonth(), period.value)
    if (request !== latestLoad) return
    history.value = labelHistory(spending)
  } catch {
    if (request !== latestLoad) return
    history.value = null
    loadError.value = true
  } finally {
    if (request === latestLoad) loading.value = false
  }
}

function onPeriodChange(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  period.value = Number(target.value) as HistoryMonths
  void load()
}

function onQueryInput(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  query.value = target.value
}

function toggleOpen(category: CategoryHistory) {
  if (!openCategories.value.delete(category.key)) openCategories.value.add(category.key)
}

/** A search shows the payees it found without having to open each category. */
function isOpen(category: CategoryHistory) {
  return searching.value || openCategories.value.has(category.key)
}

function amount(value: number) {
  return formatPlanAmount(Math.round(value))
}
</script>

<template>
  <aside class="spending-explorer" aria-labelledby="spending-explorer-heading">
    <header class="explorer-header">
      <div class="explorer-title">
        <div class="explorer-heading">
          <h2 id="spending-explorer-heading">Your spending</h2>
          <InfoTip
            label="About your spending"
            text="What you spend in a month on average, by the plan line each payee belongs on, to help you choose each amount."
          />
        </div>
        <select
          class="period-select"
          aria-label="How far back"
          :value="period"
          @change="onPeriodChange"
        >
          <option v-for="months in HISTORY_MONTHS" :key="months" :value="months">
            Last {{ months }} months
          </option>
        </select>
      </div>
    </header>

    <div v-if="loading" class="explorer-loading" aria-label="Loading your spending">
      <Skeleton height="5.5rem" />
      <Skeleton v-for="index in 6" :key="index" height="1.5rem" />
    </div>

    <div v-else-if="loadError" class="explorer-empty" role="alert">
      <p>We couldn’t load your spending.</p>
      <button type="button" class="text-action hit-area" @click="load">Try again</button>
    </div>

    <p v-else-if="!history || history.groups.length === 0" class="explorer-empty">
      No spending in your tracked accounts over these months yet.
    </p>

    <template v-else>
      <label class="search">
        <Search :size="14" :stroke-width="1.75" aria-hidden="true" />
        <input
          type="search"
          :value="query"
          placeholder="Search lines or payees"
          aria-label="Search lines or payees"
          autocomplete="off"
          @input="onQueryInput"
        />
      </label>

      <p v-if="groups.length === 0" class="explorer-empty">Nothing matches “{{ query.trim() }}”.</p>

      <section v-for="group in groups" :key="group.key" class="group" :aria-label="group.label">
        <h3 class="group-heading">
          <span>{{ group.label }}</span>
          <span v-if="!searching" class="group-amount">{{ amount(group.average) }}</span>
        </h3>
        <template v-for="part in parts(group)" :key="part.heading ?? 'lines'">
          <p v-if="part.heading" class="part-heading">{{ part.heading }}</p>
          <ul class="categories">
            <li v-for="category in part.categories" :key="category.key">
              <div class="pick-row">
                <button
                  type="button"
                  class="row-toggle hit-area"
                  :class="{ 'row-toggle-open': isOpen(category) }"
                  :aria-expanded="isOpen(category)"
                  :aria-label="`Show ${category.label} payees`"
                  @click="toggleOpen(category)"
                >
                  <ChevronRight :size="14" :stroke-width="1.75" aria-hidden="true" />
                </button>
                <span class="pick-name">{{ category.label }}</span>
                <span class="pick-amount">{{ amount(category.average) }}</span>
              </div>
              <ul v-if="isOpen(category)" class="payees" :aria-label="`${category.label} payees`">
                <li v-for="payee in category.payees" :key="payee.key" class="pick-row payee-row">
                  <span class="pick-name">{{ payee.name }}</span>
                  <span class="pick-amount">{{ amount(payee.average) }}</span>
                </li>
              </ul>
            </li>
          </ul>
        </template>
      </section>
    </template>
  </aside>
</template>

<style scoped>
.spending-explorer {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
  min-height: 0;
  padding: 1.5rem 1.25rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--app-sidebar);
  font-size: var(--text-base);
}

.explorer-header {
  display: grid;
  gap: 0.5rem;
}

.explorer-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

h2 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
}

.explorer-heading {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.explorer-empty {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  line-height: 1.5;
}

.explorer-loading {
  display: grid;
  gap: 0.5rem;
}

.period-select {
  flex: none;
  appearance: none;
  padding: 0.375rem 1.75rem 0.375rem 0.625rem;
  color: var(--app-text);
  background-color: var(--app-surface);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23666666' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.75' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-position: right 0.5rem center;
  background-repeat: no-repeat;
  border: 1px solid var(--app-control-border);
  border-radius: var(--app-radius-chip);
  font: inherit;
  font-size: var(--text-sm);
}

.text-action {
  flex: none;
  padding: 0;
  color: var(--app-text);
  background: transparent;
  border: 0;
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.text-action:hover {
  text-decoration: underline;
}

.search {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.625rem;
  color: var(--app-text-secondary);
  background: var(--app-surface);
  border: 1px solid var(--app-control-border);
  border-radius: var(--app-radius-chip);
}

.search:focus-within {
  border-color: var(--app-text);
}

.search input {
  flex: 1;
  min-width: 0;
  padding: 0;
  color: var(--app-text);
  background: transparent;
  border: 0;
  font: inherit;
  font-size: var(--text-sm);
  outline: none;
}

/* One column that can't grow past the panel, so a long name is cut short instead of pushing amounts out of view. */
.group {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.25rem;
}

.group-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0.5rem 0 0;
  padding-bottom: 0.25rem;
  border-bottom: 1px solid var(--app-divider);
  font-size: var(--text-base);
  font-weight: 600;
}

.group-amount {
  color: var(--app-text-secondary);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.part-heading {
  margin: 0.5rem 0 0;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  font-weight: 500;
}

.categories,
.payees {
  margin: 0;
  padding: 0;
  list-style: none;
}

.payees {
  /* The line drops from the chevron that opened it. */
  margin: 0 0 0.25rem 0.5rem;
  padding-left: 1.5rem;
  border-left: 1px solid var(--app-divider);
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.pick-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-height: 1.75rem;
}

.row-toggle {
  display: grid;
  flex: none;
  width: 1.5rem;
  height: 1.5rem;
  margin-left: -0.25rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: transparent;
  border: 0;
  border-radius: var(--app-radius-chip);
  cursor: pointer;
}

.row-toggle:hover,
.row-toggle:focus-visible {
  color: var(--app-text);
}

.row-toggle svg {
  transition: transform 150ms ease;
}

.row-toggle-open svg {
  transform: rotate(90deg);
}

.pick-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pick-amount {
  flex: none;
  font-variant-numeric: tabular-nums;
}
</style>
