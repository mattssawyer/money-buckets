import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { createMemoryHistory, createRouter } from 'vue-router'
import AccountsPage from '../AccountsPage.vue'
import {
  createLinkToken,
  finishLinkSession,
  getAccounts,
  getTransactions,
  updateAccountTracking,
  type LinkSessionResult,
  type AccountTracking,
  type PlaidAccount,
  type PlaidTransaction,
} from '../../api/PlaidService'
import { getBalanceHistory, type BalanceHistory } from '../../api/InvestmentsService'

vi.mock('../../components/UserMenu.vue', () => ({ default: { template: '<div />' } }))
vi.mock('../../api/PlaidService', () => ({
  createLinkToken: vi.fn<() => Promise<string>>(),
  finishLinkSession: vi.fn<(linkToken: string) => Promise<LinkSessionResult>>(),
  removeItem: vi.fn<(itemId: string) => Promise<void>>(),
  getAccounts: vi.fn<() => Promise<PlaidAccount[]>>(),
  getTransactions: vi.fn<() => Promise<PlaidTransaction[]>>(),
  updateAccountTracking:
    vi.fn<(accountId: string, tracking: AccountTracking) => Promise<PlaidAccount>>(),
}))
vi.mock('../../api/InvestmentsService', () => ({
  getBalanceHistory: vi.fn<() => Promise<BalanceHistory>>(),
}))
enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
})

function account(accountId: string, overrides: Partial<PlaidAccount> = {}): PlaidAccount {
  return {
    account_id: accountId,
    balances: { available: null, current: 1000, iso_currency_code: 'USD', limit: null },
    mask: '1234',
    name: accountId,
    official_name: null,
    subtype: 'checking',
    type: 'depository',
    trackable: true,
    tracks_spending: true,
    counts_in_net_worth: true,
    share_percent: 100,
    ...overrides,
  }
}

const checking = account('Checking')
const joint = account('Joint', { mask: '9876', balances: { ...checking.balances, current: 3000 } })
const card = account('Card', {
  type: 'credit',
  subtype: 'credit card',
  balances: { ...checking.balances, current: 300.25 },
})
const ira = account('IRA', {
  type: 'investment',
  subtype: 'ira',
  trackable: false,
  tracks_spending: false,
})

const history: BalanceHistory = {
  net_worth: [],
  accounts: [
    {
      account_id: 'Checking',
      points: [
        { date: '2026-09-23', value: 800 },
        { date: '2026-09-24', value: 1000 },
      ],
    },
  ],
  accounts_added: [],
  accounts_dropped: [],
  left_out_of_net_worth: [],
}

let linkOptions: Parameters<Window['Plaid']['create']>[0]

function routerAt(path = '/accounts') {
  const history = createMemoryHistory()
  history.replace(path)
  return createRouter({
    history,
    routes: [
      { path: '/accounts', name: 'accounts', component: AccountsPage },
      { path: '/transactions', name: 'transactions', component: { template: '<p />' } },
    ],
  })
}

