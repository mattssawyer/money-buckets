<script setup lang="ts">
import { CreditCard, HandCoins, Landmark, PiggyBank, TrendingUp } from '@lucide/vue'
import { computed } from 'vue'

/** The black tile that marks an account, with an icon for its kind. */
const { type, subtype = null } = defineProps<{ type: string; subtype?: string | null }>()

const icon = computed(() => {
  if (type === 'credit') return CreditCard
  if (type === 'loan') return HandCoins
  // "brokerage" is Plaid's legacy name for the investment type.
  if (type === 'investment' || type === 'brokerage') return TrendingUp
  return subtype === 'savings' ? PiggyBank : Landmark
})
</script>

<template>
  <span class="tile" aria-hidden="true"><component :is="icon" /></span>
</template>
