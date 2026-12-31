import type { BalanceHistory, BalancePoint } from '../api/InvestmentsService'
import type { PlaidAccount } from '../api/PlaidService'
import { countsInBalance, yourPart } from './useSelectedAccount'

/** How far back Home's balance trend looks. */
export const TREND_DAYS = 61
/** Phones show less of it, so the dots stay big enough to see. */
export const PHONE_TREND_DAYS = 33
/** Fewer days than this and an ordinary bill would look like a crash, so there's no trend yet. */
const FEWEST_DAYS = 14

/**
 * The user's balance across these accounts day by day, ending on the balance Home shows, or null
 * when there's too little history to mean anything. It starts once every account has a balance:
 * otherwise linking one would look like money arriving.
 */
export function balanceTrend(
  accounts: readonly PlaidAccount[],
  history: Pick<BalanceHistory, 'accounts'>,
  balance: number | null,
): BalancePoint[] | null {
  const counted = accounts.filter(countsInBalance)
  if (balance == null || !counted.length) return null

  const daily = counted.map((account) => {
    const points = history.accounts.find((entry) => entry.account_id === account.account_id)?.points
    return new Map(points?.map((point) => [point.date, yourPart(account, point.value)]))
  })
  const trend = [...daily[0]!.keys()].sort().flatMap((date) => {
    const values = daily.map((days) => days.get(date))
    if (values.some((value) => value === undefined)) return []
    const total = values.reduce<number>((sum, value) => sum + value!, 0)
    return [{ date, value: Math.round(total * 100) / 100 }]
  })
  if (trend.length < FEWEST_DAYS) return null
  // Snapshots are daily, so the figure above the line can be newer than the last one.
  trend[trend.length - 1]!.value = balance
  return trend
}
