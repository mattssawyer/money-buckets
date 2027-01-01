import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  getAccounts,
  getRecurringCandidates,
  getSpendingByBucket,
  type PlaidAccount,
  type RecurringCandidate,
  type SpendingByBucket,
} from '../../api/PlaidService'
import {
  getGuiltFreeLeft,
  getSpendingPlan,
  type GuiltFreeLeftResponse,
  type SpendingPlanResponse,
} from '../../api/SpendingPlanService'
import { refreshSidebar } from '../../sidebar'
import { fakeEvaluation } from './fakePlanEvaluation'
import MainMenu from '../MainMenu.vue'

vi.mock('../../api/PlaidService', () => ({
  getAccounts: vi.fn<() => Promise<PlaidAccount[]>>(),
  getRecurringCandidates: vi.fn<() => Promise<RecurringCandidate[]>>(),
  getSpendingByBucket: vi.fn<() => Promise<SpendingByBucket>>(),
}))
vi.mock('../../api/SpendingPlanService', () => ({
  getSpendingPlan: vi.fn<() => Promise<SpendingPlanResponse | null>>(),
  getGuiltFreeLeft: vi.fn<() => Promise<GuiltFreeLeftResponse | null>>(),
}))
function account(values: Partial<PlaidAccount>): PlaidAccount {
  return {
    account_id: 'checking',
    balances: { current: 1250.5, available: null, iso_currency_code: 'USD', limit: null },
    mask: '1234',
    name: 'Checking',
    official_name: null,
    subtype: 'checking',
    type: 'depository',
    trackable: true,
    tracks_spending: true,
    counts_in_net_worth: true,
    share_percent: 100,
    ...values,
  }
}

const line = { items: [], from_paycheck: false, percent_of_gross: null }
const plan = {
  account_id: null,
  take_home: 4000,
  gross_pay: null,
  fixed_cost_buffer_percent: 0,
  lines: [
    { ...line, bucket: 'FIXED_COSTS' as const, name: 'Rent', amount: 1500 },
    { ...line, bucket: 'SAVINGS' as const, name: 'Trip', amount: 200 },
    { ...line, bucket: 'INVESTMENTS' as const, name: '401(k)', amount: 500, from_paycheck: true },
  ],
}

beforeEach(() => {
  vi.mocked(getAccounts).mockResolvedValue([
    account({}),
    account({ account_id: 'untracked', name: 'Old savings', tracks_spending: false }),
  ])
  vi.mocked(getRecurringCandidates).mockResolvedValue([])
  vi.mocked(getSpendingByBucket).mockResolvedValue({
    start: '2026-12-01',
    end: '2026-12-31',
    total: 1300,
    buckets: [
      { bucket: 'FIXED_COSTS', amount: 1000, categories: [] },
      { bucket: 'SAVINGS', amount: 300, categories: [] },
    ],
  })
  vi.mocked(getSpendingPlan).mockResolvedValue({
    ...plan,
    updated_at: '2026-12-01T00:00:00Z',
    evaluation: fakeEvaluation(plan),
  })
  vi.mocked(getGuiltFreeLeft).mockResolvedValue({
    planned: 2300,
    spent: 1472,
    left: 828,
    unsorted: 0,
  })
})

