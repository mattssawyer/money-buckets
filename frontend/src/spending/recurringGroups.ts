import type { RecurringStream } from '../api/PlaidService'
import { yourAmount } from '../api/plaidLabels'

/** What the recurring payments are listed under, in order. */
export type RecurringGroupId = 'bills' | 'subscriptions' | 'setAside' | 'pay'

export interface RecurringGroup {
  id: RecurringGroupId
  title: string
  /** Soonest first. */
  streams: RecurringStream[]
  /** What they come to in a month at the user's share, or null without any in US dollars. */
  monthly: number | null
}

const TITLES: [RecurringGroupId, string][] = [
  ['bills', 'Bills'],
  ['subscriptions', 'Subscriptions'],
  ['setAside', 'Savings and investments'],
  ['pay', 'Pay'],
]

/** How many of each payment fall in a month, the same as the server's plan suggestions. */
const PER_MONTH: Record<string, number> = {
  WEEKLY: 52 / 12,
  BIWEEKLY: 26 / 12,
  SEMI_MONTHLY: 2,
  MONTHLY: 1,
  QUARTERLY: 1 / 3,
  SEMI_ANNUALLY: 1 / 6,
  ANNUALLY: 1 / 12,
}

function groupOf(stream: RecurringStream): RecurringGroupId {
  if (stream.is_inflow) return 'pay'
  if (stream.plan_bucket === 'SAVINGS' || stream.plan_bucket === 'INVESTMENTS') return 'setAside'
  if (stream.plan_line) return stream.plan_line === 'Subscriptions' ? 'subscriptions' : 'bills'
  return stream.category === 'ENTERTAINMENT' ? 'subscriptions' : 'bills'
}

/** Recurring payments sorted into what they're for, leaving out kinds there are none of. */
export function recurringGroups(streams: RecurringStream[]): RecurringGroup[] {
  return TITLES.map(([id, title]) => {
    const own = streams.filter((stream) => groupOf(stream) === id).sort(bySoonest)
    return { id, title, streams: own, monthly: monthlyTotal(own) }
  }).filter((group) => group.streams.length)
}

function monthlyTotal(streams: RecurringStream[]): number | null {
  // Amounts in different currencies can't be added.
  const counted = streams.filter(isInDollars)
  if (!counted.length) return null
  return counted.reduce((sum, stream) => sum + monthlyAmount(stream), 0)
}

/** Plaid doesn't always say the currency. Those are shown as dollars, so they count as dollars. */
export function isInDollars(stream: RecurringStream): boolean {
  return (stream.iso_currency_code ?? 'USD') === 'USD'
}

/** What a payment comes to in a month at the user's share. */
export function monthlyAmount(stream: RecurringStream): number {
  return Math.abs(yourAmount(stream)) * (PER_MONTH[stream.frequency] ?? 1)
}

function bySoonest(a: RecurringStream, b: RecurringStream) {
  return (a.next_date ?? '9999').localeCompare(b.next_date ?? '9999')
}
