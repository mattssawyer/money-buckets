import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import TransactionsList from '../TransactionsList.vue'
import { getTransactionPage, type PlaidTransaction } from '../../api/PlaidService'

vi.mock('../../api/PlaidService', () => ({
  getTransactionPage: vi.fn<typeof getTransactionPage>(),
}))

enableAutoUnmount(afterEach)

let reachEnd: () => void
const row = (id: number) =>
  ({
    transaction_id: `txn-${id}`,
    amount: 4.75,
    date: '2026-09-17',
    name: `SHOP ${id}`,
    merchant_name: `Shop ${id}`,
    category: 'FOOD_AND_DRINK',
    bucket: 'GUILT_FREE',
    share_percent: 100,
  }) as PlaidTransaction
const rows = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => row(from + index))

beforeEach(() => {
  vi.resetAllMocks()
  // On a phone, with the end of the list coming into view when a test says so.
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        reachEnd = () => callback([{ isIntersecting: true }])
      }
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

async function mountList() {
  const wrapper = mount(TransactionsList, {
    global: { plugins: [[PrimeVue, { unstyled: true }]], stubs: { teleport: true } },
  })
  await flushPromises()
  return wrapper
}

const names = (wrapper: Awaited<ReturnType<typeof mountList>>) =>
  wrapper.findAll('.compact-row .name').map((element) => element.text())

describe('transactions list on a phone', () => {
  it('adds the next page at the end, without repeating what moved down a page', async () => {
    vi.mocked(getTransactionPage).mockResolvedValueOnce({ transactions: rows(0, 50), total: 60 })
    const wrapper = await mountList()
    vi.mocked(getTransactionPage).mockResolvedValueOnce({ transactions: rows(49, 60), total: 61 })
    reachEnd()
    await flushPromises()

    expect(getTransactionPage).toHaveBeenLastCalledWith(1, 50, undefined)
    expect(names(wrapper)).toHaveLength(60)
    expect(new Set(names(wrapper)).size).toBe(60)
  })

  it('keeps what loaded and offers a retry when more can’t load', async () => {
    vi.mocked(getTransactionPage).mockResolvedValueOnce({ transactions: rows(0, 50), total: 60 })
    const wrapper = await mountList()
    vi.mocked(getTransactionPage).mockRejectedValueOnce(new Error('offline'))
    reachEnd()
    await flushPromises()
    expect(names(wrapper)).toHaveLength(50)

    vi.mocked(getTransactionPage).mockResolvedValueOnce({ transactions: rows(50, 60), total: 60 })
    await wrapper.get('.list-end button').trigger('click')
    await flushPromises()
    expect(names(wrapper)).toHaveLength(60)
  })

  it('keeps the list on screen when loading it again fails', async () => {
    vi.mocked(getTransactionPage).mockResolvedValueOnce({ transactions: rows(0, 3), total: 3 })
    const wrapper = await mountList()
    vi.mocked(getTransactionPage).mockRejectedValueOnce(new Error('offline'))
    await wrapper.vm.refresh()

    expect(names(wrapper)).toHaveLength(3)
    expect(wrapper.text()).not.toContain('couldn’t load')
  })

  it('says the bucket and category once when they’re the same word', async () => {
    const paycheck = { ...row(1), amount: -2000, category: 'INCOME', bucket: null }
    vi.mocked(getTransactionPage).mockResolvedValueOnce({
      transactions: [row(0), paycheck],
      total: 2,
    })
    const wrapper = await mountList()

    expect(wrapper.findAll('.compact-meta-text').map((element) => element.text())).toEqual([
      'Guilt-free spending · Food & drink',
      'Income',
    ])
  })
})
