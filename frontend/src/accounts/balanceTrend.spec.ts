import { describe, expect, it, vi } from 'vitest'
import type { PlaidAccount } from '../api/PlaidService'
import { balanceTrend, trendChange } from './balanceTrend'

vi.mock('../api/PlaidService', () => ({ getAccounts: vi.fn<() => void>() }))

function account(id: string, over: Partial<PlaidAccount> = {}): PlaidAccount {
  return {
    account_id: id,
    balances: { current: 100, available: 100, iso_currency_code: 'USD', limit: null },
    mask: null,
    name: id,
    official_name: null,
    subtype: null,
    type: 'depository',
    trackable: true,
    tracks_spending: true,
    counts_in_net_worth: true,
    share_percent: 100,
    ...over,
  }
}

/** The same balance every day from `first` through September 20. */
function series(account_id: string, value: number, first = 1) {
  const points = Array.from({ length: 21 - first }, (_, index) => ({
    date: `2026-09-${String(first + index).padStart(2, '0')}`,
    value,
  }))
  return { account_id, points }
}

describe('balanceTrend', () => {
  it('takes away what is owed on cards and counts shared accounts at the user’s share', () => {
    const accounts = [
      account('checking'),
      account('card', { type: 'credit' }),
      account('joint', { share_percent: 50 }),
    ]
    const history = {
      accounts: [series('checking', 1000), series('card', 300), series('joint', 80)],
    }

    const trend = balanceTrend(accounts, history, 740)!
    expect(trend).toHaveLength(20)
    expect(trend[0]).toEqual({ date: '2026-09-01', value: 740 })
  })

  it('ends on the balance shown, which can be newer than the last snapshot', () => {
    const trend = balanceTrend([account('a')], { accounts: [series('a', 100)] }, 125)!
    expect(trend[trend.length - 1]!.value).toBe(125)
    expect(trend[trend.length - 2]!.value).toBe(100)
  })

  it('keeps the days before a new account, which counts from its first balance', () => {
    const card = account('Visa', { type: 'credit' })
    const history = { accounts: [series('a', 1000), series('Visa', 300, 20)] }
    const trend = balanceTrend([account('a'), card], history, 700)!

    expect(trend).toHaveLength(20)
    expect(trend[18]).toEqual({ date: '2026-09-19', value: 1000 })
    expect(trend[19]).toEqual({
      date: '2026-09-20',
      value: 700,
      joined: -300,
      events: ['Visa added'],
    })
  })

  it('counts an account linked today before its first snapshot', () => {
    const accounts = [account('a'), account('b')]
    const trend = balanceTrend(accounts, { accounts: [series('a', 100)] }, 200)!

    expect(trend[18]!.value).toBe(100)
    expect(trend[19]).toMatchObject({ value: 200, joined: 100, events: ['b added'] })
  })

  it('skips days an account it already had went missing', () => {
    const gap = series('b', 50)
    gap.points.splice(9, 2)
    const trend = balanceTrend(
      [account('a'), account('b')],
      { accounts: [series('a', 100), gap] },
      150,
    )!

    expect(trend).toHaveLength(18)
    expect(trend.every((day) => day.value === 150 && !day.joined)).toBe(true)
  })

  it('has nothing to show with under two weeks of days', () => {
    const history = { accounts: [series('a', 100, 8), series('b', 5000, 12)] }
    expect(balanceTrend([account('a'), account('b')], history, 5100)).toBeNull()
  })

  it('leaves out accounts the balance leaves out, such as ones not in US dollars', () => {
    const euros = account('eur', {
      balances: { current: 9, available: 9, iso_currency_code: 'EUR', limit: null },
    })
    const history = { accounts: [series('a', 100), series('eur', 9)] }
    expect(balanceTrend([account('a'), euros], history, 100)![0]!.value).toBe(100)
  })
})

describe('trendChange', () => {
  it('leaves out what a new account brought, but not what it does after', () => {
    const days = [
      { date: '2026-09-01', value: 1000 },
      { date: '2026-09-02', value: 700, joined: -300 },
      { date: '2026-09-03', value: 650 },
    ]
    expect(trendChange(days)).toBe(-50)
    // Linked on or before the first day, it's part of where the days start.
    expect(trendChange(days.slice(1))).toBe(-50)
    expect(trendChange(days.slice(2))).toBeNull()
  })
})
