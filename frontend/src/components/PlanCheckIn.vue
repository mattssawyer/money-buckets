<script setup lang="ts">
import { Check } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef } from 'vue'
import { RouterLink } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import {
  answerPlanChanges,
  finishPlanCheckIn,
  getPlanCheckIn,
  previewPlanCheckIn,
  undoPlanCheckIn,
  type PlanChange,
  type PlanChangeAnswer,
  type PlanCheckIn,
  type PlanLineName,
  type SpendingPlanBucket,
} from '../api/SpendingPlanService'
import { formatWholeDollars } from '../money'
import { isoDate } from '../spending/period'
import { formatPlanAmount } from '../spendingPlan/money'
import { PLAN_TITLES } from '../spendingPlan/plan'
import { answerTo, changeDetail, changeTitle, needsLine } from '../spendingPlan/planChanges'
import { BUCKET_IDS } from '../spendingPlan/savedPlan'
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery'
import ActionRow from './ActionRow.vue'
import PayeeIcon from './PayeeIcon.vue'

/**
 * Once a month, every change to the plan with one button for all of it. Until it's pressed the
 * plan stays as it is. Pay that dropped a lot or stopped is the only thing that doesn't wait.
 */
const emit = defineEmits<{
  /** The plan was changed here, so what shows it should load again. */
  changed: []
}>()

/** Changes shown before the rest wait behind a button. */
const SHOWN = 5

const onPhone = useMediaQuery(PHONE_QUERY)
const checkIn = ref<PlanCheckIn | null>()
const skipped = ref(new Set<string>())
/** The lines picked for bills that have none, by the change's id. */
const picked = ref(new Map<string, PlanLineName>())
/** What the plan would leave with what's chosen; undefined while that isn't known. */
const guiltFree = ref<number | null>()
/** How the month's check-in ended, for the rest of the visit. */
const outcome = ref<'set' | 'kept' | 'unchanged'>()
const showsAll = ref(false)
const saving = ref(false)
const error = ref('')
const heading = useTemplateRef<HTMLElement>('heading')
const result = useTemplateRef<HTMLElement>('result')
// Only the newest load or preview counts.
let latestLoad = 0
let latestPreview = 0
let disposed = false
onBeforeUnmount(() => (disposed = true))

const isPay = (change: PlanChange) => change.type === 'PAY' || change.type === 'PAY_STOPPED'
/** Pay that can't wait. In a check-in, pay that changed is one of its rows instead. */
const urgent = computed(() =>
  (checkIn.value?.changes ?? []).filter(
    (change) => change.type === 'PAY_STOPPED' || (isPay(change) && !checkIn.value?.due),
  ),
)
const changes = computed(() =>
  checkIn.value?.due ? checkIn.value.changes.filter((change) => change.type !== 'PAY_STOPPED') : [],
)
const shown = computed(() => (showsAll.value ? changes.value : changes.value.slice(0, SHOWN)))
const taken = computed(() => changes.value.filter(isTaken))
const groups = computed(() =>
  (Object.keys(BUCKET_IDS) as SpendingPlanBucket[])
    .map((bucket) => ({
      title: PLAN_TITLES[BUCKET_IDS[bucket]],
      lines: (checkIn.value?.lines ?? [])
        .map((line, index) => ({ ...line, index }))
        .filter((line) => line.bucket === bucket),
    }))
    .filter((group) => group.lines.length),
)

const monthName = (offset = 0) => {
  const [year, month] = (checkIn.value?.month ?? '').split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { month: 'long' }).format(
    new Date(year!, month! - 1 + offset, 1),
  )
}

const whatChanged = computed(() => {
  const pay = taken.value.some(isPay)
  const bills = taken.value.length - (pay ? 1 : 0)
  const billText = bills === 1 ? '1 bill' : `${bills} bills`
  if (!bills) return pay ? 'Your pay changed.' : `Nothing in ${monthName(-1)}’s plan would change.`
  return pay ? `Your pay and ${billText} changed.` : `${billText} changed.`
})
/** "$45 less than December", or nothing when it comes to the same. */
const difference = computed(() => {
  const before = checkIn.value?.guilt_free
  if (before == null || guiltFree.value == null) return ''
  const more = Math.round(guiltFree.value - before)
  if (!more) return `the same as ${monthName(-1)}`
  return `${formatWholeDollars(Math.abs(more))} ${more > 0 ? 'more' : 'less'} than ${monthName(-1)}`
})

