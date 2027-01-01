<script setup lang="ts">
/** A row that asks for an answer: what it's about, then its buttons beside it. */
</script>

<template>
  <li class="action-row">
    <slot name="icon" />
    <div class="text">
      <div class="title"><slot name="title" /></div>
      <div class="detail"><slot /></div>
    </div>
    <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
  </li>
</template>

<style scoped>
.action-row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.75rem;
  padding: 0.625rem 0;
}

.action-row + .action-row {
  border-top: 1px solid var(--app-divider);
}

.text {
  position: relative;
  display: grid;
  flex: 1;
  gap: 0.125rem;
  min-width: 0;
}

.title {
  font-weight: 500;
  overflow-wrap: anywhere;
}

.detail {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex: none;
  gap: 0.5rem;
}

@media (max-width: 640px) {
  .action-row {
    min-height: 4rem;
  }

  .actions {
    align-items: center;
  }
}
</style>
