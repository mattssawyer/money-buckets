<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import type {
  PlanChange,
  PlanChangeAnswer,
  PlanChangesResponse,
  PlanLineName,
} from '../api/SpendingPlanService'
import { answerTo, changeTitle, needsLine, usePlanChanges } from '../spendingPlan/planChanges'
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery'
import ActionRow from './ActionRow.vue'
import PayeeIcon from './PayeeIcon.vue'
import PlanChangeRow from './PlanChangeRow.vue'

/** Changes shown before the rest wait behind a button. */
const SHOWN = 4
const SHOWN_ON_PHONE = 3

/**
 * What changed since the plan was made, for the user to take or ignore. The card is there only
 * while something is; one they just ignored stays long enough to take that back.
 */
const emit = defineEmits<{
  /** The plan was changed here, so what shows it should load again. */
  changed: []
  /** Nothing is left to answer, and the card is gone. */
  done: []
}>()

const { changes, failed, load, answer, undo } = usePlanChanges()
const ignored = ref<PlanChange[]>([])
const showsAll = ref(false)
const onPhone = useMediaQuery(PHONE_QUERY)
const limit = computed(() => (onPhone.value ? SHOWN_ON_PHONE : SHOWN))
const saving = ref(false)
const error = ref('')
const status = ref('')
const heading = useTemplateRef<HTMLElement>('heading')

const open = computed(
  () => (changes.value as PlanChangesResponse | null | undefined)?.changes ?? [],
)
const lines = computed(() => (changes.value?.lines ?? []) as PlanLineName[])
const shown = computed(() => (showsAll.value ? open.value : open.value.slice(0, limit.value)))
/** What one button can do: everything but bills the user has to choose a line for. */
const ready = computed(() => open.value.filter((change) => !needsLine(change)))
const title = computed(() => {
  if (!open.value.length) return 'Your plan is up to date'
  const pay = open.value.some((change) => change.type === 'PAY')
  if (!pay) return 'Your bills changed'
  return open.value.length > 1 ? 'Your pay and bills changed' : 'Your pay changed'
})

void load()
defineExpose({
  refresh: () => {
    if (saving.value) return
    ignored.value = []
    error.value = ''
    return load()
  },
})

/** On phones the name alone, as the line under it says the rest. */
function ignoredTitle(change: PlanChange) {
  const name = change.name ?? 'Your pay'
  if (onPhone.value) return name
  return `${name} stays ${change.type === 'ADD' ? 'out of your plan' : 'as it is'}`
}

async function save(answers: PlanChangeAnswer[], said: string): Promise<boolean> {
  if (saving.value) return false
  saving.value = true
  error.value = ''
  status.value = ''
  try {
    if (await answer(answers)) {
      status.value = said
      if (answers.some((each) => each.accepted)) emit('changed')
      return true
    }
    error.value = 'Something changed since this was loaded. Here’s what it is now.'
  } catch {
    error.value = 'We couldn’t save that. Please try again.'
  } finally {
    saving.value = false
  }
  return false
}

async function accept(change: PlanChange, line?: PlanLineName) {
  if (
    await save([answerTo(change, true, line)], `Done. ${change.name ?? 'Your pay'} is updated.`)
  ) {
    await keepFocus()
  }
}

async function acceptAll() {
  const answers = ready.value.map((change) => answerTo(change, true))
  if (await save(answers, 'Your plan is updated.')) await keepFocus()
}

async function ignore(change: PlanChange) {
  if (!(await save([answerTo(change, false)], `Ignored: ${changeTitle(change)}`))) return
  ignored.value.push(change)
  await keepFocus()
}

async function takeBack(change: PlanChange) {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    await undo(change.id, false)
    ignored.value = ignored.value.filter((each) => each !== change)
    await keepFocus()
  } catch {
    error.value = 'We couldn’t undo that. Please try again.'
  } finally {
    saving.value = false
  }
}

/** The button that was pressed goes with its row, so the keyboard would otherwise lose its place. */
async function keepFocus() {
  await nextTick()
  if (document.activeElement && document.activeElement !== document.body) return
  if (heading.value) heading.value.focus()
  else emit('done')
}
</script>

<template>
  <section
    v-if="open.length || ignored.length"
    class="panel plan-changes"
    aria-labelledby="plan-changes-heading"
  >
    <header class="heading">
      <h2 id="plan-changes-heading" ref="heading" class="card-title" tabindex="-1">{{ title }}</h2>
      <Button
        v-if="ready.length > 1"
        label="Update all"
        size="small"
        severity="secondary"
        class="all"
        :text="onPhone"
        @click="acceptAll"
      />
    </header>
    <Message v-if="error" severity="error" size="small">{{ error }}</Message>
    <ul class="rows" :aria-busy="saving">
      <PlanChangeRow
        v-for="change in shown"
        :key="`${change.type}:${change.id}`"
        :change="change"
        :lines="lines"
        @accept="accept(change, $event)"
        @ignore="ignore(change)"
      />
      <ActionRow v-for="change in ignored" :key="`ignored:${change.id}`">
        <template #icon>
          <PayeeIcon
            :category="change.type === 'PAY' ? 'INCOME' : change.category"
            :category-detailed="change.category_detailed"
          />
        </template>
        <template #title>
          {{ ignoredTitle(change) }}
        </template>
        {{
          onPhone
            ? 'Left as it is'
            : change.type === 'REMOVE'
              ? 'We won’t suggest removing it again'
              : 'We’ll ask again if the amount changes'
        }}
        <template #actions>
          <Button
            label="Undo"
            size="small"
            severity="secondary"
            :aria-label="`Undo ignoring ${change.name ?? 'your pay'}`"
            @click="takeBack(change)"
          />
        </template>
      </ActionRow>
    </ul>
    <Button
      v-if="open.length > limit"
      :label="showsAll ? 'Show fewer' : `Show all ${open.length}`"
      class="more"
      size="small"
      severity="secondary"
      text
      :aria-expanded="showsAll"
      @click="showsAll = !showsAll"
    />
  </section>
  <p v-else-if="failed" class="failed">
    We couldn’t check whether your bills changed.
    <button type="button" class="retry hit-area" @click="load">Try again</button>
  </p>
  <p class="visually-hidden" role="status">{{ status }}</p>
</template>

<style scoped>
.plan-changes {
  padding: 0 1.25rem;
}

.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 3.5rem;
  border-bottom: 1px solid var(--app-divider);
}

.heading h2:focus:not(:focus-visible) {
  outline: none;
}

.plan-changes :deep(.p-message) {
  margin: 0.75rem 0 0;
}

.all.p-button-text {
  margin-right: -0.625rem;
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.more {
  margin: 0 0 0.5rem -0.625rem;
}

.failed {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.retry {
  padding: 0;
  color: var(--app-text);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  background: none;
  border: 0;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip-path: inset(50%);
}

@media (max-width: 900px), (pointer: coarse) {
  .more {
    min-height: var(--app-touch-target);
  }
}
</style>