void load()
defineExpose({ refresh: load })

async function load() {
  if (saving.value) return
  const request = ++latestLoad
  const now = new Date()
  try {
    const loaded = await getPlanCheckIn(isoDate(new Date(now.getFullYear(), now.getMonth(), 1)))
    if (request !== latestLoad || disposed) return
    await show(loaded)
  } catch {
    // It can wait for the next visit, and the plan below is still right.
  }
}

async function show(loaded: PlanCheckIn | null) {
  const before = checkIn.value
  checkIn.value = loaded
  if (loaded?.due || loaded?.month !== before?.month) outcome.value = undefined
  // Nothing to ask, so the month is done without the user having to do anything.
  if (loaded?.due && !changes.value.length) {
    const finished = await finishPlanCheckIn(loaded.month, [])
    if (finished !== 'outdated' && !disposed) {
      outcome.value = 'unchanged'
      checkIn.value = finished
    }
    return
  }
  await preview()
}

/** Whether a change is part of the plan as it's shown. A bill with no line has to get one first. */
function isTaken(change: PlanChange) {
  return !skipped.value.has(change.id) && (!needsLine(change) || picked.value.has(change.id))
}

function answers(): PlanChangeAnswer[] {
  return changes.value.map((change) =>
    answerTo(change, isTaken(change), isTaken(change) ? picked.value.get(change.id) : undefined),
  )
}

/** The server does the sums, as it does for every other figure of the plan. */
async function preview() {
  const request = ++latestPreview
  if (!checkIn.value?.due) return
  if (!taken.value.length) {
    guiltFree.value = checkIn.value.guilt_free
    return
  }
  try {
    const left = await previewPlanCheckIn(
      checkIn.value.month,
      answers().filter((answer) => answer.accepted),
    )
    if (request === latestPreview) guiltFree.value = left
  } catch {
    // Without the figure the card still says what changed.
    if (request === latestPreview) guiltFree.value = undefined
  }
}

function toggle(change: PlanChange) {
  if (!skipped.value.delete(change.id)) skipped.value.add(change.id)
  void preview()
}

function pick(change: PlanChange, event: Event) {
  const line = checkIn.value?.lines[Number((event.target as HTMLSelectElement).value)]
  if (line) picked.value.set(change.id, { bucket: line.bucket, name: line.name })
  else picked.value.delete(change.id)
  void preview()
}

/** Saves something, and shows what the server says came of it. */
async function save(
  request: () => Promise<PlanCheckIn | 'outdated'>,
  then: () => void,
): Promise<void> {
  if (saving.value) return
  saving.value = true
  error.value = ''
  latestLoad++
  let outdated = false
  try {
    const saved = await request()
    if (disposed) return
    outdated = saved === 'outdated'
    if (saved !== 'outdated') {
      checkIn.value = saved
      then()
    }
  } catch {
    error.value = 'We couldn’t save that. Please try again.'
  } finally {
    saving.value = false
  }
  if (outdated) {
    await load()
    error.value = 'Something changed since this was loaded. Here’s what it is now.'
  }
}

async function finish() {
  const month = checkIn.value!.month
  const changed = taken.value.length > 0
  await save(
    () => finishPlanCheckIn(month, answers()),
    () => {
      outcome.value = changed ? 'set' : 'kept'
      if (changed) emit('changed')
    },
  )
  // The button goes with the card, and the keyboard would otherwise lose its place.
  await nextTick()
  result.value?.focus()
}

async function undo() {
  const month = checkIn.value!.month
  const changed = outcome.value === 'set'
  await save(
    () => undoPlanCheckIn(month),
    () => {
      outcome.value = undefined
      if (changed) emit('changed')
      void preview()
    },
  )
  await nextTick()
  heading.value?.focus()
}

/** Pay that couldn't wait, which is answered by itself. */
async function answerUrgent(change: PlanChange, accepted: boolean) {
  const { month } = checkIn.value!
  await save(
    async () => {
      if ((await answerPlanChanges([answerTo(change, accepted)])) === 'outdated') return 'outdated'
      return (await getPlanCheckIn(month)) ?? 'outdated'
    },
    () => {
      if (accepted) emit('changed')
    },
  )
}

