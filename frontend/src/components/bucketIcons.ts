import { Coffee, House, PiggyBank, Sprout } from '@lucide/vue'
import type { Component } from 'vue'
import type { BucketId } from '../spendingPlan/plan'

/** The icon on each bucket's tile. */
export const BUCKET_ICONS: Record<BucketId | 'guiltFree', Component> = {
  fixedCosts: House,
  investments: Sprout,
  savings: PiggyBank,
  guiltFree: Coffee,
}
