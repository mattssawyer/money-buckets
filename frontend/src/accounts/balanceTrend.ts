import type { BalanceHistory, BalancePoint } from '../api/InvestmentsService'
import type { PlaidAccount } from '../api/PlaidService'
import { countsInBalance, yourPart } from './useSelectedAccount'

/** How far back Home's balance trend looks. */
export const TREND_DAYS = 61
/** Phones show less of it, so the dots stay big enough to see. */
export const PHONE_TREND_DAYS = 33
/** Fewer days than this and an ordinary bill would look like a crash, so there's no trend yet. */
const FEWEST_DAYS = 14

/** One day of the balance. */
export interface TrendDay extends BalancePoint {
  /** What accounts new that day brought with them, which isn't money the user made or spent. */
  joined?: number
  /** Said when the day is pointed at, such as the accounts added on it. */
  events?: string[]
}

/**
 * The user's balance across these accounts day by day, ending on the balance Home shows, or null
 * when there's too little history to mean anything. Each account counts from its first balance, so
 * linking one leaves the days before it as they were.
 */
export function balanceTrend(
  accounts: readonly PlaidAccount[],
  history: Pick<BalanceHistory, 'accounts'>,
  balance: number | null,
): TrendDay[] | null {
  const counted = accounts.filter(countsInBalance)
  if (balance == null || !counted.length) return null

  const daily = counted.map((account) => {
    const points = history.accounts.find((entry) => entry.account_id === account.account_id)?.points
    const days = new Map(points?.map((point) => [point.date, yourPart(account, point.value)]))
    return { account, days, first: [...days.keys()].sort()[0] }
  })
  const dates = [...new Set(daily.flatMap(({ days }) => [...days.keys()]))].sort()
  if (dates.length < FEWEST_DAYS) return null
  const today = dates[dates.length - 1]!

  const trend = dates.flatMap((date, index): TrendDay[] => {
    let total = 0
    const added: { name: string; value: number }[] = []
    for (const { account, days, first = today } of daily) {
      if (date < first) continue
      // Linked, but without a snapshot yet, it's in today's balance all the same.
      const value = days.get(date) ?? (days.size ? undefined : currentPart(account))
      // Its bank stopped reporting it for a while, so what the user had then isn't known.
      if (value === undefined) return []
      total += value
      if (index > 0 && date === first) added.push({ name: account.name, value })
    }
    const day: TrendDay = { date, value: cents(total) }
    if (added.length) {
      day.joined = cents(added.reduce((sum, { value }) => sum + value, 0))
      day.events = added.map(({ name }) => `${name} added`)
    }
    return [day]
  })
  if (trend.length < FEWEST_DAYS) return null
  // Snapshots are daily, so the figure above the line can be newer than the last one.
  trend[trend.length - 1]!.value = balance
  return trend
}

/**
 * How much the balance moved over these days, or null with fewer than two. What a new account
 * brought with it is left out, so linking one doesn't look like money coming or going.
 */
export function trendChange(days: readonly TrendDay[]): number | null {
  if (days.length < 2) return null
  const joined = days.slice(1).reduce((sum, day) => sum + (day.joined ?? 0), 0)
  return cents(days[days.length - 1]!.value - days[0]!.value - joined)
}

function currentPart(account: PlaidAccount) {
  return yourPart(account, account.balances.current ?? 0)
}

function cents(amount: number) {
  return Math.round(amount * 100) / 100
}