/** What a row says under the name: why it's there, or what skipping it means. */
function detail(change: PlanChange) {
  if (skipped.value.has(change.id)) {
    if (change.type === 'ADD') return 'Left out of your plan'
    return `Stays at ${formatPlanAmount(change.plan_amount ?? 0)}`
  }
  switch (change.type) {
    case 'ADD':
      return change.line ? `New, under ${change.line}` : 'New, not in your plan yet'
    case 'REMOVE':
      return change.ended === 'DISMISSED' ? 'You said it doesn’t repeat' : 'Seems to have stopped'
    default:
      return change.since ? `Since ${sinceMonth(change.since)}` : change.line
  }
}

function sinceMonth(day: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(`${day}T00:00:00`))
}

/** On phones in whole dollars, which leaves room for the name, unless that would hide the change. */
function amountsOf(change: PlanChange): string[] {
  const amounts = (change.type === 'ADD' ? [] : [change.plan_amount ?? 0]).concat(
    change.amount ?? 0,
  )
  const whole = amounts.map(formatWholeDollars)
  return onPhone.value && new Set(whole).size === whole.length
    ? whole
    : amounts.map(formatPlanAmount)
}

const nameOf = (change: PlanChange) => change.name ?? 'Your pay'
</script>

<template>
  <div v-if="urgent.length || changes.length || outcome" class="check-in">
    <section v-if="urgent.length" class="panel urgent" aria-label="Your pay">
      <Message v-if="error && !changes.length" severity="error" size="small">{{ error }}</Message>
      <ul class="rows">
        <ActionRow v-for="change in urgent" :key="change.id" class="urgent-row">
          <template #icon><PayeeIcon category="INCOME" :category-detailed="null" /></template>
          <template #title>{{ changeTitle(change) }}</template>
          {{ changeDetail(change) }}
          <template #actions>
            <Button
              v-if="change.type === 'PAY'"
              label="Update"
              size="small"
              aria-label="Update your pay"
              :disabled="saving"
              @click="answerUrgent(change, true)"
            />
            <Button
              :label="change.type === 'PAY' ? 'Skip' : 'OK'"
              size="small"
              severity="secondary"
              :aria-label="
                change.type === 'PAY' ? 'Leave your pay as it is in your plan' : 'OK, hide this'
              "
              :disabled="saving"
              @click="answerUrgent(change, false)"
            />
          </template>
        </ActionRow>
      </ul>
    </section>

    <section v-if="changes.length" class="panel card" aria-labelledby="check-in-heading">
      <h2 id="check-in-heading" ref="heading" class="card-title" tabindex="-1">
        {{ monthName() }}’s plan is ready
      </h2>
      <p class="summary" role="status">
        {{ whatChanged }}
        <template v-if="guiltFree != null && guiltFree >= 0">
          You’ll have <strong>{{ formatWholeDollars(guiltFree) }}</strong> to spend guilt-free,
          {{ difference }}.
        </template>
        <template v-else-if="guiltFree != null">
          The plan would be <strong>{{ formatWholeDollars(-guiltFree) }}</strong> over your pay.
        </template>
      </p>
      <Message v-if="error" severity="error" size="small">{{ error }}</Message>
      <ul class="rows" :aria-busy="saving">
        <li
          v-for="change in shown"
          :key="`${change.type}:${change.id}`"
          class="row"
          :class="{ skipped: skipped.has(change.id) }"
        >
          <PayeeIcon
            :category="isPay(change) ? 'INCOME' : change.category"
            :category-detailed="change.category_detailed"
          />
          <span class="text">
            <span class="name">{{ nameOf(change) }}</span>
            <span class="detail">{{ detail(change) }}</span>
            <select
              v-if="needsLine(change) && !skipped.has(change.id)"
              class="quiet-select"
              :aria-label="`Where ${nameOf(change)} goes in your plan`"
              @change="pick(change, $event)"
            >
              <option value="" :selected="!picked.has(change.id)">Leave it out</option>
              <optgroup v-for="group in groups" :key="group.title" :label="group.title">
                <option
                  v-for="line in group.lines"
                  :key="line.index"
                  :value="line.index"
                  :selected="
                    picked.get(change.id)?.name === line.name &&
                    picked.get(change.id)?.bucket === line.bucket
                  "
                >
                  {{ line.name }}
                </option>
              </optgroup>
            </select>
          </span>
          <span class="amount">
            <template v-for="(amount, index) in amountsOf(change)" :key="index">
              <template v-if="index">
                <span aria-hidden="true">→</span><span class="visually-hidden">to</span>
              </template>
              {{ amount }}
            </template>
          </span>
          <button
            v-if="!needsLine(change)"
            type="button"
            class="skip hit-area"
            :aria-label="`${skipped.has(change.id) ? 'Undo skipping' : 'Skip'} ${nameOf(change)}`"
            :disabled="saving"
            @click="toggle(change)"
          >
            {{ skipped.has(change.id) ? 'Undo' : 'Skip' }}
          </button>
        </li>
      </ul>
      <Button
        v-if="changes.length > SHOWN"
        :label="showsAll ? 'Show fewer' : `Show all ${changes.length}`"
        class="more"
        size="small"
        severity="secondary"
        text
        :aria-expanded="showsAll"
        @click="showsAll = !showsAll"
      />
      <footer class="foot">
        <Button
          :label="taken.length ? 'Use this plan' : `Keep ${monthName(-1)}’s plan`"
          class="use"
          :loading="saving"
          @click="finish"
        />
        <span v-if="taken.length">{{ monthName(-1) }}’s plan stays until you do.</span>
      </footer>
    </section>

    <div v-else-if="outcome" class="panel result">
      <Check :size="18" :stroke-width="2" aria-hidden="true" />
      <span ref="result" tabindex="-1" role="status">
        <template v-if="outcome === 'set'">
          {{ monthName() }}’s plan is set.
          <template v-if="checkIn?.guilt_free != null && checkIn.guilt_free >= 0">
            <strong>{{ formatWholeDollars(checkIn.guilt_free) }}</strong> to spend guilt-free.
          </template>
        </template>
        <template v-else>
          {{ outcome === 'unchanged' ? 'Nothing changed. ' : '' }}{{ monthName() }}’s plan is the
          same as {{ monthName(-1) }}’s.
        </template>
        <span v-if="error" class="result-error">{{ error }}</span>
      </span>
      <button
        v-if="checkIn?.can_undo"
        type="button"
        class="skip hit-area"
        aria-label="Undo this month’s check-in"
        :disabled="saving"
        @click="undo"
      >
        Undo
      </button>
      <RouterLink v-else-if="error" class="skip hit-area" to="/spending-plan">See plan</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.check-in {
  display: grid;
  flex: none;
  gap: 1.25rem;
}

