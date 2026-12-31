<script setup lang="ts">
import { computed } from 'vue'

/**
 * How much of a planned amount is spent, as a plain bar. Past the plan it covers everything spent:
 * the part the plan covered in color, then the rest in ink. The figures beside it say the numbers.
 */
const { spent, planned, color } = defineProps<{ spent: number; planned: number; color: string }>()

const over = computed(() => spent > planned && spent > 0)
const filled = computed(() => {
  if (spent <= 0) return 0
  if (planned <= 0) return 0
  const part = over.value ? planned / spent : spent / planned
  return part * 100
})
</script>

<template>
  <div class="plan-bar" :class="{ 'plan-bar-over': over }" aria-hidden="true">
    <span
      v-if="filled > 0"
      class="plan-bar-fill"
      :style="{ width: `${filled}%`, background: color }"
    />
  </div>
</template>

<style scoped>
.plan-bar {
  height: 0.625rem;
  overflow: hidden;
  background: var(--app-inset-hover);
  border-radius: 999px;
}

/* What's been spent past the plan. */
.plan-bar-over {
  background: var(--app-text);
}

.plan-bar-fill {
  display: block;
  height: 100%;
  /* A few dollars spent still shows. */
  min-width: 0.375rem;
  border-radius: inherit;
  transition: width 400ms cubic-bezier(0.22, 1, 0.36, 1);
  animation: bar-fill 500ms cubic-bezier(0.22, 1, 0.36, 1);
}

.plan-bar-over .plan-bar-fill {
  border-radius: 999px 0 0 999px;
  box-shadow: 2px 0 0 var(--app-surface);
}

@keyframes bar-fill {
  from {
    width: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .plan-bar-fill {
    transition: none;
    animation: none;
  }
}
</style>