function mountPage(router = routerAt()) {
  return mount(AccountsPage, {
    global: {
      plugins: [[PrimeVue, { unstyled: true }], router],
      stubs: {
        AppSidebar: true,
        // Chart.js needs a real canvas, so assert on the points it's handed instead.
        BalanceChart: {
          props: ['points', 'label'],
          template: '<div class="chart-stub" :data-label="label">{{ points.length }} days</div>',
        },
        RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
    },
  })
}

function row(wrapper: VueWrapper, name: string) {
  const found = wrapper
    .findAll('.account-row')
    .find((element) => element.get('.account-name').text() === name)
  if (!found) throw new Error(`Account not found: ${name}`)
  return found
}

/** Picks an account from the list and gives its details. */
async function details(wrapper: VueWrapper, name: string) {
  await row(wrapper, name).trigger('click')
  await flushPromises()
  return wrapper.get('.details-panel')
}

function cell(panel: Awaited<ReturnType<typeof details>>, label: string) {
  return panel.get(`[data-label="${label}"]`)
}

function button(wrapper: VueWrapper, label: string) {
  const found = wrapper.findAll('button').find((element) => element.text() === label)
  if (!found) throw new Error(`Button not found: ${label}`)
  return found
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getAccounts).mockResolvedValue([checking, joint, card, ira])
  vi.mocked(getTransactions).mockResolvedValue([])
  vi.mocked(getBalanceHistory).mockResolvedValue(history)
  vi.mocked(createLinkToken).mockResolvedValue('link-token')
  vi.mocked(finishLinkSession).mockResolvedValue({ item_ids: ['new-item'], same_institution: [] })
  vi.stubGlobal('Plaid', {
    create: vi.fn<(options: typeof linkOptions) => unknown>((options: typeof linkOptions) => {
      linkOptions = options
      return { open: vi.fn<() => void>(), destroy: vi.fn<() => void>() }
    }),
  })
  vi.mocked(updateAccountTracking).mockImplementation(async (accountId, tracking) => ({
    ...[checking, joint, card, ira].find((each) => each.account_id === accountId)!,
    ...tracking,
  }))
})

