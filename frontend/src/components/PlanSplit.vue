<script setup lang="ts">
import { computed } from 'vue'
import { PLAN_COLORS, type PlanEvaluation } from '../spendingPlan/plan'

/** How a plan divides the month's income, as one bar. The figures beside it say the numbers. */
const { evaluation } = defineProps<{ evaluation: PlanEvaluation }>()

const parts = computed(() =>
  [
    { id: 'fixedCosts' as const, amount: evaluation.buckets.fixedCosts.amount },
    { id: 'investments' as const, amount: evaluation.buckets.investments.amount },
    { id: 'savings' as const, amount: evaluation.buckets.savings.amount },
    { id: 'guiltFree' as const, amount: evaluation.guiltFree.amount ?? 0 },
  ].filter((part) => part.amount > 0),
)
</script>

<template>
  <div class="plan-split" aria-hidden="true">
    <span
      v-for="part in parts"
      :key="part.id"
      :style="{ flexGrow: part.amount, background: PLAN_COLORS[part.id] }"
    />
  </div>
</template>

<style scoped>
.plan-split {
  display: flex;
  gap: 2px;
  height: 0.625rem;
  overflow: hidden;
  background: var(--app-inset-hover);
  border-radius: 999px;
}

/* The gaps between parts show the surface, not the empty track. */
.plan-split:not(:empty) {
  background: transparent;
}

.plan-split span {
  flex-basis: 0;
  min-width: 0.25rem;
  border-radius: 2px;
  transition: flex-grow 400ms cubic-bezier(0.22, 1, 0.36, 1);
}
</style>
