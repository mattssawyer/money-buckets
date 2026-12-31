<script setup lang="ts">
import { computed } from 'vue'
import { BUCKET_STYLES } from '../api/plaidLabels'
import { formatWholeDollars } from '../money'
import InfoTip from './InfoTip.vue'
import PlanBar from './PlanBar.vue'

/** How much of the plan's guilt-free spending a month has used, along the foot of its card. */
const props = defineProps<{
  /** From the server; `left` is negative once spending passes what the plan leaves. */
  guiltFree: { planned: number; spent: number; left: number }
  /** Only one account is shown above, but the plan covers every tracked account. */
  allAccounts: boolean
  /** Why the number may still change, such as spending that isn't sorted yet. */
  note?: string
}>()

const over = computed(() => props.guiltFree.left < 0)
const summary = computed(
  () => `${formatWholeDollars(Math.abs(props.guiltFree.left))} ${over.value ? 'over' : 'left'}`,
)
</script>

<template>
  <section class="guilt-free-progress" aria-labelledby="guilt-free-progress-title">
    <span class="guilt-free-title-row">
      <h3 id="guilt-free-progress-title" class="guilt-free-title">
        Guilt-free spending<template v-if="allAccounts"> · all accounts</template>
      </h3>
      <InfoTip
        label="About guilt-free spending"
        text="What your plan leaves to spend freely each month, minus what you've spent from it."
      />
    </span>
    <div class="guilt-free-figures">
      <span class="guilt-free-summary">{{ summary }}</span>
      <span class="guilt-free-spent">
        {{ formatWholeDollars(guiltFree.spent) }} of
        {{ formatWholeDollars(guiltFree.planned) }} spent
      </span>
    </div>
    <PlanBar
      :spent="guiltFree.spent"
      :planned="guiltFree.planned"
      :color="BUCKET_STYLES.GUILT_FREE.color"
    />
    <p v-if="note" class="guilt-free-note">{{ note }}</p>
  </section>
</template>

<style scoped>
/* Pinned to the foot of the card, below whatever the legend shows. */
.guilt-free-progress {
  display: grid;
  flex: none;
  gap: 0.5rem;
  margin-top: auto;
  padding-top: 1rem;
  border-top: 1px solid var(--app-divider);
}

.guilt-free-figures {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 1rem;
  margin-bottom: 0.25rem;
}

.guilt-free-spent {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.guilt-free-title-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
}

.guilt-free-title {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
  letter-spacing: normal;
}

.guilt-free-summary {
  color: var(--app-text);
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.guilt-free-note {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
}
</style>
