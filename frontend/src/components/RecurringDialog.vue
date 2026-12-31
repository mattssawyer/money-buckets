<script setup lang="ts">
import { watch } from 'vue'
import AppDialog from './AppDialog.vue'
import RecurringList from './RecurringList.vue'

/** What's recurring in a dialog, for wide screens. Narrower ones have the Activity page. */
const visible = defineModel<boolean>('visible', { required: true })
defineProps<{
  accountId?: string
  /** Shown under the title so it's clear which account the list covers. */
  accountLabel?: string
  /** The list it opens on; the recurring one unless asked for another. */
  startOn?: 'recurring' | 'possible' | 'dismissed'
}>()
const emit = defineEmits<{
  /** Payees were answered while this was open, so other views of them should load again. */
  changed: []
}>()

// What's behind the dialog loads again once it closes, rather than after every answer.
let changed = false

function onChanged() {
  if (visible.value) changed = true
  else emit('changed')
}

watch(visible, (open) => {
  if (open || !changed) return
  changed = false
  emit('changed')
})
</script>

<template>
  <AppDialog
    v-model:visible="visible"
    class="app-sheet"
    aria-labelledby="recurring-dialog-title"
    :style="{ width: 'min(40rem, calc(100vw - 2rem))', height: '88dvh', maxHeight: '92dvh' }"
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
        <h2 id="recurring-dialog-title" class="dialog-title" tabindex="-1" autofocus>Recurring</h2>
        <p v-if="accountLabel" class="dialog-subtitle">{{ accountLabel }}</p>
      </div>
    </template>

    <RecurringList :account-id="accountId" :start-on="startOn" @changed="onChanged" />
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
