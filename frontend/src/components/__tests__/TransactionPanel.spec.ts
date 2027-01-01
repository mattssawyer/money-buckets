import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import TransactionPanel from '../TransactionPanel.vue'
import {
  answerRecurringCandidate,
  correctPayee,
  getPayeeTransactions,
  getRecurringCandidates,
  getRecurringTransactions,
  setTransactionCounting,
  undoPayeeCorrection,
  undoRecurringAnswer,
  type PlaidTransaction,
  type RecurringStream,
} from '../../api/PlaidService'

vi.mock('../../api/PlaidService', () => ({
  answerRecurringCandidate: vi.fn<() => void>(),
  correctPayee: vi.fn<() => void>(),
  getPayeeTransactions: vi.fn<() => void>(),
  getRecurringCandidates: vi.fn<() => void>(),
  getRecurringTransactions: vi.fn<() => void>(),
  setTransactionCounting: vi.fn<() => void>(),
  undoPayeeCorrection: vi.fn<() => void>(),
  undoRecurringAnswer: vi.fn<() => void>(),
}))
enableAutoUnmount(afterEach)

// Rent Plaid labels home improvement, which sorting put in guilt-free spending.
const rent: PlaidTransaction = {
  transaction_id: 'rent-sep',
  account_id: 'joint',
  amount: 1554.91,
  iso_currency_code: 'USD',
  date: '2026-09-01',
  name: 'STERLING GROUP WEB PMTS',
  merchant_name: 'Sterling Group',
  logo_url: null,
  pending: false,
  category: 'HOME_IMPROVEMENT',
  category_detailed: 'HOME_IMPROVEMENT_REPAIR_AND_MAINTENANCE',
  bucket: 'GUILT_FREE',
  plan_line: null,
  share_percent: 50,
  payee_key: 'sterling group',
  payee_kind: 'BILL',
  bucket_corrected: false,
  category_corrected: false,
  recurring: null,
}

const payee = { kind: 'BILL', merchant_key: 'sterling group' }

const stream: RecurringStream = {
  stream_id: 'rent',
  account_id: 'joint',
  merchant_name: 'Sterling Group',
  description: null,
  amount: 1554.91,
  iso_currency_code: 'USD',
  frequency: 'MONTHLY',
  frequency_set: false,
  next_date: '2026-10-01',
  last_date: '2026-09-01',
  is_inflow: false,
  category: 'HOME_IMPROVEMENT',
  category_detailed: null,
  share_percent: 50,
  plan_bucket: null,
  plan_line: null,
  kind: 'BILL',
  merchant_key: 'sterling group',
  status: 'DETECTED',
}

/** What the server has for the payee, which is what the panel shows once it's loaded. */
function serverHas(...transactions: PlaidTransaction[]) {
  vi.mocked(getPayeeTransactions).mockResolvedValue({ transactions, total: transactions.length })
}

async function mountPanel(props: {
  transaction?: PlaidTransaction
  stream?: RecurringStream
  docked?: boolean
}) {
  const wrapper = mount(TransactionPanel, {
    props: { visible: true, docked: true, ...props },
    attachTo: document.body,
    global: {
      plugins: [[PrimeVue, { unstyled: true }]],
      stubs: { teleport: true },
    },
  })
  await flushPromises()
  return wrapper
}

/** The control on a row, found by the row's words. */
function control(wrapper: VueWrapper, label: string) {
  const row = wrapper.findAll('.setting').find((each) => each.text().startsWith(label))
  if (!row) throw new Error(`No ${label} row`)
  return row.get('select, input')
}

const has = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll('.setting').some((each) => each.text().startsWith(label))
const valueOf = (wrapper: VueWrapper, label: string) =>
  (control(wrapper, label).element as HTMLSelectElement).value

function button(wrapper: VueWrapper, label: string) {
  const found = wrapper.findAll('button').find((element) => element.text() === label)
  if (!found) throw new Error(`Button not found: ${label}`)
  return found
}

beforeEach(() => {
  vi.resetAllMocks()
  serverHas(rent)
  vi.mocked(getRecurringTransactions).mockResolvedValue([])
  vi.mocked(getRecurringCandidates).mockResolvedValue([])
})

