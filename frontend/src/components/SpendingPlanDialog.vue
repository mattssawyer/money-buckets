<script setup lang="ts">
import { ChevronLeft } from '@lucide/vue'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import AppDialog from './AppDialog.vue'
import SpendingPlanSetup, { type PlanEditorPart } from './SpendingPlanSetup.vue'
import { PLAN_TITLES } from '../spendingPlan/plan'
import type { SavedPlan } from '../spendingPlan/savedPlan'
import { TAB_BAR_QUERY, useMediaQuery } from '../useMediaQuery'

/** Plan setup in a dialog that takes up most of the screen, which it needs. */
const props = defineProps<{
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
const onPhone = useMediaQuery(TAB_BAR_QUERY)
// On phones, the part of the plan that's open; the title names it and leads back to the plan.
const part = ref<PlanEditorPart>()
const title = useTemplateRef<HTMLElement>('title')
const partTitle = computed(() => {
  // Spending has its own heading, so the title still says what Back returns to.
  if (!onPhone.value || !part.value || part.value === 'spending') return props.header
  return part.value === 'income' ? 'Income' : PLAN_TITLES[part.value]
})

// Each opening starts without changes, on the whole plan unless it's for the buffer.
watch(
  visible,
  (open) => {
    unsaved.value = false
    if (open) part.value = props.focusBuffer ? 'fixedCosts' : undefined
  },
  { immediate: true },
)

// The part that opened is read out, and the keyboard starts from its top.
watch(part, async (now) => {
  if (!now || !visible.value || !onPhone.value || props.focusBuffer) return
  await nextTick()
  title.value?.focus()
})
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
      <button
        v-if="onPhone && part"
        type="button"
        class="dialog-back hit-area"
        aria-label="Back to your plan"
        @click="part = undefined"
      >
        <ChevronLeft :size="22" :stroke-width="1.75" aria-hidden="true" />
      </button>
      <!-- Opening focuses the title, unless it opens on the buffer's percent. -->
      <h2
        id="plan-dialog-title"
        ref="title"
        class="p-dialog-title dialog-title"
        tabindex="-1"
        :autofocus="!focusBuffer"
      >
        {{ partTitle }}
      </h2>
    </template>

    <!-- A new plan and an edit each start fresh rather than carrying over the other's changes. -->
    <SpendingPlanSetup
      v-model:part="part"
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
.dialog-back {
  display: grid;
  width: 1.75rem;
  height: 1.75rem;
  margin: 0 0.25rem 0 -0.5rem;
  padding: 0;
  place-items: center;
  color: var(--app-text);
  background: transparent;
  border: 0;
  border-radius: var(--app-radius-chip);
  cursor: pointer;
}

.dialog-title {
  flex: 1;
  margin: 0;
}

.dialog-title:focus {
  outline: none;
}
</style>
