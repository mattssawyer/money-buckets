<script setup lang="ts">
import { ref, watch } from 'vue'
import AppDialog from './AppDialog.vue'
import SpendingPlanSetup from './SpendingPlanSetup.vue'
import type { SavedPlan } from '../spendingPlan/savedPlan'

/** Plan setup in a dialog that takes up most of the screen, which it needs. */
defineProps<{
  header: string
  /** Edit this saved plan. Without it, the dialog starts a new plan. */
  saved?: SavedPlan
  /** A new plan will replace the saved one. */
  replacing?: boolean
  /** Start on the buffer's percent, for changing just that. */
  focusBuffer?: boolean
}>()

const emit = defineEmits<{
  saved: [plan: SavedPlan]
}>()

const visible = defineModel<boolean>('visible', { required: true })
const unsaved = ref(false)
// Each opening starts without changes.
watch(visible, () => (unsaved.value = false))
</script>

<template>
  <AppDialog
    v-model:visible="visible"
    :header="header"
    :unsaved="unsaved"
    class="app-sheet"
    aria-labelledby="plan-dialog-title"
    :style="{ width: 'min(76rem, calc(100vw - 2rem))', height: '88dvh', maxHeight: '92dvh' }"
    :breakpoints="{ '640px': '100vw' }"
    :pt="{
      content: { style: { display: 'flex', flex: '1', minHeight: '0', padding: '0' } },
    }"
  >
    <template #header>
      <!-- Opening focuses the title, unless it opens on the buffer's percent. -->
      <h2
        id="plan-dialog-title"
        class="p-dialog-title dialog-title"
        tabindex="-1"
        :autofocus="!focusBuffer"
      >
        {{ header }}
      </h2>
    </template>

    <!-- A new plan and an edit each start fresh rather than carrying over the other's changes. -->
    <SpendingPlanSetup
      :key="saved ? 'edit' : 'setup'"
      :saved="saved"
      :replacing="replacing"
      :focus-buffer="focusBuffer"
      @unsaved="unsaved = $event"
      @saved="(plan) => emit('saved', plan)"
    />
  </AppDialog>
</template>

<style scoped>
.dialog-title {
  margin: 0;
}

.dialog-title:focus {
  outline: none;
}
</style>
