<script setup lang="ts">
import { computed } from 'vue'

/**
 * A money figure whose digits roll to their new values.
 * Decoration only: the digits are drawn by CSS, so put the same figure beside it as real text.
 */
const props = defineProps<{
  text: string
  /** Changes at once, for a figure that's following the pointer and has to stay readable. */
  instant?: boolean
}>()

const characters = computed(() => {
  return [...props.text].map((character, index) => ({
    // Counted from the right, so each place keeps its own digits when the figure gets longer.
    key: props.text.length - index,
    character,
    digit: /\d/.test(character) ? Number(character) : null,
  }))
})
</script>

<template>
  <span class="rolling" :class="{ 'rolling-instant': instant }" aria-hidden="true">
    <span
      v-for="{ key, character, digit } in characters"
      :key="key"
      class="rolling-place"
      :class="{ 'rolling-digit': digit !== null }"
      :data-character="character"
      :style="digit === null ? undefined : { '--digit': digit }"
    />
  </span>
</template>

<style scoped>
.rolling {
  --line: 1.15em;

  display: inline-flex;
  flex-wrap: wrap;
  line-height: var(--line);
  font-variant-numeric: tabular-nums;
}

.rolling-place {
  display: block;
  height: var(--line);
  overflow: clip;
}

.rolling-place::before {
  display: block;
  content: attr(data-character);
}

.rolling-digit::before {
  white-space: pre;
  content: '0\A 1\A 2\A 3\A 4\A 5\A 6\A 7\A 8\A 9';
  transform: translateY(calc(var(--digit) * var(--line) * -1));
  transition: transform 420ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.rolling-instant .rolling-digit::before {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .rolling-digit::before {
    transition: none;
  }
}
</style>
