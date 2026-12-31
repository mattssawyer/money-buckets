import type { PlaidTransaction, SpendingByBucket, SpendingBucket } from '../../api/PlaidService'

let count = 0

/** A purchase this month; give it the parts that matter. */
export function charge(overrides: Partial<PlaidTransaction> = {}): PlaidTransaction {
  return {
    transaction_id: `charge-${++count}`,
    account_id: 'checking',
    amount: 10,
    iso_currency_code: 'USD',
    date: '2026-09-10',
    name: 'Shop',
    merchant_name: null,
    logo_url: null,
    pending: false,
    category: 'GENERAL_MERCHANDISE',
    category_detailed: null,
    bucket: null,
    plan_line: null,
    share_percent: 100,
    payee_key: null,
    payee_kind: null,
    bucket_corrected: false,
    category_corrected: false,
    recurring: null,
    ...overrides,
  }
}

type BucketSpending = SpendingByBucket['buckets'][number]

function yours(transactions: PlaidTransaction[]) {
  return transactions.reduce((sum, each) => sum + (each.amount * each.share_percent) / 100, 0)
}

export function bucketSpending(
  bucket: SpendingBucket | 'UNSORTED',
  transactions: PlaidTransaction[],
): BucketSpending {
  const amount = yours(transactions)
  return {
    bucket,
    amount,
    categories: [{ category: 'GENERAL_MERCHANDISE', amount, transactions }],
  } as BucketSpending
}

export function spendingOf(...buckets: BucketSpending[]): SpendingByBucket {
  return {
    start: '2026-09-01',
    end: '2026-09-30',
    total: buckets.reduce((sum, each) => sum + each.amount, 0),
    buckets,
  }
}
