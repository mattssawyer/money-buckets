import type { PlaidTransaction, SpendingByBucket, TransactionType } from '../api/PlaidService'
import { categoryLabel, transactionLabel, yourAmount } from '../api/plaidLabels'
import { roundCents } from './money'
import { lineAmount, type BucketId, type PlanItemDraft } from './plan'
import type { SavedPlan } from './savedPlan'

export type PlanPart = BucketId | 'guiltFree'

/** The plan's parts in the order spending is shown everywhere. */
export const PLAN_PARTS: readonly PlanPart[] = ['fixedCosts', 'guiltFree', 'savings', 'investments']

/** What the server calls each part's spending. */
export const PART_BUCKETS = {
  fixedCosts: 'FIXED_COSTS',
  guiltFree: 'GUILT_FREE',
  savings: 'SAVINGS',
  investments: 'INVESTMENTS',
} as const satisfies Record<PlanPart, TransactionType>

export interface Charge {
  id: string
  payee: string
  date: string
  /** The user's part of it. */
  amount: number
}

export interface LineProgress {
  key: string
  name: string
  /** Null for spending the plan has no line for, and for guilt-free spending. */
  planned: number | null
  spent: number
  /** NONE: nothing yet. DONE: the planned amount, to the dollar. UNPLANNED: no amount to measure against. */
  state: 'NONE' | 'PARTLY' | 'DONE' | 'OVER' | 'UNPLANNED'
  items: PlanItemDraft[]
  /** This month's charges on the line, newest first. */
  charges: Charge[]
  fromPaycheck: boolean
  percentOfGross: number | null
  /** The miscellaneous buffer, which only has a planned amount. */
  buffer: boolean
}

export interface PartProgress {
  /** Null while take-home pay is missing, for guilt-free spending. */
  planned: number | null
  spent: number
  /** Below zero past the plan. */
  left: number | null
  lines: LineProgress[]
}

/**
 * How far along one part of the plan is this month: what's planned, what's gone out, and the same
 * for each of its lines. Every charge in the bucket is on exactly one line, so the lines always add
 * up to what the part has spent. Without spending, everything is as if nothing had gone out.
 */
export function partProgress(
  saved: SavedPlan,
  spending: SpendingByBucket | undefined,
  part: PlanPart,
): PartProgress {
  const bucket = spending?.buckets.find((entry) => entry.bucket === PART_BUCKETS[part])
  if (part === 'guiltFree') {
    const planned = saved.evaluation.guiltFree.amount
    const spent = bucket?.amount ?? 0
    return {
      planned,
      spent,
      left: planned === null ? null : roundCents(planned - spent),
      lines: (bucket?.categories ?? []).map((category) =>
        progress({
          key: category.category,
          name: categoryLabel(category.category),
          charges: category.transactions,
        }),
      ),
    }
  }

  const waiting = new Map<string | null, PlaidTransaction[]>()
  for (const transaction of (bucket?.categories ?? []).flatMap((entry) => entry.transactions)) {
    const line = transaction.plan_line
    waiting.set(line, [...(waiting.get(line) ?? []), transaction])
  }
  const lines = saved.plan[part].flatMap((line, index) => {
    const planned = lineAmount(line)
    // A line left blank isn't part of the plan. If something went out on it, it's listed below.
    if (planned === null) return []
    const charges = waiting.get(line.name) ?? []
    waiting.delete(line.name)
    return progress({
      key: `line-${index}`,
      name: line.name || 'Untitled',
      planned,
      charges,
      items: line.items,
      fromPaycheck: line.fromPaycheck,
      percentOfGross: line.percentOfGross ?? null,
    })
  })
  for (const [name, charges] of waiting) {
    if (name !== null) lines.push(progress({ key: `other-${name}`, name, charges }))
  }
  const unplaced = waiting.get(null)
  if (unplaced) {
    lines.push(progress({ key: 'other', name: 'Everything else', charges: unplaced }))
  }
  if (part === 'fixedCosts' && saved.evaluation.buffer > 0) {
    lines.push(
      progress({
        key: 'buffer',
        name: `Miscellaneous buffer (${saved.bufferPercent}%)`,
        planned: saved.evaluation.buffer,
        charges: [],
        buffer: true,
      }),
    )
  }

  const planned = saved.evaluation.buckets[part].amount
  // Taken from the paycheck, so it never shows up at the bank, but it has been put in.
  const fromPaycheck = part === 'investments' ? saved.evaluation.fromPaycheck : 0
  const spent = roundCents((bucket?.amount ?? 0) + fromPaycheck)
  return { planned, spent, left: roundCents(planned - spent), lines }
}

/** What's left of the month's take-home pay, below zero once more has gone out than came in. */
export function planLeft(saved: SavedPlan, spending: SpendingByBucket): number | null {
  return saved.takeHome === null ? null : roundCents(saved.takeHome - spending.total)
}

/** Days after today until the month ends. */
export function daysLeftInMonth(today: Date): number {
  return new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() - today.getDate()
}

function progress(line: {
  key: string
  name: string
  planned?: number
  charges: PlaidTransaction[]
  items?: PlanItemDraft[]
  fromPaycheck?: boolean
  percentOfGross?: number | null
  buffer?: boolean
}): LineProgress {
  const planned = line.planned ?? null
  const charges = line.charges
    .map((transaction) => ({
      id: transaction.transaction_id,
      payee: transactionLabel(transaction),
      date: transaction.date,
      amount: yourAmount(transaction),
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const spent = roundCents(
    charges.reduce((sum, charge) => sum + charge.amount, 0) +
      (line.fromPaycheck ? (planned ?? 0) : 0),
  )
  return {
    key: line.key,
    name: line.name,
    planned,
    spent,
    state: stateOf(planned, spent, charges.length > 0),
    items: line.items ?? [],
    charges,
    fromPaycheck: line.fromPaycheck ?? false,
    percentOfGross: line.percentOfGross ?? null,
    buffer: line.buffer ?? false,
  }
}

function stateOf(planned: number | null, spent: number, charged: boolean): LineProgress['state'] {
  if (planned === null) return 'UNPLANNED'
  if (!charged && spent === 0) return 'NONE'
  // Compared as they read, in whole dollars, so a few cents off isn't "$0 over".
  if (Math.round(spent) === Math.round(planned)) return 'DONE'
  return spent > planned ? 'OVER' : 'PARTLY'
}