async function mountMenu(props = {}, at = '/') {
  const page = { template: '<p />' }
  const paths = ['/', '/transactions', '/recurring', '/investments', '/spending-plan', '/accounts']
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [...paths, '/settings'].map((path) => ({ path, component: page })),
  })
  await router.push(at)
  const wrapper = mount(MainMenu, { props, global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

function link(wrapper: Awaited<ReturnType<typeof mountMenu>>, name: string) {
  const found = wrapper.findAll('a.menu-row').find((row) => row.get('.menu-name').text() === name)
  if (!found) throw new Error(`Link not found: ${name}`)
  return found
}

function rows(wrapper: Awaited<ReturnType<typeof mountMenu>>, within: string) {
  return wrapper.findAll(`${within} .menu-row`).map((row) => row.text())
}

describe('MainMenu', () => {
  it('loads nothing before sign-in is ready', async () => {
    vi.mocked(getAccounts).mockClear()
    const wrapper = await mountMenu({ starting: true })

    expect(getAccounts).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Investments')
  })

  it('shows what the plan has left in each bucket', async () => {
    const wrapper = await mountMenu()

    expect(rows(wrapper, '#menu-plan .menu-tree')).toEqual([
      'Fixed costs$500 left',
      'Guilt-free$828 left',
      'Savings$100 over',
      // All of it comes out of the paycheck, so there's nothing left to move this month.
      'Investments',
    ])
  })

  it('leaves the buckets out without a plan', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(null)
    const wrapper = await mountMenu()

    expect(wrapper.find('#menu-plan .menu-tree').exists()).toBe(false)
    expect(wrapper.text()).toContain('Spending Plan')
  })

  it('has only All accounts without any accounts', async () => {
    vi.mocked(getAccounts).mockResolvedValue([])
    const wrapper = await mountMenu()

    expect(rows(wrapper, '#menu-accounts')).toEqual(['All accounts'])
    expect(wrapper.find('#menu-accounts .menu-tree').exists()).toBe(false)
  })

  it('lists tracked accounts with your part of each balance', async () => {
    vi.mocked(getAccounts).mockResolvedValue([
      account({ share_percent: 50 }),
      account({ account_id: 'untracked', name: 'Old savings', tracks_spending: false }),
      account({
        account_id: 'euros',
        name: 'Euros',
        balances: { current: 90, available: null, iso_currency_code: 'EUR', limit: null },
      }),
    ])
    const wrapper = await mountMenu()

    expect(rows(wrapper, '#menu-accounts .menu-tree')).toEqual(['Checking$625', 'Euros'])
  })

  it('goes to a page from every row, with buckets and accounts as places on theirs', async () => {
    const wrapper = await mountMenu()
    const goesTo = (name: string) => link(wrapper, name).attributes('href')

    expect(goesTo('Transactions')).toBe('/transactions')
    expect(goesTo('Recurring')).toBe('/recurring')
    expect(goesTo('Guilt-free')).toBe('/spending-plan#guiltFree')
    expect(goesTo('Checking')).toBe('/accounts?account=checking')
    expect(goesTo('All accounts')).toBe('/accounts')
    // The only buttons fold the sections.
    expect(wrapper.findAll('button').map((button) => button.text())).toEqual(['Plan', 'Accounts'])
  })

  it('marks the page you’re on, or the account showing on it', async () => {
    const active = async (at: string) => {
      const wrapper = await mountMenu({}, at)
      const names = wrapper.findAll('.menu-row-active .menu-name').map((name) => name.text())
      const current = wrapper.findAll('[aria-current="page"] .menu-name').map((name) => name.text())
      expect(current).toEqual(names)
      return names
    }

    expect(await active('/spending-plan')).toEqual(['Spending Plan'])
    expect(await active('/recurring?show=possible')).toEqual(['Recurring'])
    expect(await active('/accounts')).toEqual(['All accounts'])
    expect(await active('/accounts?account=checking')).toEqual(['Checking'])
    // One that isn't listed here is still on that page.
    expect(await active('/accounts?account=untracked')).toEqual(['All accounts'])
  })

  it('counts what’s waiting to be confirmed, and links straight to it', async () => {
    vi.mocked(getRecurringCandidates).mockResolvedValue([
      { status: 'SUGGESTED' },
      { status: 'DISMISSED' },
    ] as RecurringCandidate[])
    const recurring = link(await mountMenu(), 'Recurring')

    expect(recurring.text()).toBe('Recurring1 to confirm')
    expect(recurring.attributes('href')).toBe('/recurring?show=possible')
  })

  it('keeps the last amounts when they can’t load again, and offers to try again', async () => {
    const wrapper = await mountMenu()
    vi.mocked(getGuiltFreeLeft).mockRejectedValueOnce(new Error('Server unavailable'))
    await refreshSidebar()
    await flushPromises()

    expect(wrapper.text()).toContain('$828 left')
    expect(wrapper.text()).toContain('Some amounts couldn’t load.')

    await wrapper.get('.menu-failed button').trigger('click')
    await flushPromises()
    expect(wrapper.find('.menu-failed').exists()).toBe(false)
  })

  it('keeps a closed section closed on the next page', async () => {
    const wrapper = await mountMenu()
    const section = wrapper.get('[aria-controls="menu-accounts"]')
    await section.trigger('click')
    expect(section.attributes('aria-expanded')).toBe('false')
    wrapper.unmount()

    const next = (await mountMenu()).get('[aria-controls="menu-accounts"]')
    expect(next.attributes('aria-expanded')).toBe('false')
    await next.trigger('click')
  })
})
