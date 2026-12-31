<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import AppDialog from './AppDialog.vue'
import Message from 'primevue/message'
import {
  answerRecurringCandidate,
  undoRecurringAnswer,
  type PayeeRef,
  type RecurringStream,
} from '../api/PlaidService'
import { FREQUENCIES, frequencyLabel, recurringLabel, formatStreamAmount } from '../api/plaidLabels'
import InfoTip from './InfoTip.vue'

const visible = defineModel<boolean>('visible', { required: true })
const props = defineProps<{ stream?: RecurringStream }>()
const emit = defineEmits<{
  /** The payee's answer changed, so what's on screen should load again. */
  changed: []
}>()

const frequency = ref('')
const saving = ref(false)
const error = ref('')

const name = computed(() => (props.stream ? recurringLabel(props.stream) : ''))
const isPay = computed(() => props.stream?.kind === 'PAYCHECK')
const frequencyNote = computed(() => {
  const source = props.stream?.frequency_set
    ? 'You’ve set this yourself.'
    : `Worked out from when ${name.value} has been paid.`
  return `${source} Your spending plan uses it to turn the amount into a monthly one.`
})
const payee = computed<PayeeRef | undefined>(() =>
  props.stream?.kind && props.stream.merchant_key
    ? { kind: props.stream.kind, merchant_key: props.stream.merchant_key }
    : undefined,
)
const unsaved = computed(
  () =>
    !!payee.value &&
    props.stream?.status !== 'DISMISSED' &&
    frequency.value !== (props.stream?.frequency ?? ''),
)
const frequencies = computed(() => {
  const current = props.stream?.frequency
  // Keep whatever Plaid said on the list, even a frequency the user can't pick, like unknown.
  return current && !FREQUENCIES.includes(current) ? [current, ...FREQUENCIES] : FREQUENCIES
})

// Starts from the payee each time the editor opens, so a pick left unsaved last time is gone.
watch(
  [() => props.stream, visible],
  ([stream, open]) => {
    if (!open) return
    frequency.value = stream?.frequency ?? ''
    error.value = ''
  },
  { immediate: true },
)

/** Says whether the payee repeats; a no also forgets any frequency the user set. */
async function answer(repeats: boolean) {
  const target = payee.value
  if (target) await run(() => answerRecurringCandidate(target, repeats))
}

async function undo() {
  const target = payee.value
  if (target) await run(() => undoRecurringAnswer(target))
}

/** Setting how often a payee is paid says it repeats, too. */
async function saveFrequency() {
  const target = payee.value
  if (target) await run(() => answerRecurringCandidate(target, true, frequency.value))
}

/**
 * Hands the schedule back to Plaid or the charge dates. One of Plaid's streams needs no answer
 * for that; a payee the user confirmed keeps its yes.
 */
async function automaticFrequency() {
  const target = payee.value
  if (!target) return
  await run(() =>
    props.stream?.status === 'DETECTED'
      ? undoRecurringAnswer(target)
      : answerRecurringCandidate(target, true),
  )
}

