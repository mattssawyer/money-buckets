import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlaidAccount, PlaidTransaction } from '../api/PlaidService'
import { saveCsv, transactionsCsv } from './exportTransactions'

vi.mock('../api/PlaidService', () => ({ getAccounts: vi.fn<() => void>() }))

const joint = { account_id: 'joint', name: 'Joint Checking', mask: '1234' } as PlaidAccount

function transaction(over: Partial<PlaidTransaction>): PlaidTransaction {
  return {
    transaction_id: 't',
    account_id: 'joint',
    amount: 12.5,
    iso_currency_code: 'USD',
    date: '2026-12-30',
    name: 'COFFEE #12',
    merchant_name: 'Coffee',
    logo_url: null,
    pending: false,
    category: 'FOOD_AND_DRINK',
    category_detailed: null,
    bucket: 'GUILT_FREE',
    plan_line: null,
    share_percent: 100,
    payee_key: null,
    payee_kind: null,
    bucket_corrected: false,
    category_corrected: false,
    recurring: null,
    ...over,
  }
}

const row = (over: Partial<PlaidTransaction>) =>
  transactionsCsv([transaction(over)], [joint]).split('\r\n')[1]!

describe('transactionsCsv', () => {
  it('writes money out as negative, with the user’s part of a shared account', () => {
    expect(row({ share_percent: 50 })).toMatch(/^2026-12-30,Coffee,COFFEE #12,-12\.50,-6\.25,USD,/)
  })

  it('writes money in as positive', () => {
    expect(row({ amount: -100, bucket: null, category: 'INCOME' })).toContain(',100.00,100.00,')
  })

  it('names the account, bucket and category as the app does', () => {
    expect(row({})).toMatch(/Joint Checking.*1234.*,Guilt-free[^,]*,Food & drink,Posted$/)
  })

  it('quotes commas and quotes', () => {
    expect(row({ merchant_name: 'Ben "B", Inc' })).toContain('"Ben ""B"", Inc"')
  })

  it('keeps a name that looks like a formula from running', () => {
    expect(row({ merchant_name: '=HYPERLINK(1)' })).toContain(",'=HYPERLINK(1),")
  })
})

describe('saveCsv', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('downloads a dated file', async () => {
    const clicked: string[] = []
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: vi.fn<() => string>(() => 'blob:x'),
        revokeObjectURL: vi.fn<() => void>(),
      }),
    )
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download)
    })

    await saveCsv('a', new Date(2026, 11, 31))

    expect(clicked).toEqual(['money-buckets-transactions-2026-12-31.csv'])
    click.mockRestore()
  })
})
