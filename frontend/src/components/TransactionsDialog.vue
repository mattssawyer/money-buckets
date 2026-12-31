<script setup lang="ts">
import { ref } from 'vue'
import AppDialog from './AppDialog.vue'
import TransactionsList from './TransactionsList.vue'
import type { TransactionType } from '../api/PlaidService'

/** Every transaction in a dialog, for wide screens. Narrower ones have the Activity page. */
const visible = defineModel<boolean>('visible', { required: true })
/** The one type of transaction listed, or all of them. */
const type = defineModel<TransactionType>('type')
defineProps<{
  accountId?: string
  /** Shown under the title so it's clear which account the table covers. */
  accountLabel?: string
}>()
defineEmits<{
  /** A payee was corrected or answered, so other views of it should load again. */
  changed: []
}>()

const total = ref(0)
</script>

<template>
  <AppDialog
    v-model:visible="visible"
    class="app-sheet"
    aria-labelledby="transactions-dialog-title"
    :style="{ width: 'min(64rem, calc(100vw - 2rem))', height: '88dvh', maxHeight: '92dvh' }"
    :breakpoints="{ '640px': '100vw' }"
    :pt="{
      content: {
        style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0' },
      },
    }"
  >
    <template #header>
      <div class="dialog-heading">
        <!-- Opening focuses the title rather than ringing the close button. -->
        <h2 id="transactions-dialog-title" class="dialog-title" tabindex="-1" autofocus>
          Transactions
        </h2>
        <p v-if="accountLabel || total" class="dialog-subtitle">
          <template v-if="accountLabel">{{ accountLabel }}</template>
          <template v-if="accountLabel && total"> · </template>
          <template v-if="total">{{ total.toLocaleString('en-US') }} total</template>
        </p>
      </div>
    </template>

    <TransactionsList
      v-model:total="total"
      v-model:type="type"
      :account-id="accountId"
      @changed="$emit('changed')"
    />
  </AppDialog>
</template>

<style scoped>
.dialog-heading {
  display: grid;
  gap: 0.25rem;
}

.dialog-title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.dialog-title:focus {
  outline: none;
}

.dialog-subtitle {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}
</style>
