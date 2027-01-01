import type { PlaidAccount, PlaidTransaction } from '../api/PlaidService'
import { bucketStyle, categoryLabel, transactionLabel, yourAmount } from '../api/plaidLabels'
import { accountLabel } from '../accounts/useSelectedAccount'
import { isHomeScreenApp } from '../pullToRefresh'
import { isoDate } from './period'

const COLUMNS = [
  'Date',
  'Payee',
  'Description',
  'Amount',
  'Your part',
  'Currency',
  'Account',
  'Bucket',
  'Category',
  'Status',
]

/** Transactions as a spreadsheet file, one row each. Money out is negative, as on screen. */
export function transactionsCsv(
  transactions: readonly PlaidTransaction[],
  accounts: readonly PlaidAccount[],
): string {
  const names = new Map(accounts.map((account) => [account.account_id, accountLabel(account)]))
  const rows = transactions.map((transaction) => [
    transaction.date,
    text(transactionLabel(transaction)),
    text(transaction.name ?? ''),
    amount(-transaction.amount),
    amount(-yourAmount(transaction)),
    transaction.iso_currency_code ?? '',
    text(names.get(transaction.account_id) ?? ''),
    bucketStyle(transaction).label,
    categoryLabel(transaction.category ?? 'UNCATEGORIZED'),
    transaction.pending ? 'Pending' : 'Posted',
  ])
  return [COLUMNS, ...rows].map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n'
}

/** Names come from banks and shops, and a spreadsheet would run one starting like a formula. */
function text(value: string) {
  return /^\s*[=+\-@]/.test(value) ? `'${value}` : value
}

function amount(value: number) {
  // Adding zero turns -0 into 0.
  return (value + 0).toFixed(2)
}

function quote(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/**
 * Hands the file to the user. An app on a phone's home screen has no downloads, so there it opens
 * the share sheet, which can save to Files.
 */
export async function saveCsv(csv: string, today = new Date()): Promise<void> {
  // The mark at the start tells Excel the file is UTF-8.
  const file = new File(['\uFEFF', csv], `money-buckets-transactions-${isoDate(today)}.csv`, {
    type: 'text/csv',
  })
  if (
    isHomeScreenApp() &&
    navigator.maxTouchPoints > 0 &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (error) {
      // Closing the share sheet is a choice; anything else falls back to a download.
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  // Some browsers read the file a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
