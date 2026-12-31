import { describe, expect, it, vi } from 'vitest'
import type { PlaidAccount } from '../api/PlaidService'
import { balanceTrend } from './balanceTrend'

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

  it('starts when the newest account does, so linking one isn’t money arriving', () => {
    const history = { accounts: [series('a', 100), series('b', 5000, 5)] }
    const trend = balanceTrend([account('a'), account('b')], history, 5100)!
    expect(trend[0]).toEqual({ date: '2026-09-05', value: 5100 })
  })

  it('has nothing to show with under two weeks of days in common', () => {
    const history = { accounts: [series('a', 100), series('b', 5000, 8)] }
    expect(balanceTrend([account('a'), account('b')], history, 5100)).toBeNull()
  })

  it('has nothing to show when an account in the balance has no history', () => {
    const accounts = [account('a'), account('b')]
    expect(balanceTrend(accounts, { accounts: [series('a', 100)] }, 200)).toBeNull()
  })

  it('leaves out accounts the balance leaves out, such as ones not in US dollars', () => {
    const euros = account('eur', {
      balances: { current: 9, available: 9, iso_currency_code: 'EUR', limit: null },
    })
    const history = { accounts: [series('a', 100), series('eur', 9)] }
    expect(balanceTrend([account('a'), euros], history, 100)![0]!.value).toBe(100)
  })
})