async function run(change: () => Promise<void>) {
  saving.value = true
  error.value = ''
  try {
    await change()
    emit('changed')
    visible.value = false
  } catch {
    error.value = 'We couldn’t save that. Please try again.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppDialog
    v-model:visible="visible"
    :unsaved="unsaved"
    class="bottom-sheet"
    aria-labelledby="recurring-editor-title"
    :style="{ width: 'min(26rem, calc(100vw - 2rem))' }"
  >
    <template #header>
      <div v-if="stream" class="editor-heading">
        <!-- Opening focuses the title rather than ringing the close button. -->
        <h2 id="recurring-editor-title" class="editor-title" tabindex="-1" autofocus>{{ name }}</h2>
        <p class="editor-subtitle">
          {{ formatStreamAmount(stream) }} · {{ frequencyLabel(stream.frequency) }}
        </p>
      </div>
    </template>

    <div v-if="stream" class="editor">
      <p v-if="!payee" class="hint">
        Plaid didn’t say who this is paid to, so it can’t be changed here.
      </p>

      <template v-else>
        <section class="editor-section" aria-labelledby="recurring-editor-repeats">
          <h3 id="recurring-editor-repeats" class="section-title">
            {{ isPay ? 'Is this your pay?' : 'Does this repeat?' }}
          </h3>
          <template v-if="stream.status === 'DISMISSED'">
            <div class="actions">
              <Button
                label="Undo"
                size="small"
                severity="secondary"
                :disabled="saving"
                @click="undo"
              />
            </div>
          </template>
          <template v-else-if="stream.status === 'SUGGESTED'">
            <div class="actions">
              <Button
                :label="isPay ? 'Yes, it’s my pay' : 'This repeats'"
                size="small"
                severity="secondary"
                :disabled="saving"
                @click="answer(true)"
              />
              <Button
                :label="isPay ? 'No' : 'It doesn’t'"
                size="small"
                severity="secondary"
                text
                :disabled="saving"
                @click="answer(false)"
              />
            </div>
          </template>
          <template v-else>
            <div class="actions">
              <Button
                :label="isPay ? 'It’s not my pay' : 'It doesn’t repeat'"
                size="small"
                severity="secondary"
                :disabled="saving"
                @click="answer(false)"
              />
              <Button
                v-if="stream.status === 'CONFIRMED'"
                label="Undo"
                size="small"
                severity="secondary"
                text
                :disabled="saving"
                @click="undo"
              />
            </div>
          </template>
        </section>

        <section
          v-if="stream.status !== 'DISMISSED'"
          class="editor-section"
          aria-labelledby="recurring-editor-frequency"
        >
          <div class="section-heading">
            <h3 id="recurring-editor-frequency" class="section-title">How often</h3>
            <InfoTip label="About how often" :text="frequencyNote" />
          </div>
          <label class="field">
            <span class="field-label">Frequency</span>
            <select
              v-model="frequency"
              class="field-select"
              :disabled="saving"
              aria-label="Frequency"
            >
              <option
                v-for="option in frequencies"
                :key="option"
                :value="option"
                :disabled="!FREQUENCIES.includes(option)"
              >
                {{ frequencyLabel(option) }}
              </option>
            </select>
          </label>
          <div class="actions">
            <Button
              label="Save"
              class="save-button"
              size="small"
              :loading="saving"
              :disabled="saving || frequency === stream.frequency"
              @click="saveFrequency"
            />
            <Button
              v-if="stream.frequency_set"
              label="Go back to automatic"
              size="small"
              severity="secondary"
              text
              :disabled="saving"
              @click="automaticFrequency"
            />
          </div>
        </section>
      </template>

      <Message v-if="error" severity="error">{{ error }}</Message>
    </div>
  </AppDialog>
</template>

<style scoped>
.editor-heading {
  display: grid;
  gap: 0.25rem;
  min-width: 0;
}

.editor-title {
  margin: 0;
  overflow: hidden;
  font-size: var(--text-lg);
  font-weight: 600;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor-title:focus {
  outline: none;
}

.editor-subtitle {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.editor {
  display: grid;
  gap: 1.25rem;
}

.editor-section {
  display: grid;
  gap: 0.625rem;
}

.editor-section + .editor-section {
  padding-top: 1.25rem;
  border-top: 1px solid var(--app-divider);
}

.section-heading {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.section-title {
  margin: 0;
  color: var(--app-text);
  font-size: var(--text-base);
  font-weight: 550;
}

.field {
  display: grid;
  gap: 0.25rem;
}

.field-label {
  color: var(--app-text-secondary);
  font-size: var(--text-xs);
  font-weight: 500;
}

.field-select {
  width: 100%;
  appearance: none;
  padding: 0.5rem 1.75rem 0.5rem 0.625rem;
  color: var(--app-text);
  background-color: var(--app-surface);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23666666' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.75' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-position: right 0.5rem center;
  background-repeat: no-repeat;
  border: 1px solid var(--app-control-border);
  border-radius: var(--app-radius-chip);
  font: inherit;
  font-size: var(--text-base);
}

.hint {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  line-height: 1.5;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

@media (max-width: 640px) {
  .save-button {
    flex: 1;
    min-height: var(--app-touch-target);
  }
}
</style>
