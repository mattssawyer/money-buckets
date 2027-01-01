import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import ActivityPage from '../ActivityPage.vue'
import { lastActivityList } from '../../activityList'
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
      { path: '/transactions', name: 'transactions', component: ActivityPage },
      { path: '/recurring', name: 'recurring', component: ActivityPage },
    ],
  })
  await router.push(path)
  const wrapper = shallowMount(ActivityPage, {
    global: {
      plugins: [router],
      stubs: {
        RouterLink: false,
        PageHeader: { name: 'PageHeader', props: ['title'], template: '<header><slot /></header>' },
      },
    },
  })
  await flushPromises()
  const title = () => wrapper.getComponent({ name: 'PageHeader' }).props('title')
  /** Whether a list is on screen; both stay mounted once opened. */
  const shows = (name: string) => {
    const list = wrapper.findComponent({ name })
    return list.exists() && (list.element as HTMLElement).style.display !== 'none'
  }
  return { wrapper, router, title, shows }
}

function onNarrowScreen() {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  localStorage.clear()
  vi.mocked(getAccounts).mockResolvedValue([account('Checking'), account('Card')])
})

describe('activity page', () => {
  it('is a page of its own for each list beside the full sidebar', async () => {
    const { wrapper, router, title, shows } = await mountAt('/transactions')
    expect(title()).toBe('Transactions')
    expect(shows('TransactionsList')).toBe(true)
    expect(wrapper.find('.lists').exists()).toBe(false)

    await router.push('/recurring?show=possible')
    await flushPromises()
    expect(title()).toBe('Recurring')
    expect(shows('TransactionsList')).toBe(false)
    expect(shows('RecurringList')).toBe(true)
  })

  it('has both lists as tabs on narrow screens, and remembers the last one', async () => {
    onNarrowScreen()
    const { wrapper, router, title } = await mountAt('/transactions')
    expect(title()).toBe('Activity')
    expect(wrapper.get('.lists [aria-current="page"]').text()).toBe('Transactions')

    await router.push('/recurring')
    await flushPromises()
    expect(title()).toBe('Activity')
    expect(wrapper.get('.lists [aria-current="page"]').text()).toBe('Recurring')
    expect(lastActivityList.value).toBe('recurring')
  })

  it('keeps the type it was narrowed to, unless a link asks for every transaction', async () => {
    const { wrapper, router } = await mountAt('/transactions')
    const list = wrapper.getComponent({ name: 'TransactionsList' })
    list.vm.$emit('update:type', 'SAVINGS')
    await router.push('/')
    await router.push('/transactions')
    await flushPromises()
    expect(list.props('type')).toBe('SAVINGS')

    await router.push('/')
    await router.push('/transactions?show=all')
    await flushPromises()
    expect(list.props('type')).toBeUndefined()
  })

  it('is narrowed by a link to a bucket or an account, only until the page is opened again', async () => {
    localStorage.setItem('abacus.selectedAccountId', 'Card')
    const { wrapper, router } = await mountAt('/transactions?type=SAVINGS')
    const list = wrapper.getComponent({ name: 'TransactionsList' })
    // The plan counts every account, so its link lists them all.
    expect(list.props()).toMatchObject({ type: 'SAVINGS', accountId: undefined })

    await router.push('/transactions?account=Checking')
    await flushPromises()
    expect(list.props()).toMatchObject({ type: undefined, accountId: 'Checking' })
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('Checking')
    expect(localStorage.getItem('abacus.selectedAccountId')).toBe('Card')

    await router.push('/transactions')
    await flushPromises()
    expect(list.props()).toMatchObject({ type: undefined, accountId: 'Card' })
  })

  it('lists one account, and remembers it for the other pages', async () => {
    const { wrapper } = await mountAt('/transactions')
    await wrapper.get('select').setValue('Card')

    expect(wrapper.getComponent({ name: 'TransactionsList' }).props('accountId')).toBe('Card')
    expect(localStorage.getItem('abacus.selectedAccountId')).toBe('Card')
  })
})
