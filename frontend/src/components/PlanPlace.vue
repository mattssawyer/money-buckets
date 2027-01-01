<script setup lang="ts">
import { computed } from 'vue'
import type { SpendingPlanBucket } from '../api/SpendingPlanService'
import { PLAN_COLORS } from '../spendingPlan/plan'
import { BUCKET_IDS } from '../spendingPlan/savedPlan'

/** The plan line a payment is on, with its bucket's color: "● Utilities", "● $89 a month under Gym". */
const props = defineProps<{
  line: string
  bucket?: SpendingPlanBucket
  amount?: string
  /** It isn't on the plan, and the user hasn't said whether it should be. */
  missing?: boolean
}>()
const color = computed(() => props.bucket && PLAN_COLORS[BUCKET_IDS[props.bucket]])
</script>

<template>
  <span :class="{ missing }">
    <span v-if="color" class="dot" :style="{ backgroundColor: color }" aria-hidden="true" />{{
      amount ? `${amount} under ${line}` : line
    }}
  </span>
</template>

<style scoped>
.dot {
  display: inline-block;
  width: 0.5rem;
  height: 0.5rem;
  margin-right: 0.375rem;
  vertical-align: 0.03em;
  border-radius: 50%;
}

.missing {
  color: var(--app-soon);
}
</style>
