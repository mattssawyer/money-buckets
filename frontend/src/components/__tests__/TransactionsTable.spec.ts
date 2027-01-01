import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import TransactionsList from '../TransactionsList.vue'
import { getTransactionPage, type PlaidTransaction } from '../../api/PlaidService'

vi.mock('../../api/PlaidService', () => ({ getTransactionPage: vi.fn<() => void>() }))
enableAutoUnmount(afterEach)

const coffee: PlaidTransaction = {
  transaction_id: 'txn-1',
  account_id: 'checking',
  amount: 4.75,
  iso_currency_code: 'USD',
  date: '2026-09-17',
  name: 'COFFEE SHOP',
  merchant_name: 'Coffee Shop',
  logo_url: null,
  pending: true,
  category: 'FOOD_AND_DRINK',
  category_detailed: 'FOOD_AND_DRINK_COFFEE',
  bucket: 'GUILT_FREE',
  plan_line: null,
  share_percent: 100,
  payee_key: 'coffee shop',
  payee_kind: 'BILL',
  bucket_corrected: false,
  category_corrected: false,
  recurring: null,
}

function mountTable(props: { accountId?: string } = {}) {
  return mount(TransactionsList, {
    props,
    attachTo: document.body,
    global: {
      plugins: [[PrimeVue, { unstyled: true }]],
      stubs: { teleport: true, TransactionPanel: true },
    },
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getTransactionPage).mockResolvedValue({ transactions: [coffee], total: 1 })
})

describe('transactions table', () => {
  it('shows each transaction as a table row', async () => {
    const wrapper = mountTable({ accountId: 'checking' })
    await flushPromises()

    const cells = wrapper.findAll('tbody tr td').map((cell) => cell.text())
    expect(cells).toEqual([
      'Sep 17, 2026',
      'Coffee ShopPending',
      'Food & drink',
      'Guilt-free spending',
      '-$4.75',
    ])
  })

  it('labels transactions sorting has not reached yet', async () => {
    vi.mocked(getTransactionPage).mockResolvedValue({
      transactions: [{ ...coffee, bucket: null }],
      total: 1,
    })
    const wrapper = mountTable()
    await flushPromises()

    expect(wrapper.text()).toContain('Not sorted yet')
  })

  it('loads the next page from the paginator', async () => {
    vi.mocked(getTransactionPage).mockResolvedValue({ transactions: [coffee], total: 120 })
    const wrapper = mountTable({ accountId: 'checking' })
    await flushPromises()

    await wrapper.get('button[aria-label="Next Page"]').trigger('click')
    await flushPromises()

    expect(getTransactionPage).toHaveBeenLastCalledWith(1, 50, 'checking', undefined)
  })

  it('offers a retry when a page fails to load', async () => {
    vi.mocked(getTransactionPage).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountTable({ accountId: 'checking' })
    await flushPromises()
    expect(wrapper.text()).toContain('We couldn’t load your transactions.')

    await wrapper
      .findAll('button')
      .find((element) => element.text() === 'Try again')!
      .trigger('click')
    await flushPromises()

    expect(getTransactionPage).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('Coffee Shop')
  })

  it('labels money coming in for what it is rather than as waiting to be sorted', async () => {
    vi.mocked(getTransactionPage).mockResolvedValue({
      transactions: [
        { ...coffee, transaction_id: 'pay', amount: -2400, category: 'INCOME', bucket: null },
        { ...coffee, transaction_id: 'in', amount: -900, category: 'TRANSFER_IN', bucket: null },
      ],
      total: 2,
    })
    const wrapper = mountTable()
    await flushPromises()

    const buckets = wrapper.findAll('.bucket').map((cell) => cell.text())
    expect(buckets).toEqual(['Income', 'Transfer in'])
  })

  it('shows a picked transaction beside the table until it’s closed', async () => {
    const wrapper = mountTable()
    await flushPromises()
    await wrapper.get('.name-button').trigger('click')

    const panel = wrapper.getComponent({ name: 'TransactionPanel' })
    expect(panel.props()).toMatchObject({ visible: true, docked: true, transaction: coffee })
    expect(wrapper.get('.name-button').attributes('aria-pressed')).toBe('true')

    await panel.vm.$emit('update:visible', false)
    await flushPromises()
    expect(wrapper.get('.name-button').attributes('aria-pressed')).toBe('false')
  })

  it('loads the table again after a change in the panel, and passes it on', async () => {
    const wrapper = mountTable()
    await flushPromises()
    await wrapper.get('tbody tr').trigger('click')
    await wrapper.getComponent({ name: 'TransactionPanel' }).vm.$emit('changed')
    await flushPromises()
    expect(getTransactionPage).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })
})
