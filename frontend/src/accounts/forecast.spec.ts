import { describe, expect, it } from 'vitest'
import type { PlaidAccount, RecurringStream } from '../api/PlaidService'
import { DAYS_AHEAD, comingDays, lastPayday, leftUntilPay } from './forecast'

const TODAY = '2026-12-30'

const checking: PlaidAccount = {
  account_id: 'checking',
  balances: { current: 1000, available: 1000, iso_currency_code: 'USD', limit: null },
  mask: '1234',
  name: 'Checking',
  official_name: null,
  subtype: 'checking',
  type: 'depository',
  trackable: true,
  tracks_spending: true,
  counts_in_net_worth: true,
  share_percent: 100,
}
const card: PlaidAccount = { ...checking, account_id: 'card', type: 'credit' }

function stream(values: Partial<RecurringStream>): RecurringStream {
  return {
    stream_id: 'stream',
    account_id: 'checking',
    merchant_name: 'Landlord',
    description: null,
    amount: 600,
    iso_currency_code: 'USD',
    frequency: 'MONTHLY',
    frequency_set: false,
    next_date: '2027-01-01',
    last_date: '2026-12-01',
    is_inflow: false,
    category: 'RENT_AND_UTILITIES',
    category_detailed: null,
    share_percent: 100,
    plan_bucket: null,
    plan_line: null,
    kind: 'BILL',
    merchant_key: null,
    status: 'DETECTED',
    ...values,
  }
}
const pay = stream({
  merchant_name: 'Acme',
  amount: -2000,
  next_date: '2027-01-08',
  last_date: '2026-12-24',
  category: 'INCOME',
  kind: 'PAYCHECK',
})

/** The days something is paid, and the balance after each. */
function moves(streams: RecurringStream[], accounts = [checking]) {
  return comingDays(1000, accounts, streams, TODAY)
    .filter((day) => day.events.length)
    .map((day) => [day.date, day.value])
}

describe('the balance ahead', () => {
  it('starts tomorrow and takes bills and pay on their days', () => {
    const days = comingDays(1000, [checking], [stream({}), pay], TODAY)

    expect(days).toHaveLength(DAYS_AHEAD)
    expect(days[0]).toEqual({ date: '2026-12-31', value: 1000, events: [], payday: false })
    expect(days[1]).toEqual({
      date: '2027-01-01',
      value: 400,
      events: ['Landlord'],
      payday: false,
    })
    expect(days[8]).toMatchObject({ date: '2027-01-08', value: 2400, payday: true })
  })

  it('counts a weekly bill each time it comes round', () => {
    expect(moves([stream({ amount: 50, frequency: 'WEEKLY' })])).toEqual([
      ['2027-01-01', 950],
      ['2027-01-08', 900],
    ])
  })

  it('expects a payment that is due today or a little late tomorrow, and skips older ones', () => {
    expect(moves([stream({ next_date: TODAY })])).toEqual([['2026-12-31', 400]])
    expect(moves([stream({ next_date: '2026-12-27' })])).toEqual([['2026-12-31', 400]])
    expect(moves([stream({ next_date: '2026-12-20' })])).toEqual([])
  })

  it('carries on from a late weekly bill without counting a day twice', () => {
    expect(moves([stream({ amount: 50, frequency: 'WEEKLY', next_date: '2026-12-29' })])).toEqual([
      ['2026-12-31', 950],
      ['2027-01-05', 900],
      ['2027-01-12', 850],
    ])
    expect(moves([stream({ amount: 50, frequency: 'WEEKLY', next_date: '2026-12-10' })])).toEqual([
      ['2026-12-31', 950],
      ['2027-01-07', 900],
    ])
  })

  it("takes only the user's share, and only from accounts in the balance", () => {
    expect(moves([stream({ share_percent: 50 })])).toEqual([['2027-01-01', 700]])
    expect(moves([stream({ account_id: 'left-out' })])).toEqual([])
    expect(moves([stream({ iso_currency_code: 'EUR' })])).toEqual([])
  })

  it('leaves out paying a card whose debt is already taken off the balance', () => {
    const payment = stream({ category_detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT' })
    expect(moves([payment], [checking, card])).toEqual([])
    expect(moves([payment], [checking])).toEqual([['2027-01-01', 400]])
  })
})

describe('what is left until payday', () => {
  it('stops at the day before pay, so bills after it do not count', () => {
    const late = stream({ next_date: '2027-01-10' })
    const days = comingDays(1000, [checking], [stream({}), pay, late], TODAY)
    expect(leftUntilPay(1000, days)).toEqual({
      left: 400,
      payday: '2027-01-08',
      hasBills: true,
    })
  })

  it('covers every day shown when no payday is known', () => {
    const days = comingDays(1000, [checking], [stream({ next_date: '2027-01-10' })], TODAY)
    expect(leftUntilPay(1000, days)).toEqual({ left: 400, payday: null, hasBills: true })
  })

  it('leaves the whole balance when pay comes tomorrow', () => {
    const days = comingDays(1000, [checking], [{ ...pay, next_date: '2026-12-31' }], TODAY)
    expect(leftUntilPay(1000, days)).toMatchObject({ left: 1000, hasBills: false })
  })

  it('does not call a repeating transfer in a payday', () => {
    const transfer = { ...pay, category: 'TRANSFER_IN' }
    expect(leftUntilPay(1000, comingDays(1000, [checking], [transfer], TODAY)).payday).toBeNull()
    expect(lastPayday([transfer])).toBeNull()
    expect(lastPayday([pay, { ...pay, last_date: '2026-12-10' }])).toBe('2026-12-24')
  })
})