.urgent {
  padding: 0 1.25rem;
}

.card {
  padding: 1.125rem 1.25rem 1.25rem;
}

.card-title:focus:not(:focus-visible),
.result span:focus:not(:focus-visible) {
  outline: none;
}

.summary {
  margin: 0.25rem 0 0;
  color: var(--app-text-secondary);
  line-height: 1.5;
}

.summary strong,
.result strong {
  color: var(--app-text);
  font-weight: 600;
}

.check-in :deep(.p-message) {
  margin: 0.75rem 0 0;
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.card .rows {
  margin-top: 0.75rem;
}

.row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.5rem;
  padding: 0.625rem 0;
  border-top: 1px solid var(--app-divider);
}

.text {
  display: grid;
  flex: 1;
  justify-items: start;
  gap: 0.125rem;
  min-width: 0;
}

.name {
  font-weight: 500;
  overflow-wrap: anywhere;
}

.detail {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.amount {
  font-weight: 500;
  white-space: nowrap;
}

.skipped .name,
.skipped .amount {
  color: var(--app-text-secondary);
  text-decoration: line-through;
}

.text .quiet-select {
  max-width: 100%;
  margin: 0.25rem 0 0;
  border: 1px solid var(--app-control-border);
  color: var(--app-text);
  font-weight: 500;
}

.skip {
  flex: none;
  min-width: 2.25rem;
  padding: 0.25rem 0;
  color: var(--app-text-secondary);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  text-align: right;
  cursor: pointer;
  background: none;
  border: 0;
}

.skip:hover {
  color: var(--app-text);
}

.more {
  margin: 0 0 0.5rem -0.625rem;
}

.foot {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  padding-top: 0.875rem;
  border-top: 1px solid var(--app-divider);
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.use {
  flex: none;
  white-space: nowrap;
}

.result {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.75rem 1rem;
}

.result > span {
  flex: 1;
}

.result svg {
  flex: none;
  color: var(--app-success);
}

.result-error {
  display: block;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip-path: inset(50%);
}

@media (max-width: 640px) {
  .foot {
    display: grid;
    gap: 0.625rem;
    text-align: center;
  }

  .use {
    width: 100%;
    min-height: var(--app-touch-target);
  }

  .urgent-row {
    flex-wrap: wrap;
  }
}
</style>