describe('accounts page', () => {
  it('groups accounts by kind with what each holds or owes', async () => {
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.findAll('.group-heading h2').map((heading) => heading.text())).toEqual([
      'Bank accounts',
      'Investments',
      'Cards and loans',
    ])
    expect(wrapper.findAll('.group-total').map((total) => total.text())).toEqual([
      '$4,000',
      '$1,000',
      '$300 owed',
    ])
    expect(row(wrapper, 'Joint').get('.account-balance').text()).toBe('$3,000.00')
    // The kind adds nothing when it's the account's name.
    expect(row(wrapper, 'IRA').get('.account-detail').text()).toBe('••1234')
    expect((await details(wrapper, 'Card')).get('.details-balance').text()).toBe('$300.25 owed')
  })

  it('offers spending tracking only where spending can come from, and net worth everywhere', async () => {
    const wrapper = mountPage()
    await flushPromises()

    expect(
      cell(await details(wrapper, 'Card'), 'Spending')
        .find('input')
        .exists(),
    ).toBe(true)
    expect(
      cell(await details(wrapper, 'IRA'), 'Spending')
        .find('input')
        .exists(),
    ).toBe(false)
    expect(
      cell(await details(wrapper, 'IRA'), 'Net worth')
        .find('input')
        .exists(),
    ).toBe(true)
  })

  it('lists a shared account at your share, and says what an account is left out of', async () => {
    vi.mocked(getAccounts).mockResolvedValue([
      { ...checking, tracks_spending: false },
      { ...joint, share_percent: 60 },
      { ...card, counts_in_net_worth: false },
      { ...ira, counts_in_net_worth: false },
    ])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.findAll('.account-detail').map((detail) => detail.text())).toEqual([
      '••1234 · Not in spending',
      'Your\u00a060% of $3,000.00 ••9876',
      '••1234 · Not counted',
      'Credit card ••1234 · Not in net worth',
    ])
    expect(row(wrapper, 'Joint').get('.account-balance').text()).toBe('$1,800.00')
    // 1,000 and 60% of 3,000.
    expect(wrapper.get('.group-total').text()).toBe('$2,800')
    const panel = await details(wrapper, 'Joint')
    expect(panel.get('.details-balance').text()).toBe('$3,000.00')
    expect(panel.text()).toContain('Your 60% is $1,800.00')
  })

  it('shows the first account beside the list, then the one you pick', async () => {
    vi.mocked(getTransactions).mockResolvedValue([
      {
        transaction_id: 'coffee',
        account_id: 'Checking',
        name: 'Coffee',
        merchant_name: 'Blue Bottle',
        amount: 6.75,
        date: '2026-09-24',
        iso_currency_code: 'USD',
      } as PlaidTransaction,
    ])
    const router = routerAt()
    const wrapper = mountPage(router)
    await flushPromises()

    const panel = wrapper.get('.details-panel')
    expect(panel.attributes('aria-label')).toBe('Checking ••1234')
    expect(row(wrapper, 'Checking').attributes('aria-pressed')).toBe('true')
    expect(panel.get('.chart-stub').text()).toBe('2 days')
    expect(panel.text()).toContain('+$200.00 (+25%) in 3 months')
    expect(panel.get('.recent-list').text()).toContain('Blue Bottle')
    expect(getTransactions).toHaveBeenLastCalledWith(3, 'Checking')

    expect((await details(wrapper, 'Joint')).attributes('aria-label')).toBe('Joint ••9876')
    expect(getTransactions).toHaveBeenLastCalledWith(3, 'Joint')
    expect(wrapper.text()).toContain('Its history starts the next time your accounts sync.')

    await wrapper.get('[aria-label^="View all transactions"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/transactions?account=Joint')
  })

  it('shows the account its address asks for, and keeps the address on the one picked', async () => {
    const router = routerAt('/accounts?account=Card')
    const wrapper = mountPage(router)
    await flushPromises()
    expect(wrapper.get('.details-panel').attributes('aria-label')).toBe('Card ••1234')

    await details(wrapper, 'IRA')
    expect(router.currentRoute.value.query).toEqual({ account: 'IRA' })

    // All accounts, in the sidebar.
    await router.push('/accounts')
    await flushPromises()
    expect(wrapper.get('.details-panel').attributes('aria-label')).toBe('Checking ••1234')
  })

  it('opens an account’s details in a sheet on phones', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('.details-panel').exists()).toBe(false)
    await row(wrapper, 'Joint').trigger('click')

    const sheet = wrapper
      .findAllComponents({ name: 'Dialog' })
      .find((dialog) => dialog.props('visible'))
    expect(sheet).toBeDefined()
    expect(document.body.textContent).toContain('What it counts toward')
  })

  it('keeps the list and its switches when the history or transactions can’t be loaded', async () => {
    vi.mocked(getBalanceHistory).mockRejectedValue(new Error('Server unavailable'))
    vi.mocked(getTransactions).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountPage()
    await flushPromises()

    const panel = wrapper.get('.details-panel')
    expect(panel.text()).toContain('We couldn’t load this account’s history.')
    expect(panel.text()).toContain('We couldn’t load its transactions.')
    expect(cell(panel, 'Spending').find('input').exists()).toBe(true)

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()
    expect(panel.text()).toContain('No transactions yet.')
  })

  it('stops tracking spending from an account', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await cell(await details(wrapper, 'Checking'), 'Spending')
      .get('input')
      .setValue(false)
    await flushPromises()

    expect(updateAccountTracking).toHaveBeenCalledWith('Checking', {
      tracks_spending: false,
      counts_in_net_worth: true,
      share_percent: 100,
    })
    expect(
      cell(await details(wrapper, 'Checking'), 'Spending').get('input').element,
    ).toHaveProperty('checked', false)
  })

  it('leaves an account out of net worth', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await cell(await details(wrapper, 'IRA'), 'Net worth')
      .get('input')
      .setValue(false)
    await flushPromises()

    expect(updateAccountTracking).toHaveBeenCalledWith('IRA', {
      tracks_spending: false,
      counts_in_net_worth: false,
      share_percent: 100,
    })
  })

  it('shows a share only for shared accounts', async () => {
    vi.mocked(getAccounts).mockResolvedValue([checking, { ...joint, share_percent: 60 }])
    const wrapper = mountPage()
    await flushPromises()

    expect(
      cell(await details(wrapper, 'Checking'), 'Shared')
        .find('.share-field')
        .exists(),
    ).toBe(false)
    const jointShared = cell(await details(wrapper, 'Joint'), 'Shared')
    expect(jointShared.get('.switch').element).toHaveProperty('checked', true)
    expect(jointShared.get('.share-field input').element).toHaveProperty('value', '60')
  })

  it('marks an account as shared at an even split, then saves a new share', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await cell(await details(wrapper, 'Joint'), 'Shared')
      .get('.switch')
      .setValue(true)
    await flushPromises()

    expect(updateAccountTracking).toHaveBeenLastCalledWith('Joint', {
      tracks_spending: true,
      counts_in_net_worth: true,
      share_percent: 50,
    })
    const share = cell(await details(wrapper, 'Joint'), 'Shared').get('.share-field input')
    expect(share.element).toHaveProperty('value', '50')

    await share.setValue('60')
    await flushPromises()

    expect(updateAccountTracking).toHaveBeenLastCalledWith('Joint', {
      tracks_spending: true,
      counts_in_net_worth: true,
      share_percent: 60,
    })
  })

  it('counts the whole account again when it stops being shared', async () => {
    vi.mocked(getAccounts).mockResolvedValue([{ ...joint, share_percent: 50 }])
    const wrapper = mountPage()
    await flushPromises()

    await cell(await details(wrapper, 'Joint'), 'Shared')
      .get('.switch')
      .setValue(false)
    await flushPromises()

    expect(updateAccountTracking).toHaveBeenCalledWith('Joint', {
      tracks_spending: true,
      counts_in_net_worth: true,
      share_percent: 100,
    })
    expect(
      cell(await details(wrapper, 'Joint'), 'Shared')
        .find('.share-field')
        .exists(),
    ).toBe(false)
  })

  it('ignores a share outside 1 to 99 percent', async () => {
    vi.mocked(getAccounts).mockResolvedValue([{ ...joint, share_percent: 50 }])
    const wrapper = mountPage()
    await flushPromises()

    const share = cell(await details(wrapper, 'Joint'), 'Shared').get('.share-field input')
    await share.setValue('100')
    await flushPromises()

    expect(updateAccountTracking).not.toHaveBeenCalled()
    expect(share.element).toHaveProperty('value', '50')
  })

  it('puts a change back and says so when it can\u2019t be saved', async () => {
    vi.mocked(updateAccountTracking).mockRejectedValue(new Error('Server unavailable'))
    const wrapper = mountPage()
    await flushPromises()

    await cell(await details(wrapper, 'Joint'), 'Net worth')
      .get('input')
      .setValue(false)
    await flushPromises()

    expect(cell(await details(wrapper, 'Joint'), 'Net worth').get('input').element).toHaveProperty(
      'checked',
      true,
    )
    expect(wrapper.text()).toContain('We couldn’t save the change to Joint ••9876. Try again.')
  })

  it('saves one change at a time for an account and ends on the latest choice', async () => {
    const responses: Array<(saved: PlaidAccount) => void> = []
    vi.mocked(updateAccountTracking).mockImplementation(
      (_accountId, tracking) =>
        new Promise((resolve) => responses.push(() => resolve({ ...joint, ...tracking }))),
    )
    const wrapper = mountPage()
    await flushPromises()

    await cell(await details(wrapper, 'Joint'), 'Net worth')
      .get('input')
      .setValue(false)
    await cell(await details(wrapper, 'Joint'), 'Spending')
      .get('input')
      .setValue(false)
    await flushPromises()

    // The second change waits for the first save instead of racing it.
    expect(updateAccountTracking).toHaveBeenCalledTimes(1)
    expect(cell(await details(wrapper, 'Joint'), 'Spending').get('input').element).toHaveProperty(
      'checked',
      false,
    )

    responses[0]!(joint)
    await flushPromises()

    expect(updateAccountTracking).toHaveBeenCalledTimes(2)
    expect(updateAccountTracking).toHaveBeenLastCalledWith('Joint', {
      tracks_spending: false,
      counts_in_net_worth: false,
      share_percent: 100,
    })
    // The first response came back before the second change was sent, and didn't undo it.
    expect(cell(await details(wrapper, 'Joint'), 'Spending').get('input').element).toHaveProperty(
      'checked',
      false,
    )

    responses[1]!(joint)
    await flushPromises()

    expect(updateAccountTracking).toHaveBeenCalledTimes(2)
    expect(cell(await details(wrapper, 'Joint'), 'Spending').get('input').element).toHaveProperty(
      'checked',
      false,
    )
    expect(cell(await details(wrapper, 'Joint'), 'Net worth').get('input').element).toHaveProperty(
      'checked',
      false,
    )
  })

  it("keeps an account's error while another account saves", async () => {
    vi.mocked(updateAccountTracking).mockImplementation(async (accountId, tracking) => {
      if (accountId === 'Joint') throw new Error('Server unavailable')
      return { ...checking, ...tracking }
    })
    const wrapper = mountPage()
    await flushPromises()

    await cell(await details(wrapper, 'Joint'), 'Net worth')
      .get('input')
      .setValue(false)
    await flushPromises()
    await cell(await details(wrapper, 'Checking'), 'Net worth')
      .get('input')
      .setValue(false)
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t save the change to Joint ••9876. Try again.')
    expect(wrapper.text()).not.toContain('save the change to Checking')
  })

  it('connects an account from the page and lists it', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()
    expect(createLinkToken).toHaveBeenCalledOnce()
    expect(button(wrapper, 'Connecting…').attributes('disabled')).toBeDefined()

    vi.mocked(getAccounts).mockResolvedValue([checking, joint, card, ira, account('Savings')])
    // Link hands over the banks it added when it closes, not one at a time.
    linkOptions.onEvent?.('HANDOFF', {})
    await flushPromises()

    expect(finishLinkSession).toHaveBeenCalledWith('link-token')
    expect(row(wrapper, 'Savings').exists()).toBe(true)
    expect(button(wrapper, 'Add an account').attributes('disabled')).toBeUndefined()
  })

  it('warns when the linked bank was already connected', async () => {
    vi.mocked(finishLinkSession).mockResolvedValue({
      item_ids: ['new-item'],
      same_institution: [
        {
          item_id: 'chase',
          institution_id: null,
          institution_name: 'Chase',
          investments: false,
          investments_available: true,
          reconnect: null,
        },
      ],
    })
    const wrapper = mountPage()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()
    linkOptions.onSuccess('public-token', {})
    await flushPromises()

    expect(wrapper.text()).toContain('You already had Chase connected')
  })

  it('says so when an account can’t be connected', async () => {
    vi.mocked(finishLinkSession).mockRejectedValue(new Error('Server unavailable'))
    const wrapper = mountPage()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()
    linkOptions.onSuccess('public-token', {})
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t connect that account. Please try again.')
  })

  it('changes nothing when the user closes Link without adding a bank', async () => {
    vi.mocked(finishLinkSession).mockResolvedValue({ item_ids: [], same_institution: [] })
    const wrapper = mountPage()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()
    linkOptions.onExit(null, {})
    await flushPromises()

    expect(wrapper.text()).not.toContain('We couldn’t connect')
    expect(button(wrapper, 'Add an account').attributes('disabled')).toBeUndefined()
  })

  it('offers to connect an account when nothing is connected', async () => {
    vi.mocked(getAccounts).mockResolvedValue([])
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('No accounts yet')
    const buttons = wrapper.findAll('button').filter((b) => b.text() === 'Add an account')
    expect(buttons).toHaveLength(1)
    await buttons[0]!.trigger('click')
    await flushPromises()
    expect(window.Plaid.create).toHaveBeenCalled()
  })

  it('offers to try again when accounts fail to load', async () => {
    vi.mocked(getAccounts).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t load your accounts.')
    const retry = wrapper.findAll('button').find((element) => element.text() === 'Try again')!
    await retry.trigger('click')
    await flushPromises()

    expect(wrapper.findAll('.account-row')).toHaveLength(4)
  })
})
