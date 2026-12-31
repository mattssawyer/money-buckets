import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import ActivityPage from '../ActivityPage.vue'
import { getAccounts, type PlaidAccount } from '../../api/PlaidService'

vi.mock('../../api/PlaidService', async (original) => ({
  ...(await original<typeof import('../../api/PlaidService')>()),
  getAccounts: vi.fn<typeof getAccounts>(),
}))

enableAutoUnmount(afterEach)

const account = (id: string) =>
  ({
    account_id: id,
    name: id,
    mask: null,
    tracks_spending: true,
    share_percent: 100,
  }) as PlaidAccount

async function mountAt(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<p />' } },
      { path: '/activity', name: 'activity', component: ActivityPage },
    ],
  })
  await router.push(path)
  const wrapper = shallowMount(ActivityPage, { global: { plugins: [router] } })
  await flushPromises()
  const pressed = () => wrapper.get('[aria-pressed="true"]').text()
  return { wrapper, router, pressed }
}

beforeEach(() => {
  localStorage.clear()
  vi.mocked(getAccounts).mockResolvedValue([account('Checking'), account('Card')])
})

describe('activity page', () => {
  it('opens on transactions, or on the list a link asks for', async () => {
    expect((await mountAt('/activity')).pressed()).toBe('Transactions')

    const { wrapper, pressed } = await mountAt('/activity?show=possible')
    expect(pressed()).toBe('Recurring')
    expect(wrapper.getComponent({ name: 'RecurringList' }).props('startOn')).toBe('possible')
  })

  it('keeps the list it was on when opened again from its tab', async () => {
    const { router, pressed } = await mountAt('/activity?show=recurring')
    await router.push('/')
    await router.push('/activity')
    await flushPromises()
    expect(pressed()).toBe('Recurring')

    await router.push('/activity?show=transactions')
    await flushPromises()
    expect(pressed()).toBe('Transactions')
  })

  it('lists one account, and remembers it for the other pages', async () => {
    const { wrapper } = await mountAt('/activity')
    await wrapper.get('select').setValue('Card')

    expect(wrapper.getComponent({ name: 'TransactionsList' }).props('accountId')).toBe('Card')
    expect(localStorage.getItem('abacus.selectedAccountId')).toBe('Card')
  })
})
