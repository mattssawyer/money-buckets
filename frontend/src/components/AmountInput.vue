<script setup lang="ts">
import { ref } from 'vue'
import { formatPlanAmount, parseAmount } from '../spendingPlan/money'

/**
 * A dollar amount to type in. It's tidied to $1,650 once the user moves on, and left as typed
 * until then.
 */
defineProps<{ placeholder?: number | null }>()
const amount = defineModel<number | null>({ required: true })

const focused = ref(false)
const typed = ref('')

function tidy() {
  return amount.value == null ? '' : formatPlanAmount(amount.value)
}

function onFocus() {
  typed.value = tidy()
  focused.value = true
}

function onInput(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  typed.value = target.value
  amount.value = parseAmount(target.value)
}
</script>

<template>
  <input
    class="amount-input"
    :value="focused ? typed : tidy()"
    :placeholder="placeholder == null ? undefined : formatPlanAmount(placeholder)"
    inputmode="decimal"
    autocomplete="off"
    @focus="onFocus"
    @blur="focused = false"
    @input="onInput"
  />
</template>

<style scoped>
.amount-input {
  width: 6rem;
  height: 2rem;
  padding: 0 0.625rem;
  color: var(--app-text);
  background: var(--app-inset);
  border: 0;
  border-radius: var(--app-radius-chip);
  font: inherit;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.amount-input:hover {
  background: var(--app-inset-hover);
}

.amount-input:focus {
  background: var(--app-surface);
  outline: 2px solid var(--app-text);
  outline-offset: -2px;
}

/* A usual amount reads like a filled-in one, but gives way to typing as soon as it's clicked. */
.amount-input::placeholder {
  color: var(--app-text-secondary);
  font-weight: 400;
  opacity: 1;
}

.amount-input:focus::placeholder {
  color: transparent;
}

@media (max-width: 900px), (pointer: coarse) {
  .amount-input {
    width: 6.5rem;
    height: var(--app-touch-target);
  }
}
</style>
