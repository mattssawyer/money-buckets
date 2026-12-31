<script setup lang="ts">
import { ArrowRight, CloudOff, Pencil, Wallet } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import Button from 'primevue/button'
import PageHeader from '../components/PageHeader.vue'
import SkeletonCard from '../components/SkeletonCard.vue'
import SkeletonRows from '../components/SkeletonRows.vue'
import SpendingPlanOverview from '../components/SpendingPlanOverview.vue'
import SpendingPlanDialog from '../components/SpendingPlanDialog.vue'
import { getSpendingPlan } from '../api/SpendingPlanService'
import { refreshSidebar } from '../sidebar'
import { fromSaved, type SavedPlan } from '../spendingPlan/savedPlan'

type DialogMode = 'setup' | 'edit'

const loading = ref(true)
const loadError = ref(false)
const savedPlan = ref<SavedPlan | null>(null)
const dialogVisible = ref(false)
const dialogMode = ref<DialogMode>('setup')
// Whether the dialog opens on the buffer's percent rather than at the top.
const focusBuffer = ref(false)

const dialogHeader = computed(() => {
  if (dialogMode.value === 'edit') return 'Edit your spending plan'
  return savedPlan.value ? 'Start a new spending plan' : 'Create your spending plan'
})

onMounted(loadPlan)

async function loadPlan() {
  loading.value = true
  loadError.value = false
  try {
    const saved = await getSpendingPlan()
    savedPlan.value = saved ? fromSaved(saved) : null
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

/** Loads the plan again behind what's on screen, which stays if that fails. */
async function refresh() {
  if (loadError.value) return loadPlan()
  try {
    const saved = await getSpendingPlan()
    savedPlan.value = saved ? fromSaved(saved) : null
  } catch {
    // The plan on screen is still the last answer.
  }
}
defineExpose({ refresh })

function openDialog(mode: DialogMode, buffer = false) {
  dialogMode.value = mode
  focusBuffer.value = buffer
  dialogVisible.value = true
}

function onSaved(plan: SavedPlan) {
  savedPlan.value = plan
  dialogVisible.value = false
  void refreshSidebar()
}
</script>

<template>
  <div class="page">
    <main class="spending-plan-page page-scroller" aria-labelledby="spending-plan-heading">
      <PageHeader title="Spending Plan" heading-id="spending-plan-heading">
        <Button
          v-if="savedPlan && !loadError"
          label="Edit plan"
          aria-label="Edit plan"
          severity="secondary"
          aria-haspopup="dialog"
          class="edit-button"
          @click="openDialog('edit')"
        >
          <template #icon>
            <Pencil :size="16" :stroke-width="1.75" aria-hidden="true" />
          </template>
        </Button>
        <RouterLink v-else-if="!loading" to="/accounts" class="accounts-link hit-area"
          >Tracked accounts</RouterLink
        >
      </PageHeader>

      <div
        v-if="loading"
        class="plan-loading"
        role="status"
        aria-label="Loading your spending plan"
      >
        <SkeletonCard height="12rem" />
        <SkeletonRows class="lines-loading" :rows="5" />
      </div>

      <section v-else-if="loadError" class="panel plan-prompt" aria-labelledby="plan-error-heading">
        <div class="plan-prompt-content">
          <div class="plan-icon" aria-hidden="true">
            <CloudOff :size="24" :stroke-width="1.75" />
          </div>
          <h2 id="plan-error-heading">We couldn’t load your spending plan.</h2>
          <p>Check your connection and try again.</p>
          <Button label="Try again" severity="secondary" @click="loadPlan" />
        </div>
      </section>

      <SpendingPlanOverview
        v-else-if="savedPlan"
        :plan="savedPlan"
        @edit-buffer="openDialog('edit', true)"
        @start-over="openDialog('setup')"
      />

      <section v-else class="panel plan-prompt" aria-labelledby="plan-prompt-heading">
        <div class="plan-prompt-content">
          <div class="plan-icon" aria-hidden="true">
            <Wallet :size="24" :stroke-width="1.75" />
          </div>
          <h2 id="plan-prompt-heading">Create your spending plan</h2>
          <p>
            Decide how much of your income goes toward fixed costs, investments, and savings. The
            rest is yours to spend guilt-free.
          </p>
          <Button
            label="Get started"
            icon-pos="right"
            aria-haspopup="dialog"
            @click="openDialog('setup')"
          >
            <template #icon="{ class: iconClass }">
              <ArrowRight :class="iconClass" :size="16" :stroke-width="1.75" aria-hidden="true" />
            </template>
          </Button>
        </div>
      </section>
    </main>

    <SpendingPlanDialog
      v-model:visible="dialogVisible"
      :header="dialogHeader"
      :saved="dialogMode === 'edit' ? (savedPlan ?? undefined) : undefined"
      :replacing="dialogMode === 'setup' && savedPlan != null"
      :focus-buffer="focusBuffer"
      @saved="onSaved"
    />
  </div>
</template>

<style scoped>
.spending-plan-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
  min-height: 0;
  padding: var(--app-page-padding);
  overflow: auto;
}

.accounts-link {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
  text-align: right;
}

.accounts-link:hover {
  color: var(--app-text);
}

.plan-loading {
  display: grid;
  gap: 1.25rem;
}

.lines-loading {
  padding: 0 1.25rem;
}

.plan-prompt {
  display: grid;
  flex: 1;
  min-height: 24rem;
  padding: 3rem 1.5rem;
  place-items: center;
}

.plan-prompt-content {
  width: min(100%, 27rem);
  text-align: center;
}

.plan-icon {
  display: grid;
  width: 3rem;
  height: 3rem;
  margin: 0 auto 1.25rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: var(--app-radius-control);
}

h2 {
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.015em;
}

.plan-prompt p {
  margin: 0.75rem 0 1.5rem;
  color: var(--app-text-secondary);
  line-height: 1.7;
}

@media (max-width: 900px) {
  .spending-plan-page {
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }
}

@media (max-width: 640px) {
  .plan-prompt {
    flex: none;
    min-height: 20rem;
    padding: 2rem 1.25rem;
  }
}

@media (max-width: 640px) {
  .lines-loading {
    padding: 0;
  }
}
</style>
