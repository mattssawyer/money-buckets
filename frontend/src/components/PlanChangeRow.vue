<script setup lang="ts">
import { computed } from 'vue'
import { X } from '@lucide/vue'
import Button from 'primevue/button'
import type { PlanChange, PlanLineName, SpendingPlanBucket } from '../api/SpendingPlanService'
import { PLAN_TITLES } from '../spendingPlan/plan'
import { changeBrief, changeDetail, changeTitle, needsLine } from '../spendingPlan/planChanges'
import { BUCKET_IDS } from '../spendingPlan/savedPlan'
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery'
import ActionRow from './ActionRow.vue'
import PayeeIcon from './PayeeIcon.vue'

/** A suggested change to the plan, to accept or ignore. A bill with no line asks for one. */
const props = defineProps<{
  change: PlanChange
  lines: readonly PlanLineName[]
  /** Says which line a bill goes to on its button, where the plan itself isn't in view. */
  namesLine?: boolean
}>()
const emit = defineEmits<{ accept: [line?: PlanLineName]; ignore: [] }>()

const onPhone = useMediaQuery(PHONE_QUERY)
const text = computed(() =>
  onPhone.value
    ? changeBrief(props.change)
    : { title: changeTitle(props.change), detail: changeDetail(props.change) },
)
const acceptLabel = computed(() => {
  if (props.change.type === 'REMOVE') return 'Remove'
  if (props.change.type !== 'ADD') return props.change.plan_amount == null ? 'Add' : 'Update'
  return props.namesLine && !onPhone.value ? `Add to ${props.change.line}` : 'Add'
})
/** What the change is about, for buttons that would otherwise all read the same. */
const subject = computed(() => props.change.name ?? 'your pay')

const groups = computed(() =>
  (Object.keys(BUCKET_IDS) as SpendingPlanBucket[])
    .map((bucket) => ({
      title: PLAN_TITLES[BUCKET_IDS[bucket]],
      lines: props.lines
        .map((line, index) => ({ ...line, index }))
        .filter((line) => line.bucket === bucket),
    }))
    .filter((group) => group.lines.length),
)

function choose(event: Event) {
  const line = props.lines[Number((event.target as HTMLSelectElement).value)]
  if (line) emit('accept', line)
}
</script>

<template>
  <ActionRow>
    <template #icon>
      <PayeeIcon
        :category="change.type === 'PAY' ? 'INCOME' : change.category"
        :category-detailed="change.category_detailed"
      />
    </template>
    <template #title>{{ text.title }}</template>
    {{ text.detail }}
    <template #actions>
      <select
        v-if="needsLine(change)"
        class="quiet-select"
        :aria-label="`Add ${subject} to a line`"
        @change="choose"
      >
        <option value="" selected disabled>Add to…</option>
        <optgroup v-for="group in groups" :key="group.title" :label="group.title">
          <option v-for="line in group.lines" :key="line.index" :value="line.index">
            {{ line.name }}
          </option>
        </optgroup>
      </select>
      <Button
        v-else
        :label="acceptLabel"
        size="small"
        :aria-label="`${acceptLabel}: ${subject}${onPhone && change.line && change.type === 'ADD' ? ` under ${change.line}` : ''}`"
        @click="emit('accept')"
      />
      <Button
        v-if="onPhone"
        class="dismiss"
        size="small"
        severity="secondary"
        text
        :aria-label="`${namesLine ? 'Skip' : 'Ignore'}: ${subject}`"
        @click="emit('ignore')"
      >
        <template #icon><X :size="18" :stroke-width="1.75" aria-hidden="true" /></template>
      </Button>
      <Button
        v-else
        :label="namesLine ? 'Skip' : 'Ignore'"
        size="small"
        severity="secondary"
        :aria-label="`${namesLine ? 'Skip' : 'Ignore'}: ${subject}`"
        @click="emit('ignore')"
      />
    </template>
  </ActionRow>
</template>

<style scoped>
/* It's the row's main button here, so it looks like one. */
.quiet-select {
  margin: 0;
  border: 1px solid var(--app-control-border);
  color: var(--app-text);
  font-weight: 500;
}

/* A full-size target of its own, with the X in line with the card's right edge. */
.dismiss.p-button {
  width: var(--app-touch-target);
  height: var(--app-touch-target);
  margin-right: -0.8125rem;
}
</style>
