import type { BalancePoint } from '../api/InvestmentsService'
import type { PlaidAccount, RecurringStream } from '../api/PlaidService'
import { recurringLabel } from '../api/plaidLabels'

/** How far ahead Home looks: far enough to reach the next paycheck for most people. */
export const DAYS_AHEAD = 14
/** A payment this many days late has probably just not posted yet; any later and it's skipped. */
const LATE_DAYS = 3
/** Only these come round more than once in the days ahead. */
const REPEATS_EVERY: Record<string, number> = { WEEKLY: 7, BIWEEKLY: 14 }

export interface ComingDay extends BalancePoint {
  /** Who is paid, or pays, that day. */
  events: string[]
  payday: boolean
}

/**
 * The balance at the end of each of the next days, counting only the recurring bills and pay
 * among these streams. `today` and the dates it returns are YYYY-MM-DD.
 */
export function comingDays(
  balance: number,
  accounts: readonly PlaidAccount[],
  streams: readonly RecurringStream[],
  today: string,
): ComingDay[] {
  const counted = streams.filter((stream) => movesBalance(stream, accounts))
  const moves = new Map<string, RecurringStream[]>()
  for (const stream of counted) {
    for (const date of datesAhead(stream, today)) {
      moves.set(date, [...(moves.get(date) ?? []), stream])
    }
  }
  let value = balance
  return Array.from({ length: DAYS_AHEAD }, (_, index) => {
    const date = addDays(today, index + 1)
    const due = moves.get(date) ?? []
    for (const stream of due) value -= (stream.amount * stream.share_percent) / 100
    return {
      date,
      value: Math.round(value * 100) / 100,
      events: due.map(recurringLabel),
      payday: due.some(isPay),
    }
  })
}

/** What's left once every known bill before the next payday is paid, or by the last day shown. */
export function leftUntilPay(balance: number, coming: readonly ComingDay[]) {
  const pay = coming.findIndex((day) => day.payday)
  const before = pay < 0 ? coming[coming.length - 1] : coming[pay - 1]
  return {
    left: before?.value ?? balance,
    payday: pay < 0 ? null : coming[pay]!.date,
    hasBills: coming.slice(0, pay < 0 ? undefined : pay).some((day) => day.events.length > 0),
  }
}

/** The latest day the user was paid, as far as their recurring pay says. */
export function lastPayday(streams: readonly RecurringStream[]): string | null {
  const dates = streams.filter(isPay).flatMap((stream) => stream.last_date ?? [])
  return dates.sort().pop() ?? null
}

/** Money coming in that isn't pay, such as a transfer or a refund, doesn't make a payday. */
function isPay(stream: RecurringStream) {
  return stream.amount < 0 && stream.category === 'INCOME'
}

function movesBalance(stream: RecurringStream, accounts: readonly PlaidAccount[]) {
  // The balance can leave accounts out, such as shared ones, and is only in US dollars.
  if (!accounts.some((account) => account.account_id === stream.account_id)) return false
  if (stream.iso_currency_code !== null && stream.iso_currency_code !== 'USD') return false
  // Paying a card moves money between accounts when what's owed on it is already taken off.
  const countsCards = accounts.some((account) => account.type === 'credit')
  return !(countsCards && stream.category_detailed === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT')
}

function datesAhead(stream: RecurringStream, today: string): string[] {
  if (!stream.next_date) return []
  const every = REPEATS_EVERY[stream.frequency]
  const last = addDays(today, DAYS_AHEAD)
  const dates: string[] = []
  let date = stream.next_date
  if (date <= today) {
    // Due today or a little late, so expected tomorrow.
    if (date >= addDays(today, -LATE_DAYS)) dates.push(addDays(today, 1))
    if (!every) return dates
    while (date <= today) date = addDays(date, every)
    if (dates.includes(date)) date = addDays(date, every)
  }
  while (date <= last) {
    dates.push(date)
    if (!every) break
    date = addDays(date, every)
  }
  return dates
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10)
}
