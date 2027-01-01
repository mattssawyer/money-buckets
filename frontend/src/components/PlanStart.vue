<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowRight, Wallet } from '@lucide/vue'
import Button from 'primevue/button'
import { getPlanSuggestions, type PlanSuggestionsResponse } from '../api/SpendingPlanService'
import { formatWholeDollars } from '../money'
import { recurringGroups, type RecurringGroupId } from '../spending/recurringGroups'
import SkeletonCard from './SkeletonCard.vue'

/** Where a plan begins: what's already filled in from the recurring payments, and a way in. */
const emit = defineEmits<{ start: [] }>()

const CARD_PAYMENT = 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'
const NOUNS: [RecurringGroupId, string, string][] = [
  ['bills', 'bill', 'bills'],
  ['subscriptions', 'subscription', 'subscriptions'],
  ['setAside', 'transfer to savings and investments', 'transfers to savings and investments'],
]

const suggestions = ref<PlanSuggestionsResponse>()
const loading = ref(true)
const failed = ref(false)

/** "3 bills" and what they come to, for each kind there is. */
const found = computed(() => {
  const payments = (suggestions.value?.recurring ?? []).filter(
    (payment) => !payment.is_inflow && payment.category_detailed !== CARD_PAYMENT,
  )
  const amounts = new Map(payments.map((each) => [each.stream_id, each.plan_item.amount]))
  const groups = recurringGroups(payments)
  return NOUNS.flatMap(([id, one, many]) => {
    const streams = groups.find((group) => group.id === id)?.streams
    if (!streams) return []
    return {
      name: `${streams.length} ${streams.length === 1 ? one : many}`,
      monthly: streams.reduce((sum, stream) => sum + (amounts.get(stream.stream_id) ?? 0), 0),
    }
  })
})
const rows = computed(() => {
  const pay = suggestions.value?.take_home
  return [...(pay ? [{ name: 'Your pay', monthly: pay }] : []), ...found.value]
})
const foundText = computed(() => {
  if (!suggestions.value?.take_home) return 'your bills'
  return found.value.length ? 'your pay and bills' : 'your pay'
})

async function load() {
  try {
    suggestions.value = await getPlanSuggestions(true)
    failed.value = false
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
void load()
defineExpose({ refresh: load })
</script>

<template>
  <div v-if="loading" role="status" aria-label="Looking for your pay and bills">
    <SkeletonCard height="24rem" />
  </div>
  <section v-else class="panel plan-start" aria-labelledby="plan-start-heading">
    <div class="content">
      <div class="icon" aria-hidden="true">
        <Wallet :size="24" :stroke-width="1.75" />
      </div>
      <template v-if="rows.length">
        <h2 id="plan-start-heading">Your plan is half done</h2>
        <p>
          We found {{ foundText }} and filled {{ foundText === 'your pay' ? 'it' : 'them' }} in.
          Check {{ foundText === 'your pay' ? 'it' : 'them' }}, then decide what to save and invest.
          The rest is yours to spend guilt-free.
        </p>
        <dl>
          <div v-for="row in rows" :key="row.name">
            <dt>{{ row.name }}</dt>
            <dd>{{ formatWholeDollars(row.monthly) }} a month</dd>
          </div>
        </dl>
      </template>
      <template v-else>
        <h2 id="plan-start-heading">Create your spending plan</h2>
        <p>
          We fill in your pay and bills for you. You decide what to save and invest. The rest is
          yours to spend guilt-free.
        </p>
        <p v-if="failed" class="note">
          We couldn’t look for your pay and bills.
          <button type="button" class="retry hit-area" @click="load">Try again</button>
        </p>
        <p v-else class="note">
          Nothing to fill in yet. It can take up to a day after you connect a bank.
        </p>
      </template>
      <Button
        :label="rows.length ? 'Finish your plan' : 'Get started'"
        icon-pos="right"
        aria-haspopup="dialog"
        @click="emit('start')"
      >
        <template #icon="{ class: iconClass }">
          <ArrowRight :class="iconClass" :size="16" :stroke-width="1.75" aria-hidden="true" />
        </template>
      </Button>
    </div>
  </section>
</template>

<style scoped>
.plan-start {
  display: grid;
  flex: 1;
  min-height: 24rem;
  padding: 3rem 1.5rem;
  place-items: center;
}

.content {
  width: min(100%, 27rem);
  text-align: center;
}

.icon {
  display: grid;
  width: 3rem;
  height: 3rem;
  margin: 0 auto 1.25rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: var(--app-radius-control);
}

h2 {
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.015em;
}

p {
  margin: 0.75rem 0 1.5rem;
  color: var(--app-text-secondary);
  line-height: 1.7;
}

.note {
  margin-top: -0.75rem;
  font-size: var(--text-sm);
}

.retry {
  padding: 0;
  color: var(--app-text);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  background: none;
  border: 0;
}

dl {
  margin: 0 0 1.5rem;
  border-bottom: 1px solid var(--app-divider);
}

dl > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.625rem 0;
  text-align: left;
  border-top: 1px solid var(--app-divider);
}

dd {
  flex: none;
  margin: 0;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 640px) {
  .plan-start {
    flex: none;
    min-height: 20rem;
    padding: 2rem 1.25rem;
  }
}
</style>
