<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  Car,
  Clapperboard,
  Coffee,
  CreditCard,
  Droplet,
  Dumbbell,
  Fuel,
  Hammer,
  House,
  Landmark,
  Music,
  Pill,
  Plane,
  Receipt,
  Scissors,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Stethoscope,
  TrainFront,
  Trash2,
  Utensils,
  Wifi,
  Wrench,
  Zap,
} from '@lucide/vue'

/** Plaid's primary categories, each drawn as what the money went on. */
const CATEGORY_ICONS: Record<string, Component> = {
  BANK_FEES: Landmark,
  ENTERTAINMENT: Clapperboard,
  FOOD_AND_DRINK: Utensils,
  GENERAL_MERCHANDISE: ShoppingBag,
  GENERAL_SERVICES: Wrench,
  GOVERNMENT_AND_NON_PROFIT: Building2,
  HOME_IMPROVEMENT: Hammer,
  INCOME: Banknote,
  LOAN_PAYMENTS: Landmark,
  MEDICAL: Stethoscope,
  PERSONAL_CARE: Scissors,
  RENT_AND_UTILITIES: House,
  TRANSFER_IN: ArrowLeftRight,
  TRANSFER_OUT: ArrowLeftRight,
  TRANSPORTATION: Car,
  TRAVEL: Plane,
}

/** Detailed categories whose primary icon says too little, like a house on a phone bill. */
const DETAILED_ICONS: Record<string, Component> = {
  ENTERTAINMENT_MUSIC_AND_AUDIO: Music,
  FOOD_AND_DRINK_COFFEE: Coffee,
  FOOD_AND_DRINK_GROCERIES: ShoppingCart,
  LOAN_PAYMENTS_CREDIT_CARD_PAYMENT: CreditCard,
  MEDICAL_PHARMACIES_AND_SUPPLEMENTS: Pill,
  PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS: Dumbbell,
  RENT_AND_UTILITIES_GAS_AND_ELECTRICITY: Zap,
  RENT_AND_UTILITIES_INTERNET_AND_CABLE: Wifi,
  RENT_AND_UTILITIES_SEWAGE_AND_WASTE_MANAGEMENT: Trash2,
  RENT_AND_UTILITIES_TELEPHONE: Smartphone,
  RENT_AND_UTILITIES_WATER: Droplet,
  TRANSPORTATION_GAS: Fuel,
  TRANSPORTATION_PUBLIC_TRANSIT: TrainFront,
}

/**
 * A payee's logo, or when Plaid has none (or it fails to load), an icon for the payee's
 * category. Sized by the parent through width and height.
 */
const props = defineProps<{
  logoUrl?: string | null
  category?: string | null
  /** Plaid's detailed category; null once the user corrects the payee's category. */
  categoryDetailed?: string | null
}>()

const failed = ref(false)
watch(
  () => props.logoUrl,
  () => (failed.value = false),
)

const icon = computed(
  () =>
    (props.categoryDetailed && DETAILED_ICONS[props.categoryDetailed]) ||
    (props.category && CATEGORY_ICONS[props.category]) ||
    Receipt,
)
</script>

<template>
  <img v-if="logoUrl && !failed" class="payee-icon" :src="logoUrl" alt="" @error="failed = true" />
  <span v-else class="payee-icon payee-icon-fallback" aria-hidden="true">
    <component :is="icon" :stroke-width="1.75" />
  </span>
</template>

<style scoped>
.payee-icon {
  flex: none;
  display: grid;
  width: 2rem;
  height: 2rem;
  place-items: center;
  object-fit: cover;
  border-radius: 50%;
}

.payee-icon-fallback {
  color: var(--app-text-secondary);
  background: var(--app-inset);
}

.payee-icon-fallback :deep(svg) {
  width: 50%;
  height: 50%;
}
</style>
