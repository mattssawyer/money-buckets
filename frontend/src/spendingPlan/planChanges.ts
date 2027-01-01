import { onScopeDispose, readonly, ref } from 'vue'
import {
  answerPlanChanges,
  getPlanChanges,
  undoPlanChange,
  type PlanChange,
  type PlanChangeAnswer,
  type PlanChangesResponse,
  type PlanLineName,
} from '../api/SpendingPlanService'
import { formatDay } from '../investments/history'
import { formatPlanAmount } from './money'

/**
 * How the saved plan compares to the recurring payments, and the answers to its suggested
 * changes. `changes` is undefined until loaded and null without a plan; what's there stays when
 * a later load fails.
 */
export function usePlanChanges() {
  const changes = ref<PlanChangesResponse | null>()
  const failed = ref(false)
  // Only the newest answer from the server counts, whether it came from a load or a change.
  let latest = 0
  onScopeDispose(() => latest++)

  async function load(): Promise<void> {
    const request = ++latest
    try {
      const loaded = await getPlanChanges()
      if (request !== latest) return
      changes.value = loaded
      failed.value = false
    } catch {
      if (request === latest) failed.value = true
    }
  }

  /** False when a change was out of date, with nothing saved and the current changes loaded. */
  async function answer(answers: PlanChangeAnswer[]): Promise<boolean> {
    const request = ++latest
    const saved = await answerPlanChanges(answers)
    if (saved === 'outdated') {
      await load()
      return false
    }
    if (request === latest) show(saved)
    return true
  }

  async function undo(id: string, added: boolean): Promise<void> {
    const request = ++latest
    const saved = await undoPlanChange(id, added)
    if (request === latest) show(saved)
  }

  function show(saved: PlanChangesResponse) {
    changes.value = saved
    failed.value = false
  }

  return { changes: readonly(changes), failed: readonly(failed), load, answer, undo }
}

/** The answer to a change as the user sees it. `line` is where they put a bill that has none. */
export function answerTo(
  change: PlanChange,
  accepted: boolean,
  line?: PlanLineName,
): PlanChangeAnswer {
  return {
    id: change.id,
    type: change.type,
    accepted,
    amount: change.amount,
    ...(line && { bucket: line.bucket, line: line.name }),
  }
}

/** Whether accepting a change needs the user to choose a line first. */
export function needsLine(change: PlanChange): boolean {
  return change.type === 'ADD' && !change.line
}

const monthly = (amount: number | null) => `${formatPlanAmount(amount ?? 0)} a month`

/** "Netflix went up to $19.99 a month" */
export function changeTitle(change: PlanChange): string {
  switch (change.type) {
    case 'ADD':
      return `${change.name} isn’t in your plan`
    case 'AMOUNT':
      return `${change.name} went ${direction(change)} to ${monthly(change.amount)}`
    case 'REMOVE':
      if (change.ended === 'NOT_COUNTED') return `${change.name} isn’t counted`
      return change.ended === 'DISMISSED'
        ? `You said ${change.name} doesn’t repeat`
        : `${change.name} seems to have stopped`
    case 'PAY':
      return change.plan_amount == null
        ? `Your pay comes to ${monthly(change.amount)}`
        : `Your pay went ${direction(change)} to ${monthly(change.amount)}`
    case 'PAY_STOPPED':
      return 'Your pay seems to have stopped'
  }
}

/** "Your plan has $17.99 under Subscriptions" */
export function changeDetail(change: PlanChange): string {
  const planned = formatPlanAmount(change.plan_amount ?? 0)
  switch (change.type) {
    case 'ADD':
      return addDetail(change)
    case 'AMOUNT':
      return `Your plan has ${planned} under ${change.line}`
    case 'REMOVE':
      return `Your plan still has ${planned} under ${change.line}`
    case 'PAY':
      return change.plan_amount == null
        ? 'Your plan doesn’t have your pay yet'
        : `Your plan has ${planned}`
    case 'PAY_STOPPED':
      return `${change.since ? `It last came ${formatDay(change.since)}. ` : ''}Your plan still counts on ${planned} a month`
  }
}

/** Why a bill would come off the plan. */
export function endedReason(change: PlanChange): string {
  if (change.ended === 'NOT_COUNTED') return 'Its payments aren’t counted'
  return change.ended === 'DISMISSED' ? 'You said it doesn’t repeat' : 'Seems to have stopped'
}

/** The same in a few words, for a phone: the name over "$17.99 → $19.99". */
export function changeBrief(change: PlanChange): { title: string; detail: string } {
  const now = formatPlanAmount(change.amount ?? 0)
  const planned = formatPlanAmount(change.plan_amount ?? 0)
  const title = change.name ?? 'Your pay'
  switch (change.type) {
    case 'ADD':
      // Without a line there's a menu beside it that says it isn't on one.
      return { title, detail: change.line ? `Not in your plan · ${now}` : monthly(change.amount) }
    case 'REMOVE':
      return { title, detail: endedReason(change) }
    default:
      return {
        title,
        detail: change.plan_amount == null ? `Not in your plan · ${now}` : `${planned} → ${now}`,
      }
  }
}

function addDetail(change: PlanChange): string {
  const amount = monthly(change.amount)
  if (!change.line) return amount
  if (change.line_amount == null) return `${amount}, for ${change.line}`
  const lineAmount = formatPlanAmount(change.line_amount)
  return (change.amount ?? 0) <= change.line_amount
    ? `${amount}, out of the ${lineAmount} you have for ${change.line}`
    : `${amount}. You have ${lineAmount} for ${change.line}`
}

function direction(change: PlanChange) {
  return (change.amount ?? 0) < (change.plan_amount ?? 0) ? 'down' : 'up'
}