describe('a payee’s bucket and category', () => {
  it('saves a pick straight away for every charge, and can be undone', async () => {
    const wrapper = await mountPanel({ transaction: rent })
    expect(wrapper.text()).toContain('Every Sterling Group transaction')

    serverHas({ ...rent, bucket: 'FIXED_COSTS', bucket_corrected: true })
    await control(wrapper, 'Bucket').setValue('FIXED_COSTS')
    await flushPromises()

    // The part the user didn't touch is left to Plaid.
    expect(correctPayee).toHaveBeenCalledWith('sterling group', 'FIXED_COSTS', null)
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.emitted('update:visible')).toBeUndefined()

    serverHas(rent)
    await button(wrapper, 'Undo').trigger('click')
    await flushPromises()
    expect(undoPayeeCorrection).toHaveBeenCalledWith('sterling group')
    expect(valueOf(wrapper, 'Bucket')).toBe('GUILT_FREE')
  })

  it('keeps an earlier correction when the other part is picked, and undoes back to it', async () => {
    const before = { ...rent, bucket: 'FIXED_COSTS' as const, bucket_corrected: true }
    serverHas(before)
    const wrapper = await mountPanel({ transaction: before })

    await control(wrapper, 'Category').setValue('RENT_AND_UTILITIES')
    await flushPromises()
    expect(correctPayee).toHaveBeenLastCalledWith(
      'sterling group',
      'FIXED_COSTS',
      'RENT_AND_UTILITIES',
    )

    await button(wrapper, 'Undo').trigger('click')
    await flushPromises()
    expect(correctPayee).toHaveBeenLastCalledWith('sterling group', 'FIXED_COSTS', null)
  })

  it('goes back to automatic for a payee the user corrected', async () => {
    serverHas({ ...rent, bucket_corrected: true })
    const wrapper = await mountPanel({ transaction: rent })
    await button(wrapper, 'Reset bucket and category').trigger('click')
    await flushPromises()
    expect(undoPayeeCorrection).toHaveBeenCalledWith('sterling group')
  })

  it('puts the pick back and says so when saving fails', async () => {
    vi.mocked(correctPayee).mockRejectedValueOnce(new Error('offline'))
    const wrapper = await mountPanel({ transaction: rent })
    await control(wrapper, 'Bucket').setValue('FIXED_COSTS')
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t save that. Please try again.')
    expect(valueOf(wrapper, 'Bucket')).toBe('GUILT_FREE')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('isn’t offered for pay', async () => {
    const pay: PlaidTransaction = {
      ...rent,
      amount: -2400,
      category: 'INCOME',
      bucket: null,
      payee_kind: 'PAYCHECK',
    }
    serverHas(pay)
    const wrapper = await mountPanel({ transaction: pay })
    expect(has(wrapper, 'Bucket')).toBe(false)
    expect(has(wrapper, 'Regular pay')).toBe(true)
  })
})

describe('whether a payee repeats', () => {
  it('takes a yes, a no or how often, and undoes back to no answer', async () => {
    const wrapper = await mountPanel({ transaction: rent })
    expect(valueOf(wrapper, 'Repeats')).toBe('')

    await control(wrapper, 'Repeats').setValue('YES')
    await flushPromises()
    expect(answerRecurringCandidate).toHaveBeenLastCalledWith(payee, true)

    await control(wrapper, 'Repeats').setValue('NO')
    await flushPromises()
    expect(answerRecurringCandidate).toHaveBeenLastCalledWith(payee, false)

    await control(wrapper, 'Repeats').setValue('QUARTERLY')
    await flushPromises()
    expect(answerRecurringCandidate).toHaveBeenLastCalledWith(payee, true, 'QUARTERLY')

    await button(wrapper, 'Undo').trigger('click')
    await flushPromises()
    expect(undoRecurringAnswer).toHaveBeenCalledWith(payee)
  })

  it('says how often a transaction’s payee is known to repeat', async () => {
    serverHas({ ...rent, recurring: 'DETECTED' })
    vi.mocked(getRecurringTransactions).mockResolvedValue([stream])
    const wrapper = await mountPanel({ transaction: rent })
    expect(valueOf(wrapper, 'Repeats')).toBe('MONTHLY')
  })

  it('still says it repeats when how often can’t be loaded', async () => {
    serverHas({ ...rent, recurring: 'CONFIRMED' })
    vi.mocked(getRecurringTransactions).mockRejectedValue(new Error('offline'))
    const wrapper = await mountPanel({ transaction: rent })
    expect(valueOf(wrapper, 'Repeats')).toBe('YES')
  })

  it('hands a frequency the user set back to automatic, keeping a yes of theirs', async () => {
    const wrapper = await mountPanel({ stream: { ...stream, frequency_set: true } })
    await control(wrapper, 'Repeats').setValue('RESET')
    await flushPromises()
    // One of Plaid's streams needs no answer.
    expect(undoRecurringAnswer).toHaveBeenCalledWith(payee)
    expect(valueOf(wrapper, 'Repeats')).toBe('MONTHLY')

    await wrapper.setProps({
      stream: { ...stream, stream_id: 'mine', frequency_set: true, status: 'CONFIRMED' },
    })
    await flushPromises()
    await control(wrapper, 'Repeats').setValue('RESET')
    await flushPromises()
    expect(answerRecurringCandidate).toHaveBeenLastCalledWith(payee, true)
  })
})

describe('counting a transaction', () => {
  it('leaves out only this one, then offers to leave out future ones too', async () => {
    const wrapper = await mountPanel({ transaction: rent })
    expect(has(wrapper, 'Count future ones')).toBe(false)

    serverHas({ ...rent, excluded: true })
    await control(wrapper, 'Count it in spending').setValue(false)
    await flushPromises()
    expect(setTransactionCounting).toHaveBeenLastCalledWith('rent-sep', true, false)

    serverHas({ ...rent, excluded: true, future_excluded: true })
    await control(wrapper, 'Count future ones').setValue(false)
    await flushPromises()
    expect(setTransactionCounting).toHaveBeenLastCalledWith('rent-sep', true, true)
  })

  it('counts this one again without touching the rule for future ones', async () => {
    const left = { ...rent, excluded: true, future_excluded: true }
    serverHas(left)
    const wrapper = await mountPanel({ transaction: left })
    await control(wrapper, 'Count it in spending').setValue(true)
    await flushPromises()
    expect(vi.mocked(setTransactionCounting).mock.calls).toEqual([['rent-sep', false, false]])
  })

  it('counts future ones again while this one stays left out', async () => {
    const left = { ...rent, excluded: true, future_excluded: true }
    serverHas(left)
    const wrapper = await mountPanel({ transaction: left })
    await control(wrapper, 'Count future ones').setValue(true)
    await flushPromises()
    expect(vi.mocked(setTransactionCounting).mock.calls).toEqual([
      ['rent-sep', false, true],
      ['rent-sep', true, false],
    ])
  })

  it('works without a payee, and offers no rule for future ones', async () => {
    const wrapper = await mountPanel({
      transaction: { ...rent, payee_key: null, payee_kind: null },
    })
    expect(getPayeeTransactions).not.toHaveBeenCalled()
    await control(wrapper, 'Count it').setValue(false)
    await flushPromises()

    expect(setTransactionCounting).toHaveBeenCalledWith('rent-sep', true, false)
    expect((control(wrapper, 'Count it').element as HTMLInputElement).checked).toBe(false)
    expect(has(wrapper, 'Count future ones')).toBe(false)
  })
})

describe('the payee’s other transactions', () => {
  const other = (id: number): PlaidTransaction => ({
    ...rent,
    transaction_id: `other-${id}`,
    date: `2026-0${8 - id}-01`,
  })

  it('shows a few, then all of them, without this one', async () => {
    serverHas(rent, other(0), other(1), other(2), other(3))
    const wrapper = await mountPanel({ transaction: rent })
    expect(wrapper.findAll('.others li')).toHaveLength(3)
    await button(wrapper, 'Show all 4').trigger('click')
    expect(wrapper.findAll('.others li')).toHaveLength(4)
  })

  it('keeps everything else working when they can’t be loaded, and offers a retry', async () => {
    vi.mocked(getPayeeTransactions).mockRejectedValueOnce(new Error('offline'))
    const wrapper = await mountPanel({ transaction: rent })
    expect(wrapper.text()).toContain('We couldn’t load the others.')
    expect(valueOf(wrapper, 'Bucket')).toBe('GUILT_FREE')

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('This is the only one so far.')
  })

  it('ignores an answer for a row that’s no longer picked', async () => {
    let answerFirst: (page: { transactions: PlaidTransaction[]; total: number }) => void = () => {}
    vi.mocked(getPayeeTransactions).mockReturnValueOnce(
      new Promise((resolve) => (answerFirst = resolve)),
    )
    const wrapper = await mountPanel({ transaction: rent })
    const coffee = { ...rent, transaction_id: 'coffee', merchant_name: 'Coffee', amount: 5 }
    serverHas(coffee)
    await wrapper.setProps({ transaction: coffee })
    await flushPromises()
    answerFirst({ transactions: [rent, other(0), other(1)], total: 3 })
    await flushPromises()

    expect(wrapper.get('.title').text()).toBe('Coffee')
    expect(wrapper.text()).toContain('This is the only one so far.')
  })
})

describe('a recurring payment', () => {
  it('shows its schedule, the user’s part and what it’s sorted as, with nothing about one charge', async () => {
    const wrapper = await mountPanel({ stream })
    expect(wrapper.get('.detail').text()).toBe('Next Oct 1')
    expect(wrapper.text()).toContain('Your 50% is $777.46')
    expect(valueOf(wrapper, 'Bucket')).toBe('GUILT_FREE')
    expect(wrapper.text()).not.toContain('Just this one')
    expect(wrapper.findAll('.others li')).toHaveLength(1)
  })

  it('says so when Plaid named nobody', async () => {
    const wrapper = await mountPanel({ stream: { ...stream, kind: null, merchant_key: null } })
    expect(wrapper.text()).toContain('Plaid didn’t say who this is paid to')
    expect(wrapper.find('select').exists()).toBe(false)
  })
})

it('is a dialog without room beside the list', async () => {
  const wrapper = await mountPanel({ transaction: rent, docked: false })
  expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
  expect(wrapper.find('.docked').exists()).toBe(false)
})
