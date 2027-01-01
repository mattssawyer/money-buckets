import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { nextTick } from 'vue'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed } from 'vue'
import PrimeVue from 'primevue/config'
import { routerKey, type Router } from 'vue-router'
import HomePage from '../HomePage.vue'
import SpendingRing from '../../components/SpendingRing.vue'
import {
  createLinkToken,
  finishLinkSession,
  getAccounts,
  getLinkedItemIds,
  getSpendingByBucket,
  getTransactions,
  getRecurringTransactions,
  getRecurringCandidates,
  answerRecurringCandidate,
  undoRecurringAnswer,
  correctPayee,
  removeItem,
  type PlaidAccount,
  type PlaidTransaction,
  type RecurringCandidate,
  type RecurringStream,
  type SpendingByBucket,
} from '../../api/PlaidService'
import {
  answerPlanChanges,
  getGuiltFreeLeft,
  getSpendingPlan,
  undoPlanChange,
  type GuiltFreeLeftResponse,
  type SpendingPlanResponse,
} from '../../api/SpendingPlanService'
import { getBalanceHistory, type BalanceHistory } from '../../api/InvestmentsService'
import { periodName, periodRange } from '../../spending/period'
import { evaluationResponse } from '../../spendingPlan/__tests__/evaluationFixture'
import { fromSaved } from '../../spendingPlan/savedPlan'

vi.mock('../../api/SpendingPlanService', () => ({
  getSpendingPlan: vi.fn<() => Promise<SpendingPlanResponse | null>>(),
  answerPlanChanges: vi.fn<typeof answerPlanChanges>(),
  undoPlanChange: vi.fn<typeof undoPlanChange>(),
  getPlanChanges: vi.fn<() => Promise<null>>(),
  getPlanCheckIn: vi.fn<() => Promise<null>>(),
  getGuiltFreeLeft:
    vi.fn<(range: { start: string; end: string }) => Promise<GuiltFreeLeftResponse | null>>(),
}))
vi.mock('../../api/InvestmentsService', () => ({
  getBalanceHistory: vi.fn<(from?: string) => Promise<BalanceHistory>>(),
}))
vi.mock('../../api/PlaidService', () => ({
  createLinkToken: vi.fn<() => void>(),
  finishLinkSession: vi.fn<() => void>(),
  getAccounts: vi.fn<() => void>(),
  getLinkedItemIds: vi.fn<() => void>(),
  getSpendingByBucket: vi.fn<() => void>(),
  getTransactions: vi.fn<() => void>(),
  getTransactionPage: vi.fn<() => void>(),
  getRecurringTransactions: vi.fn<() => void>(),
  getRecurringCandidates: vi.fn<(accountId?: string) => Promise<RecurringCandidate[]>>(),
  answerRecurringCandidate:
    vi.fn<(candidate: RecurringCandidate, confirmed: boolean) => Promise<void>>(),
  undoRecurringAnswer: vi.fn<(candidate: RecurringCandidate) => Promise<void>>(),
  removeItem: vi.fn<() => void>(),
  getPayeeTransactions: vi.fn(async () => ({ transactions: [], total: 0 })),
  correctPayee: vi.fn<() => void>(),
  undoPayeeCorrection: vi.fn<() => void>(),
}))
const auth = vi.hoisted(() => ({
  user: null as { firstName: string | null; email: string } | null,
}))
vi.mock('../../auth', () => ({
  useAuth: () => ({ user: computed(() => auth.user) }),
}))
vi.mock('../../components/UserMenu.vue', () => ({ default: { template: '<div />' } }))

// The plan editor is covered by its own tests; here it only needs to open and report a save.
vi.mock('../../components/SpendingPlanDialog.vue', () => ({
  default: {
    name: 'SpendingPlanDialog',
    props: ['visible', 'header', 'saved', 'replacing', 'focusBuffer'],
    emits: ['update:visible', 'saved'],
    template: '<div />',
  },
}))
enableAutoUnmount(afterEach)

const checking: PlaidAccount = {
  account_id: 'checking',
  balances: { current: 1250.5, available: 1200, iso_currency_code: 'USD', limit: null },
  mask: '1234',
  name: 'Checking',
  official_name: null,
  subtype: 'checking',
  type: 'depository',
  trackable: true,
  tracks_spending: true,
  counts_in_net_worth: true,
  share_percent: 100,
}

const savings: PlaidAccount = {
  account_id: 'savings',
  balances: { current: 8400, available: 8400, iso_currency_code: 'USD', limit: null },
  mask: '5678',
  name: 'Savings',
  official_name: null,
  subtype: 'savings',
  type: 'depository',
  trackable: true,
  tracks_spending: true,
  counts_in_net_worth: true,
  share_percent: 100,
}

const coffee: PlaidTransaction = {
  transaction_id: 'txn-1',
  account_id: 'checking',
  amount: 4.75,
  iso_currency_code: 'USD',
  date: '2026-09-17',
  name: 'COFFEE SHOP',
  merchant_name: 'Coffee Shop',
  logo_url: null,
  pending: false,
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

const spending: SpendingByBucket = {
  start: '2026-09-01',
  end: '2026-09-30',
  total: 1844.5,
  buckets: [
    {
      bucket: 'FIXED_COSTS',
      amount: 1532.5,
      categories: [
        {
          category: 'RENT_AND_UTILITIES',
          amount: 1450,
          transactions: [
            {
              ...coffee,
              transaction_id: 'rent',
              amount: 1450,
              merchant_name: 'Landlord',
              date: '2026-09-01',
            },
          ],
        },
        {
          category: 'FOOD_AND_DRINK',
          amount: 82.5,
          transactions: [
            {
              ...coffee,
              transaction_id: 'groceries-2',
              amount: 60,
              merchant_name: 'Whole Foods',
              date: '2026-09-14',
            },
            {
              ...coffee,
              transaction_id: 'groceries-1',
              amount: 22.5,
              merchant_name: "Trader Joe's",
              date: '2026-09-03',
            },
          ],
        },
      ],
    },
    {
      bucket: 'GUILT_FREE',
      amount: 12,
      categories: [
        { category: 'FOOD_AND_DRINK', amount: 12, transactions: [{ ...coffee, amount: 12 }] },
      ],
    },
    {
      bucket: 'SAVINGS',
      amount: 300,
      categories: [
        {
          category: 'TRANSFER_OUT',
          amount: 300,
          transactions: [
            { ...coffee, transaction_id: 'to-savings', amount: 300, merchant_name: 'Ally' },
          ],
        },
      ],
    },
  ],
}

const rent: RecurringStream = {
  stream_id: 'stream-rent',
  account_id: 'checking',
  merchant_name: 'Landlord',
  description: 'RENT',
  amount: 1450,
  iso_currency_code: 'USD',
  frequency: 'MONTHLY',
  frequency_set: false,
  next_date: '2026-10-01',
  last_date: '2026-09-01',
  is_inflow: false,
  category: 'RENT_AND_UTILITIES',
  category_detailed: 'RENT_AND_UTILITIES_RENT',
  share_percent: 100,
  plan_bucket: null,
  plan_line: null,
  kind: null,
  merchant_key: null,
  status: 'DETECTED',
}

let linkOptions: Parameters<Window['Plaid']['create']>[0]

/** What the spending ring is handed: each bucket and its amount. */
function ringSlices(wrapper: VueWrapper) {
  return wrapper
    .getComponent(SpendingRing)
    .props('slices')
    .map(({ key, amount }) => [key, amount])
}

const push = vi.fn<Router['push']>()

function mountHome() {
  return mount(HomePage, {
    global: {
      provide: { [routerKey as symbol]: { push } },
      plugins: [[PrimeVue, { unstyled: true }]],
      stubs: {
        teleport: true,
        AppSidebar: true,
        RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
    },
  })
}

/** Daily balances from Sep 1, 2026 for each account. */
function historyOf(balances: Record<string, number[]>): BalanceHistory {
  return {
    net_worth: [],
    accounts: Object.entries(balances).map(([account_id, values]) => ({
      account_id,
      points: values.map((value, index) => ({
        date: `2026-09-${String(index + 1).padStart(2, '0')}`,
        value,
      })),
    })),
    accounts_added: [],
    accounts_dropped: [],
    left_out_of_net_worth: [],
  }
}

function button(wrapper: VueWrapper, label: string) {
  const result = wrapper.findAll('button').find((element) => element.text() === label)
  if (!result) throw new Error(`Button not found: ${label}`)
  return result
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  auth.user = { firstName: 'Ada', email: 'ada@example.com' }
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn<() => void>(),
      removeListener: vi.fn<() => void>(),
      addEventListener: vi.fn<() => void>(),
      removeEventListener: vi.fn<() => void>(),
      dispatchEvent: vi.fn<() => void>(),
    })),
  )
  vi.mocked(getLinkedItemIds).mockResolvedValue([])
  vi.mocked(getAccounts).mockResolvedValue([checking])
  vi.mocked(getTransactions).mockResolvedValue([coffee])
  vi.mocked(getSpendingByBucket).mockResolvedValue(spending)
  vi.mocked(getRecurringTransactions).mockResolvedValue([rent])
  vi.mocked(getRecurringCandidates).mockResolvedValue([])
  vi.mocked(getBalanceHistory).mockResolvedValue(historyOf({}))
  // A saved plan with nothing filled in yet.
  vi.mocked(getSpendingPlan).mockResolvedValue({
    account_id: null,
    take_home: null,
    gross_pay: null,
    fixed_cost_buffer_percent: 0,
    lines: [],
    updated_at: '2026-10-01T00:00:00Z',
    evaluation: evaluationResponse(),
  })
  // Without take-home pay the plan leaves nothing planned for guilt-free spending.
  vi.mocked(getGuiltFreeLeft).mockResolvedValue({
    planned: null,
    spent: 0,
    left: null,
    unsorted: 0,
  })
  vi.mocked(createLinkToken).mockResolvedValue('link-token')
  vi.mocked(finishLinkSession).mockResolvedValue({ item_ids: ['saved-item'], same_institution: [] })
  vi.stubGlobal('Plaid', {
    create: vi.fn<(options: typeof linkOptions) => unknown>((options: typeof linkOptions) => {
      linkOptions = options
      return { open: vi.fn<() => void>(), destroy: vi.fn<() => void>() }
    }),
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('homepage balances', () => {
  it('waits for saved connections before showing onboarding', async () => {
    const wrapper = mountHome()
    expect(wrapper.text()).not.toContain('Add your first account')
    expect(wrapper.find('[aria-label="Loading balances"]').exists()).toBe(true)

    await flushPromises()

    expect(wrapper.text()).toContain('Add your first account')
  })

  it('holds Add an account until the linked accounts load, so a new link isn’t overwritten', async () => {
    vi.mocked(getLinkedItemIds).mockReturnValue(new Promise(() => {}))
    const wrapper = mountHome()
    await flushPromises()

    expect(button(wrapper, 'Add an account').attributes('disabled')).toBeDefined()
  })

  it('asks for accounts and every card at once instead of one after another', async () => {
    vi.mocked(getLinkedItemIds).mockReturnValue(new Promise(() => {}))
    vi.mocked(getAccounts).mockReturnValue(new Promise(() => {}))
    mountHome()
    await flushPromises()

    expect(getAccounts).toHaveBeenCalledOnce()
    expect(getTransactions).toHaveBeenCalledOnce()
    expect(getSpendingByBucket).toHaveBeenCalledOnce()
    expect(getRecurringTransactions).toHaveBeenCalledOnce()
  })

  it('loads the remembered account alongside the account list', async () => {
    localStorage.setItem('abacus.selectedAccountId', 'savings')
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([checking, savings])
    mountHome()
    await flushPromises()

    expect(getTransactions).toHaveBeenCalledTimes(1)
    expect(getTransactions).toHaveBeenCalledWith(25, 'savings')
  })

  it('loads again for all accounts when the remembered one is no longer tracked', async () => {
    localStorage.setItem('abacus.selectedAccountId', 'closed-account')
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([checking, savings])
    const wrapper = mountHome()
    await flushPromises()

    expect(getTransactions).toHaveBeenLastCalledWith(25, undefined)
    expect(wrapper.get('.transaction-name').text()).toBe('Coffee Shop')
  })

  it('restores a saved connection and displays its current balance', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    expect(getAccounts).toHaveBeenCalledOnce()
    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
    expect(wrapper.get('.balance-card').text()).toContain('Balance')
    expect(wrapper.get('.balance-card').text()).toContain('$1,250.50')
    expect(wrapper.text()).not.toContain('Add your first account')
  })

  it('offers to remove the older connection when an institution is linked again', async () => {
    vi.mocked(finishLinkSession).mockResolvedValue({
      item_ids: ['new-item'],
      same_institution: [
        {
          item_id: 'saved-item',
          institution_id: null,
          institution_name: 'Fidelity',
          investments: false,
          investments_available: true,
          reconnect: null,
        },
      ],
    })
    const wrapper = mountHome()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()
    linkOptions.onSuccess('public-token', {})
    await flushPromises()

    expect(wrapper.text()).toContain('You already had Fidelity connected')
    await button(wrapper, 'Remove the older connection').trigger('click')
    await flushPromises()

    expect(removeItem).toHaveBeenCalledWith('saved-item')
    expect(wrapper.text()).not.toContain('You already had Fidelity connected')
    expect(getLinkedItemIds).toHaveBeenCalledTimes(2)
  })

  it('offers all tracked accounts together and each one to pick from', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([
      checking,
      savings,
      {
        ...checking,
        account_id: 'ira',
        name: 'Roth IRA',
        type: 'investment',
        subtype: 'roth',
        trackable: false,
        tracks_spending: false,
      },
    ])
    const wrapper = mountHome()
    await flushPromises()

    const options = wrapper.findAll('.account-select option').map((option) => option.text())
    expect(options).toEqual(['All tracked accounts', 'Checking ••1234', 'Savings ••5678'])
  })

  it('says so when no account is tracked, and links to choosing them', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([
      {
        ...checking,
        account_id: 'ira',
        name: 'Roth IRA',
        type: 'investment',
        subtype: 'roth',
        trackable: false,
        tracks_spending: false,
      },
    ])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.text()).toContain('You’re not tracking spending from any account yet.')
    expect(wrapper.get('.account-notice a').attributes('href')).toBe('/accounts')
    expect(wrapper.findAll('button').some((element) => element.text() === 'Try again')).toBe(false)
  })

  it('offers a lone shared account so its share can be seen', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([
      { ...checking, account_id: 'joint', name: 'Joint', share_percent: 50 },
    ])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$0.00')
    await wrapper.get('.account-select').setValue('joint')
    expect(wrapper.get('.balance-amount').text()).toBe('$625.25')
  })

  it('leaves shared accounts out of the balance and takes card balances away', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([
      checking,
      { ...savings, account_id: 'joint', name: 'Joint', share_percent: 50 },
      {
        ...checking,
        account_id: 'card',
        name: 'Card',
        type: 'credit',
        subtype: 'credit card',
        balances: { ...checking.balances, current: 250.5 },
      },
    ])
    const wrapper = mountHome()
    await flushPromises()

    // 1,250.50 - 250.50; the joint account's money is set aside for shared bills.
    expect(wrapper.get('.balance-amount').text()).toBe('$1,000.00')
    expect(wrapper.find('.balance-card [aria-label="About your balance"]').exists()).toBe(true)

    await wrapper.get('.account-select').setValue('joint')
    expect(wrapper.get('.balance-amount').text()).toBe('$4,200.00')
    expect(wrapper.find('.balance-card [aria-label="About your balance"]').exists()).toBe(false)
  })

  it('replaces onboarding with the balance after Link succeeds', async () => {
    const wrapper = mountHome()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()

    linkOptions.onEvent?.('HANDOFF', {})
    await flushPromises()

    expect(finishLinkSession).toHaveBeenCalledWith('link-token')
    expect(wrapper.text()).not.toContain('Add your first account')
    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
  })

  it('saves the banks added before Link closed on an error', async () => {
    const wrapper = mountHome()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()

    linkOptions.onExit({ error_code: 'INSTITUTION_DOWN' }, {})
    await flushPromises()

    expect(finishLinkSession).toHaveBeenCalledOnce()
    expect(wrapper.text()).not.toContain('We couldn’t connect your account')
    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
  })

  it('says so when Link fails before any bank was added', async () => {
    vi.mocked(finishLinkSession).mockResolvedValue({ item_ids: [], same_institution: [] })
    const wrapper = mountHome()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()

    linkOptions.onExit({ error_code: 'INSTITUTION_DOWN' }, {})
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t connect your account. Please try again.')
  })

  it('keeps a newly saved connection when balances fail and retries without relinking', async () => {
    const wrapper = mountHome()
    await flushPromises()
    vi.mocked(getAccounts).mockRejectedValueOnce(new Error('Plaid unavailable'))
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()
    linkOptions.onSuccess('public-token', {})
    await flushPromises()

    expect(wrapper.text()).not.toContain('Add your first account')
    expect(wrapper.text()).toContain('We couldn’t load your accounts.')
    expect(wrapper.text()).not.toContain('finish connecting')
    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
    expect(finishLinkSession).toHaveBeenCalledOnce()
  })

  it('does not show onboarding if the saved connections request fails', async () => {
    vi.mocked(getLinkedItemIds).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t load your connected accounts.')
    expect(wrapper.text()).not.toContain('Add your first account')
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()
    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
  })

  it('retries saving the same Link session instead of relinking', async () => {
    vi.mocked(finishLinkSession).mockRejectedValueOnce(new Error('Plaid unavailable'))
    const wrapper = mountHome()
    await flushPromises()
    await button(wrapper, 'Add an account').trigger('click')
    await flushPromises()
    linkOptions.onSuccess('public-token', {})
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t finish connecting your account.')

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()

    expect(finishLinkSession).toHaveBeenLastCalledWith('link-token')
    expect(finishLinkSession).toHaveBeenCalledTimes(2)
    expect(createLinkToken).toHaveBeenCalledOnce()
    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
  })

  it('shows an unavailable balance instead of treating a null balance as zero', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([
      { ...checking, balances: { ...checking.balances, current: null, available: null } },
    ])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('—')
    expect(wrapper.get('.balance-amount').attributes('aria-label')).toBe('Balance unavailable')
    expect(wrapper.text()).not.toContain('$0.00')
  })
})

describe('homepage greeting', () => {
  afterEach(() => vi.useRealTimers())

  it('charts the balance over time, ending on the balance shown', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getBalanceHistory).mockResolvedValue(
      historyOf({ checking: Array.from({ length: 20 }, (_, day) => 1000 + day) }),
    )
    const wrapper = mountHome()
    await flushPromises()

    expect(getBalanceHistory).toHaveBeenCalledOnce()
    expect(wrapper.get('.change-chip').text()).toMatch(/^Up\s*\$251\s*19 days$/)
    expect(wrapper.get('.balance-timeline svg').attributes('aria-label')).toContain('to $1,250.50')
  })

  it('keeps the balance over time when a card has just been added', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const card = {
      ...checking,
      account_id: 'card',
      name: 'Visa',
      type: 'credit',
      balances: { ...checking.balances, current: 250.5, available: null },
    }
    vi.mocked(getAccounts).mockResolvedValue([checking, card])
    vi.mocked(getBalanceHistory).mockResolvedValue(
      historyOf({ checking: Array.from({ length: 20 }, () => 1000.5) }),
    )
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toContain('$1,000.00')
    expect(wrapper.find('.balance-trend-missing').exists()).toBe(false)
    expect(wrapper.find('.balance-timeline').exists()).toBe(true)
    // Checking went up 250 since; what the card owed when it was added isn't a drop.
    expect(wrapper.get('.change-chip').text()).toMatch(/^Up\s*\$250\s*19 days$/)
  })

  it('says what known bills leave until payday, and what a day ahead comes to', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 8, 20, 9, 0))
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getBalanceHistory).mockResolvedValue(
      historyOf({ checking: Array.from({ length: 20 }, () => 1000) }),
    )
    const phone = { ...rent, stream_id: 'phone', merchant_name: 'Phone', amount: 50 }
    const pay = { ...phone, stream_id: 'pay', merchant_name: 'Acme', category: 'INCOME' }
    vi.mocked(getRecurringTransactions).mockResolvedValue([
      { ...phone, next_date: '2026-09-22' },
      { ...pay, amount: -2000, is_inflow: true, next_date: '2026-09-25' },
    ])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-ahead').text()).toMatch(
      /^\$1,201\s+left after known bills,\s+until payday Sep 25/,
    )

    wrapper
      .getComponent({ name: 'BalanceTimeline' })
      .vm.$emit('point', { date: '2026-09-22', value: 1200.5, events: ['Phone'] })
    await flushPromises()
    expect(wrapper.get('.balance-ahead').text()).toBe('Sep 22 · Phone')
  })

  it('says when what’s coming up could not load, instead of there being no bills', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockRejectedValue(new Error('Server unavailable'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-ahead').text()).toBe('We couldn’t load what’s coming up.')
  })

  it('leaves the trend out until there are two weeks of balances', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getBalanceHistory).mockResolvedValue(
      historyOf({ checking: Array.from({ length: 13 }, () => 1000) }),
    )
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
    expect(wrapper.find('.balance-timeline').exists()).toBe(false)
    expect(wrapper.get('.balance-trend-missing').text()).toContain('after two weeks')
    expect(wrapper.find('.change-chip').exists()).toBe(false)
  })

  it('says when the balance over time could not load, and tries again', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getBalanceHistory).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
    expect(wrapper.get('.balance-trend-missing').text()).toContain('We couldn’t load')

    await wrapper.get('.balance-trend-missing button').trigger('click')
    await flushPromises()
    expect(getBalanceHistory).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).not.toContain('We couldn’t load your balance over time.')
  })

  it('greets the signed-in user for the current time of day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 8, 18, 9, 0))
    const morning = mountHome()
    await flushPromises()
    expect(morning.get('h1').text()).toBe('Good morning, Ada')

    vi.setSystemTime(new Date(2026, 8, 18, 20, 0))
    const evening = mountHome()
    await flushPromises()
    expect(evening.get('h1').text()).toBe('Good evening, Ada')
  })

  it('drops the name rather than guessing when the sign-in has no first name', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 8, 18, 9, 0))
    auth.user = { firstName: null, email: 'a.b@example.com' }
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Good morning')
  })

  it('greets without a name while the sign-in is still loading', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 8, 18, 14, 0))
    auth.user = null
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Good afternoon')
  })
})

describe('homepage recent transactions', () => {
  it('falls back when a transaction has no merchant or name', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getTransactions).mockResolvedValue([{ ...coffee, merchant_name: '', name: null }])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.transactions-card .transaction-name').text()).toBe('Transaction')
  })

  it('lists recent transactions with money leaving the account as negative', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    expect(getTransactions).toHaveBeenCalledWith(25, undefined)
    expect(wrapper.get('.transaction-name').text()).toBe('Coffee Shop')
    expect(wrapper.get('.transaction-amount').text()).toBe('-$4.75')
    expect(wrapper.get('.transaction-meta').text()).toBe('Guilt-free spending')
    expect(wrapper.get('.transaction-date').text()).toBe('Sep 17')
  })

  it('shows a refund as a positive amount', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getTransactions).mockResolvedValue([{ ...coffee, amount: -4.75 }])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.transaction-amount').text()).toBe('+$4.75')
  })

  it('keeps balances visible when transactions fail to load', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getTransactions).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
    expect(wrapper.text()).toContain('We couldn’t load your recent transactions.')
  })

  it('goes to every transaction, whatever that page was narrowed to last', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('.transactions-card .view-all-button').trigger('click')

    expect(push).toHaveBeenCalledWith({ name: 'transactions', query: { show: 'all' } })
  })

  it('offers no full view until there are transactions', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getTransactions).mockResolvedValue([])
    const wrapper = mountHome()
    await flushPromises()

    // The recurring card has a "View all" of its own.
    const card = wrapper.get('.transactions-card')
    expect(card.findAll('button').some((element) => element.text() === 'View all')).toBe(false)
  })
})

describe('homepage transaction editing', () => {
  it('opens a recent transaction and reloads the cards after a change', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('.transactions-card .transaction-button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Every Coffee Shop transaction')

    vi.mocked(getTransactions).mockClear()
    await wrapper.get('.setting select').setValue('FIXED_COSTS')
    await flushPromises()

    expect(correctPayee).toHaveBeenCalledWith('coffee shop', 'FIXED_COSTS', null)
    expect(getTransactions).toHaveBeenCalledOnce()
  })
})

describe('homepage spending breakdown', () => {
  it('charts each bucket', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    expect(ringSlices(wrapper)).toEqual([
      ['FIXED_COSTS', 1532.5],
      ['GUILT_FREE', 12],
      ['SAVINGS', 300],
    ])
    expect(wrapper.get('[aria-label="Spending period"]').element).toHaveProperty(
      'value',
      'THIS_MONTH',
    )
    const buckets = wrapper.findAll('.spending-legend > li > button').map((row) => row.text())
    expect(buckets).toEqual(['Fixed costs$1,533', 'Guilt-free spending$12', 'Savings$300'])
    expect(wrapper.get('.spending-total-amount').text()).toBe('$1,845')
  })

  it('shows a bucket in the middle of the ring once the pointer settles on it', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => void vi.useRealTimers())
    const settle = async () => {
      vi.advanceTimersByTime(200)
      await nextTick()
    }
    const label = () => wrapper.get('.spending-total-label').text()
    const rows = wrapper.findAll('.spending-legend > li > button')
    const point = (row: number, type: string) => rows[row]!.trigger(type, { pointerType: 'mouse' })

    // Passing over a bucket leaves the total alone.
    await point(1, 'pointerenter')
    await point(1, 'pointerleave')
    await settle()
    expect(label()).toBe('out this month')

    await point(2, 'pointerenter')
    expect(label()).toBe('out this month')
    await settle()
    expect(label()).toBe('Savings')
    expect(wrapper.get('.spending-total-amount').text()).toBe('$300')

    // The total doesn't show in between when moving on to the next bucket.
    await point(2, 'pointerleave')
    expect(label()).toBe('Savings')
    await point(0, 'pointerenter')
    await settle()
    expect(label()).toBe('Fixed costs')

    await point(0, 'pointerleave')
    await settle()
    expect(label()).toBe('out this month')
  })

  it('breaks each bucket down by Plaid category, closed at first', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    const fixedCosts = wrapper.get('.spending-legend > li')
    const toggle = fixedCosts.get('button')
    const panel = wrapper.get(`#${toggle.attributes('aria-controls')}`)
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(panel.attributes('inert')).toBeDefined()

    await toggle.trigger('click')

    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(panel.attributes('inert')).toBeUndefined()
    const categories = fixedCosts.findAll('.spending-category-row').map((row) => row.text())
    expect(categories).toEqual(['Rent & utilities$1,450', 'Food & drink$83'])
    expect(wrapper.get('[aria-label="Savings by category"] .spending-category-row').text()).toBe(
      'Transfers out$300',
    )
  })

  it('lists the transactions behind a category when it opens', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    const fixedCosts = wrapper.get('.spending-legend > li')
    const food = fixedCosts.findAll('.spending-categories > li')[1]!
    const toggle = food.get('button')
    expect(toggle.attributes('aria-expanded')).toBe('false')

    await toggle.trigger('click')

    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(
      wrapper.get(`#${toggle.attributes('aria-controls')}`).attributes('inert'),
    ).toBeUndefined()
    const rows = food.findAll('.spending-transaction-row').map((row) => row.text())
    expect(rows).toEqual(['Whole FoodsSep 14$60.00', "Trader Joe'sSep 3$22.50"])
    // Opening a category leaves its siblings closed.
    const rent = fixedCosts.findAll('.spending-categories > li')[0]!
    expect(rent.get('button').attributes('aria-expanded')).toBe('false')
  })

  it("shows the user's part of a transaction from a shared account", async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingByBucket).mockResolvedValue({
      ...spending,
      total: 1000,
      buckets: [
        {
          bucket: 'FIXED_COSTS',
          amount: 1000,
          categories: [
            {
              category: 'RENT_AND_UTILITIES',
              amount: 1000,
              transactions: [
                {
                  ...coffee,
                  transaction_id: 'rent',
                  account_id: 'joint',
                  amount: 2000,
                  merchant_name: 'Landlord',
                  date: '2026-09-01',
                  share_percent: 50,
                },
              ],
            },
          ],
        },
      ],
    })
    const wrapper = mountHome()
    await flushPromises()

    const rent = wrapper.get('.spending-categories > li')
    await rent.get('button').trigger('click')

    expect(rent.findAll('.spending-transaction-row').map((row) => row.text())).toEqual([
      'LandlordSep 1 · Your 50%$1,000.00',
    ])
  })

  it('labels categories Plaid adds later without a hardcoded name', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingByBucket).mockResolvedValue({
      ...spending,
      total: 40,
      buckets: [
        {
          bucket: 'GUILT_FREE',
          amount: 40,
          categories: [
            { category: 'DIGITAL_ASSETS', amount: 40, transactions: [{ ...coffee, amount: 40 }] },
          ],
        },
      ],
    })
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.spending-category-row').text()).toContain('Digital Assets')
  })

  it('checks back until new transactions are sorted', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingByBucket).mockResolvedValueOnce({
      ...spending,
      buckets: [
        ...spending.buckets,
        {
          bucket: 'UNSORTED',
          amount: 45,
          categories: [
            { category: 'TRAVEL', amount: 45, transactions: [{ ...coffee, amount: 45 }] },
          ],
        },
      ],
    })
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.spending-legend').text()).toContain('Not sorted yet')

    await vi.advanceTimersByTimeAsync(4000)
    await flushPromises()

    expect(getSpendingByBucket).toHaveBeenCalledTimes(2)
    expect(wrapper.get('.spending-legend').text()).not.toContain('Not sorted yet')
    vi.useRealTimers()
  })

  it('leaves the chart alone when a check back finds nothing new', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const waiting: SpendingByBucket = {
      ...spending,
      buckets: [
        ...spending.buckets,
        {
          bucket: 'UNSORTED',
          amount: 45,
          categories: [
            { category: 'TRAVEL', amount: 45, transactions: [{ ...coffee, amount: 45 }] },
          ],
        },
      ],
    }
    // A fresh copy each time, like a real response.
    vi.mocked(getSpendingByBucket).mockImplementation(async () => structuredClone(waiting))
    const wrapper = mountHome()
    await flushPromises()
    const chartData = wrapper.getComponent(SpendingRing).props('slices')

    await vi.advanceTimersByTimeAsync(4000)
    await flushPromises()

    expect(getSpendingByBucket).toHaveBeenCalledTimes(2)
    // New data rebuilds the chart and replays its animation.
    expect(wrapper.getComponent(SpendingRing).props('slices')).toBe(chartData)
    vi.useRealTimers()
  })

  it('asks for a spending plan when there is none', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingPlan).mockResolvedValue(null)
    const wrapper = mountHome()
    await flushPromises()

    const todo = wrapper.get('.plan-todo')
    expect(todo.text()).toContain('Make your spending plan')
    expect(wrapper.find('.spending-plan-prompt').exists()).toBe(false)

    await todo.get('button').trigger('click')

    expect(wrapper.findComponent({ name: 'SpendingPlanDialog' }).props('visible')).toBe(true)
  })

  it('drops the plan to-do once a plan is saved', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingPlan).mockResolvedValue(null)
    const wrapper = mountHome()
    await flushPromises()

    wrapper.findComponent({ name: 'SpendingPlanDialog' }).vm.$emit(
      'saved',
      fromSaved({
        account_id: null,
        take_home: 4000,
        gross_pay: null,
        fixed_cost_buffer_percent: 0,
        lines: [],
        updated_at: '2026-10-11T00:00:00Z',
        evaluation: evaluationResponse({ plan_income: 4000 }),
      }),
    )
    await flushPromises()

    expect(wrapper.find('.plan-todo').exists()).toBe(false)
  })

  it('charts buckets before there is a plan, like the transactions list', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingPlan).mockResolvedValue(null)
    const wrapper = mountHome()
    await flushPromises()

    expect(ringSlices(wrapper)).toEqual([
      ['FIXED_COSTS', 1532.5],
      ['GUILT_FREE', 12],
      ['SAVINGS', 300],
    ])
    expect(wrapper.find('[aria-label="Fixed costs by category"]').exists()).toBe(true)
  })

  it('shows the dashboard without waiting for the plan check', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingPlan).mockReturnValue(new Promise(() => {}))
    const wrapper = mountHome()
    await flushPromises()

    expect(ringSlices(wrapper)).toHaveLength(3)
    expect(wrapper.find('.spending-plan-prompt').exists()).toBe(false)
  })

  it('does not ask for a spending plan once there is one', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const saved = await getSpendingPlan()
    vi.mocked(getSpendingPlan).mockResolvedValue({ ...saved!, take_home: 4000 })
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.find('.spending-plan-prompt').exists()).toBe(false)
  })

  describe("what's left of guilt-free spending", () => {
    // 4,000 take-home less 2,000 rent leaves 2,000 for guilt-free spending.
    const plan: SpendingPlanResponse = {
      account_id: null,
      take_home: 4000,
      gross_pay: null,
      fixed_cost_buffer_percent: 0,
      lines: [
        {
          bucket: 'FIXED_COSTS',
          name: 'Rent',
          amount: 2000,
          from_paycheck: false,
          percent_of_gross: null,
          items: [],
        },
      ],
      updated_at: '2026-10-01T00:00:00Z',
      evaluation: evaluationResponse({
        plan_income: 4000,
        guilt_free: {
          amount: 2000,
          share: 50,
          target: { min: 20, max: 35 },
          status: 'above',
          flagged: false,
        },
      }),
    }

    /** The server's answer for a month: what's left of the 2,000 planned. */
    function left(spent: number, unsorted = 0): GuiltFreeLeftResponse {
      return { planned: 2000, spent, left: 2000 - spent, unsorted }
    }

    beforeEach(() => {
      vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
      vi.mocked(getSpendingPlan).mockResolvedValue(plan)
      vi.mocked(getGuiltFreeLeft).mockResolvedValue(left(12))
    })

    it("shows the server's guilt-free spending left this month", async () => {
      const wrapper = mountHome()
      await flushPromises()

      expect(getGuiltFreeLeft).toHaveBeenCalledWith(periodRange('THIS_MONTH'))
      // A bar of its own along the foot of the card, below the legend.
      const progress = wrapper.get('.spending-body > :last-child')
      expect(progress.classes()).toContain('guilt-free-progress')
      expect(progress.get('.guilt-free-title').text()).toBe('Guilt-free spending')
      expect(progress.get('.guilt-free-summary').text()).toBe('$1,988 left')
      // The ring keeps the month's total; what's left is the bar's job.
      expect(wrapper.get('.spending-total-label').text()).toBe('out this month')
      expect(getSpendingByBucket).toHaveBeenCalledOnce()
    })

    it('says how far over it is once spending passes the plan', async () => {
      vi.mocked(getGuiltFreeLeft).mockResolvedValue(left(2150.4))
      const wrapper = mountHome()
      await flushPromises()

      expect(wrapper.get('.guilt-free-summary').text()).toBe('$150 over')
      // The colored part is how much of the spending the plan covered: 2,000 of 2,150.40.
      expect(wrapper.get('.guilt-free-progress .plan-bar').classes()).toContain('plan-bar-over')
      expect(wrapper.get('.guilt-free-progress .plan-bar-fill').attributes('style')).toMatch(
        /93\.\d+%/,
      )
    })

    it('says it covers every tracked account when one account is picked', async () => {
      localStorage.setItem('abacus.selectedAccountId', 'savings')
      vi.mocked(getAccounts).mockResolvedValue([checking, savings])
      vi.mocked(getGuiltFreeLeft).mockResolvedValue(left(500))
      const wrapper = mountHome()
      await flushPromises()

      // The server covers every tracked account; no account is sent.
      expect(getGuiltFreeLeft).toHaveBeenCalledWith(periodRange('THIS_MONTH'))
      expect(wrapper.get('.guilt-free-title').text()).toBe('Guilt-free spending · all accounts')
      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,500 left')
      // The ring shows the picked account, so it keeps that account's total.
      expect(wrapper.get('.spending-total-label').text()).toBe('out this month')
    })

    it('catches up with sorting', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      localStorage.setItem('abacus.selectedAccountId', 'savings')
      vi.mocked(getAccounts).mockResolvedValue([checking, savings])
      let sorted = false
      vi.mocked(getGuiltFreeLeft).mockImplementation(async () =>
        sorted ? left(600) : left(500, 100),
      )
      vi.mocked(getSpendingByBucket).mockImplementation(async () =>
        sorted
          ? spending
          : { ...spending, buckets: [{ bucket: 'UNSORTED', amount: 100, categories: [] }] },
      )
      const wrapper = mountHome()
      await flushPromises()
      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,500 left')

      sorted = true
      await vi.advanceTimersByTimeAsync(4000)
      await flushPromises()

      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,400 left')
      vi.useRealTimers()
    })

    it('keeps checking while only the guilt-free answer is waiting on sorting', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let sorted = false
      vi.mocked(getGuiltFreeLeft).mockImplementation(async () =>
        sorted ? left(600) : left(500, 100),
      )
      // The chart was read after sorting finished, so it has nothing unsorted.
      vi.mocked(getSpendingByBucket).mockResolvedValue(spending)
      const wrapper = mountHome()
      await flushPromises()
      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,500 left')

      sorted = true
      await vi.advanceTimersByTimeAsync(4000)
      await flushPromises()

      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,400 left')
      vi.useRealTimers()
    })

    it('says when a refresh fails, next to the bar it kept', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      vi.mocked(getGuiltFreeLeft).mockResolvedValueOnce(left(500, 100))
      vi.mocked(getGuiltFreeLeft).mockRejectedValue(new Error('offline'))
      const wrapper = mountHome()
      await flushPromises()

      await vi.advanceTimersByTimeAsync(4000)
      await flushPromises()

      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,500 left')
      expect(wrapper.get('.guilt-free-missing').text()).toContain(
        'We couldn’t update your guilt-free spending left.',
      )
      vi.useRealTimers()
    })

    it('leaves the bar empty when the plan leaves nothing and nothing is spent', async () => {
      vi.mocked(getGuiltFreeLeft).mockResolvedValue({ planned: 0, spent: 0, left: 0, unsorted: 0 })
      const wrapper = mountHome()
      await flushPromises()

      expect(wrapper.get('.guilt-free-summary').text()).toBe('$0 left')
      expect(wrapper.get('.guilt-free-progress .plan-bar').classes()).not.toContain('plan-bar-over')
      expect(wrapper.find('.guilt-free-progress .plan-bar-fill').exists()).toBe(false)
    })

    it('says how last month ended against the plan', async () => {
      localStorage.setItem('moneyBuckets.spendingPeriod', 'LAST_MONTH')
      const wrapper = mountHome()
      await flushPromises()

      expect(getGuiltFreeLeft).toHaveBeenCalledWith(periodRange('LAST_MONTH'))
      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,988 left')
    })

    it('says when unsorted spending may still change what is left', async () => {
      vi.mocked(getGuiltFreeLeft).mockResolvedValue(left(12, 4252.88))
      const wrapper = mountHome()
      await flushPromises()

      expect(wrapper.get('.guilt-free-note').text()).toBe(
        '$4,253 is still being sorted, so this may change.',
      )
    })

    it('says it may be out of date while a bank needs signing in again', async () => {
      const wrapper = mountHome()
      await flushPromises()
      expect(wrapper.find('.guilt-free-note').exists()).toBe(false)

      wrapper.findComponent({ name: 'ReconnectNotice' }).vm.$emit('signinNeeded', 1)
      await flushPromises()

      expect(wrapper.get('.guilt-free-note').text()).toBe(
        'A bank needs you to sign in again, so this may be out of date.',
      )
    })

    it('says guilt-free spending is tracked by month for rolling periods', async () => {
      localStorage.setItem('moneyBuckets.spendingPeriod', 'LAST_30_DAYS')
      const wrapper = mountHome()
      await flushPromises()

      expect(getGuiltFreeLeft).not.toHaveBeenCalled()
      expect(wrapper.find('.guilt-free-progress').exists()).toBe(false)
      expect(wrapper.get('.guilt-free-missing').text()).toContain(
        'Guilt-free spending is tracked by calendar month.',
      )
      await button(wrapper, 'See this month').trigger('click')
      await flushPromises()

      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,988 left')
    })

    it('says when the plan could not load, and tries again', async () => {
      vi.mocked(getSpendingPlan).mockRejectedValueOnce(new Error('offline'))
      const wrapper = mountHome()
      await flushPromises()

      expect(wrapper.get('.guilt-free-missing').text()).toContain(
        'We couldn’t load your spending plan.',
      )
      await button(wrapper, 'Try again').trigger('click')
      await flushPromises()

      expect(wrapper.find('.guilt-free-missing').exists()).toBe(false)
      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,988 left')
    })

    it("says when what's left could not be worked out, and tries again", async () => {
      vi.mocked(getGuiltFreeLeft).mockRejectedValueOnce(new Error('offline'))
      const wrapper = mountHome()
      await flushPromises()

      expect(wrapper.find('.guilt-free-progress').exists()).toBe(false)
      expect(wrapper.get('.guilt-free-missing').text()).toContain(
        'We couldn’t work out your guilt-free spending left.',
      )
      await button(wrapper, 'Try again').trigger('click')
      await flushPromises()

      expect(wrapper.get('.guilt-free-summary').text()).toBe('$1,988 left')
    })

    it("leaves rolling periods alone, since they don't line up with the plan's months", async () => {
      localStorage.setItem('moneyBuckets.spendingPeriod', 'LAST_30_DAYS')
      const wrapper = mountHome()
      await flushPromises()

      expect(wrapper.find('.guilt-free-progress').exists()).toBe(false)
      expect(wrapper.find('.spending-plan-prompt').exists()).toBe(false)
    })

    it('asks for take-home pay when the plan has none to work the budget out from', async () => {
      vi.mocked(getSpendingPlan).mockResolvedValue({ ...plan, take_home: null })
      vi.mocked(getGuiltFreeLeft).mockResolvedValue({
        planned: null,
        spent: 50,
        left: null,
        unsorted: 0,
      })
      const wrapper = mountHome()
      await flushPromises()

      expect(wrapper.find('.guilt-free-progress').exists()).toBe(false)
      const prompt = wrapper.get('.spending-plan-prompt')
      expect(prompt.text()).toBe(
        'Add your take-home pay to your plan to see how much guilt-free spending is left.',
      )
      expect(prompt.get('a').attributes('href')).toBe('/spending-plan')
    })
  })

  it('keeps its shape at zero, with every bucket at $0, and offers last month', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingByBucket).mockResolvedValueOnce({ ...spending, total: 0, buckets: [] })
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.find('.ring-track').exists()).toBe(true)
    expect(wrapper.get('.spending-total-amount').text()).toBe('$0')
    expect(wrapper.findAll('.spending-legend > li').map((row) => row.text())).toEqual([
      'Fixed costs$0',
      'Guilt-free spending$0',
      'Savings$0',
      'Investments$0',
    ])
    expect(wrapper.text()).toContain(`Nothing yet in ${periodName('THIS_MONTH')}.`)

    await button(wrapper, 'See last month').trigger('click')
    await flushPromises()

    expect(getSpendingByBucket).toHaveBeenLastCalledWith(undefined, periodRange('LAST_MONTH'))
    expect(wrapper.get('[aria-label="Spending period"]').element).toHaveProperty(
      'value',
      'LAST_MONTH',
    )
    expect(wrapper.text()).not.toContain('See last month')
    expect(localStorage.getItem('moneyBuckets.spendingPeriod')).toBe('LAST_MONTH')
  })

  it('loads the period the user picks, and starts on it next time', async () => {
    localStorage.setItem('moneyBuckets.spendingPeriod', 'LAST_30_DAYS')
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    expect(getSpendingByBucket).toHaveBeenLastCalledWith(undefined, periodRange('LAST_30_DAYS'))
    expect(wrapper.text()).toContain('in the last 30 days')

    await wrapper.get('[aria-label="Spending period"]').setValue('LAST_90_DAYS')
    await flushPromises()

    expect(getSpendingByBucket).toHaveBeenLastCalledWith(undefined, periodRange('LAST_90_DAYS'))
  })

  it('keeps the card’s contents in place, dimmed, while another period loads', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()
    let finish: (summary: SpendingByBucket) => void = () => {}
    vi.mocked(getSpendingByBucket).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))

    await wrapper.get('[aria-label="Spending period"]').setValue('LAST_90_DAYS')
    await flushPromises()

    const card = wrapper.get('.spending-card')
    expect(card.find('[aria-label="Loading your spending breakdown"]').exists()).toBe(false)
    expect(card.get('.spending-body').classes()).toContain('spending-refreshing')
    expect(card.find('.spending-legend').exists()).toBe(true)

    finish(spending)
    await flushPromises()

    expect(card.get('.spending-body').classes()).not.toContain('spending-refreshing')
  })

  it('keeps the rest of the dashboard working when the breakdown fails', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getSpendingByBucket).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
    expect(wrapper.get('.transaction-name').text()).toBe('Coffee Shop')
    expect(wrapper.text()).toContain('We couldn’t load your spending breakdown.')
  })
})

describe('homepage account selector', () => {
  it('hides the selector when only one account is linked', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.find('[aria-label="Account"]').exists()).toBe(false)
  })

  it('starts on all tracked accounts and switches to one and back', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([checking, savings])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$9,650.50')
    expect(wrapper.get('[aria-label="Account"]').element).toHaveProperty('value', '')
    expect(getTransactions).toHaveBeenLastCalledWith(25, undefined)
    expect(getSpendingByBucket).toHaveBeenLastCalledWith(undefined, periodRange('THIS_MONTH'))
    expect(getRecurringTransactions).toHaveBeenLastCalledWith(undefined, 20, false, true)

    await wrapper.get('[aria-label="Account"]').setValue('savings')
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$8,400.00')
    expect(getTransactions).toHaveBeenLastCalledWith(25, 'savings')
    expect(getSpendingByBucket).toHaveBeenLastCalledWith('savings', periodRange('THIS_MONTH'))
    expect(getRecurringTransactions).toHaveBeenLastCalledWith('savings', 20, false, true)

    await wrapper.get('[aria-label="Account"]').setValue('')
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$9,650.50')
    expect(getTransactions).toHaveBeenLastCalledWith(25, undefined)
  })

  it('keeps the latest answer when switching away and back outruns an older request', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([checking, savings])
    const wrapper = mountHome()
    await flushPromises()

    let finishFirst!: (value: PlaidTransaction[]) => void
    vi.mocked(getTransactions)
      .mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...coffee, merchant_name: 'Newest' }])
    const select = wrapper.get('[aria-label="Account"]')
    await select.setValue('savings')
    await select.setValue('')
    await select.setValue('savings')
    await flushPromises()
    finishFirst([{ ...coffee, merchant_name: 'Oldest' }])
    await flushPromises()

    expect(wrapper.get('.transaction-name').text()).toBe('Newest')
  })

  it('loads the cards again when retrying the accounts changes what is shown', async () => {
    localStorage.setItem('abacus.selectedAccountId', 'closed-account')
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts)
      .mockRejectedValueOnce(new Error('Server unavailable'))
      .mockResolvedValue([checking, savings])
    const wrapper = mountHome()
    await flushPromises()
    expect(getTransactions).toHaveBeenLastCalledWith(25, 'closed-account')

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()

    expect(getTransactions).toHaveBeenLastCalledWith(25, undefined)
    expect(wrapper.get('.balance-amount').text()).toBe('$9,650.50')
  })

  it('restores the last selected account on reload', async () => {
    localStorage.setItem('abacus.selectedAccountId', 'savings')
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getAccounts).mockResolvedValue([checking, savings])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$8,400.00')
    expect(getTransactions).toHaveBeenCalledWith(25, 'savings')
    expect(getRecurringTransactions).toHaveBeenCalledWith('savings', 20, false, true)
  })
})

describe('homepage all recurring', () => {
  it('goes to every recurring transaction from the recurring card', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    const viewAll = wrapper
      .get('.recurring-card')
      .findAll('button')
      .find((element) => element.text() === 'View all')
    await viewAll?.trigger('click')
    await flushPromises()

    expect(push).toHaveBeenCalledWith({ name: 'recurring', query: { show: 'recurring' } })
  })

  it('stays within reach when nothing is listed, so a dismissed stream can be brought back', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockResolvedValue([])
    const wrapper = mountHome()
    await flushPromises()

    const card = wrapper.get('.recurring-card')
    expect(card.findAll('button').some((element) => element.text() === 'View all')).toBe(true)
  })
})

describe('homepage recurring candidates', () => {
  const netflix: RecurringCandidate = {
    stream_id: 'candidate-netflix',
    kind: 'BILL',
    merchant_key: 'netflix',
    account_id: 'checking',
    merchant_name: 'Netflix',
    description: 'Netflix',
    amount: 15.49,
    iso_currency_code: 'USD',
    frequency: 'MONTHLY',
    frequency_set: false,
    next_date: '2026-10-19',
    last_date: '2026-09-19',
    is_inflow: false,
    category: 'ENTERTAINMENT',
    category_detailed: 'ENTERTAINMENT_TV_AND_MOVIES',
    share_percent: 100,
    plan_bucket: null,
    plan_line: null,
    probability: 0.93,
    status: 'SUGGESTED',
  }

  it('asks about payments Jev thinks repeat', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringCandidates).mockResolvedValue([netflix])
    const wrapper = mountHome()
    await flushPromises()

    expect(getRecurringCandidates).toHaveBeenCalledWith(undefined)
    expect(wrapper.get('#candidates-heading').text()).toBe('Possibly recurring')
    expect(wrapper.get('.candidates .transaction-name').text()).toBe('Netflix')
    expect(wrapper.get('.candidates .transaction-meta').text()).toBe(
      'Monthly? · Last Sep 19 · -$15.49',
    )
  })

  it('asks about three at a time and goes to Recurring for the rest', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringCandidates).mockResolvedValue(
      ['Netflix', 'Hulu', 'Spotify', 'Gym', 'Patreon'].map((name) => ({
        ...netflix,
        stream_id: `candidate-${name}`,
        merchant_key: name.toLowerCase(),
        merchant_name: name,
        description: name,
      })),
    )
    const wrapper = mountHome()
    await flushPromises()

    const names = wrapper.findAll('.candidates .transaction-name').map((name) => name.text())
    expect(names).toEqual(['Netflix', 'Hulu', 'Spotify'])

    expect(wrapper.get('.candidates-more').text()).toBe('2 more')

    await wrapper.get('.candidates-more').trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'recurring', query: { show: 'possible' } })
  })

  it('moves a confirmed payment into the recurring list', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringCandidates).mockResolvedValue([netflix])
    vi.mocked(answerRecurringCandidate).mockResolvedValue()
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('[aria-label="Yes, Netflix repeats"]').trigger('click')
    await flushPromises()

    expect(answerRecurringCandidate).toHaveBeenCalledWith(netflix, true)
    expect(wrapper.find('.candidates').exists()).toBe(false)
    const names = wrapper.findAll('.upcoming-name').map((name) => name.text())
    expect(names).toEqual(['Landlord', 'Netflix'])
    // The template's line breaks collapse to single spaces on screen.
    const meta = wrapper.findAll('.upcoming-meta')[1]?.text().replace(/\s+/g, ' ')
    expect(meta).toBe('Monthly · Confirmed by you · Undo')
  })

  it('puts a confirmed bill on the plan, and takes it off with Undo', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringCandidates).mockResolvedValue([netflix])
    vi.mocked(answerRecurringCandidate).mockResolvedValue()
    vi.mocked(undoRecurringAnswer).mockResolvedValue()
    const nothing = { on_plan: [], changes: [], lines: [] }
    vi.mocked(answerPlanChanges).mockResolvedValue({
      ...nothing,
      on_plan: [{ stream_id: netflix.stream_id, bucket: 'FIXED_COSTS', line: 'Subscriptions' }],
    })
    vi.mocked(undoPlanChange).mockResolvedValue(nothing)
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('[aria-label="Yes, Netflix repeats"]').trigger('click')
    await flushPromises()
    expect(answerPlanChanges).toHaveBeenCalledWith([
      { id: netflix.stream_id, type: 'ADD', accepted: true },
    ])
    expect(wrapper.get('.recurring-card').text()).toContain('In your plan under Subscriptions')

    await wrapper.get('[aria-label="Undo confirming Netflix"]').trigger('click')
    await flushPromises()
    expect(undoPlanChange).toHaveBeenCalledWith(netflix.stream_id, true)
    expect(undoRecurringAnswer).toHaveBeenCalled()
  })

  it('keeps a payment just confirmed in view when four others come sooner', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockResolvedValue(
      Array.from({ length: 4 }, (_, index) => ({ ...rent, stream_id: `stream-${index}` })),
    )
    vi.mocked(getRecurringCandidates).mockResolvedValue([netflix])
    vi.mocked(answerRecurringCandidate).mockResolvedValue()
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('[aria-label="Yes, Netflix repeats"]').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('.upcoming-name')).toHaveLength(4)
    expect(wrapper.find('[aria-label="Undo confirming Netflix"]').exists()).toBe(true)
  })

  it('leaves dismissed payments off the card, for the full recurring list to show', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringCandidates).mockResolvedValue([netflix])
    vi.mocked(answerRecurringCandidate).mockResolvedValue()
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('[aria-label="No, Netflix doesn’t repeat"]').trigger('click')
    await flushPromises()

    expect(answerRecurringCandidate).toHaveBeenCalledWith(netflix, false)
    expect(wrapper.find('.candidates').exists()).toBe(false)
    expect(wrapper.get('.recurring-card').text()).not.toContain('Netflix')
    expect(wrapper.get('.recurring-card').text()).not.toContain('dismissed')
  })

  it('puts a payment back when its answer can’t be saved', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringCandidates).mockResolvedValue([netflix])
    vi.mocked(answerRecurringCandidate).mockRejectedValue(new Error('offline'))
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('[aria-label="Yes, Netflix repeats"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('.candidates .transaction-name').text()).toBe('Netflix')
    expect(wrapper.text()).toContain('We couldn’t save your answer. Please try again.')
  })

  it('still lists Plaid’s streams when candidates can’t be loaded', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringCandidates).mockRejectedValue(new Error('offline'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.upcoming-name').text()).toBe('Landlord')
    expect(wrapper.find('.candidates').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('We couldn’t load your recurring transactions.')
  })
})

describe('homepage recurring transactions', () => {
  it('labels a stream from its category when Plaid sent no merchant name', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockResolvedValue([
      {
        ...rent,
        merchant_name: '',
        description: '   ',
        category: 'RENT_AND_UTILITIES',
        next_date: null,
      },
    ])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.upcoming-name').text()).toBe('Rent & utilities')
    expect(wrapper.find('.recurring-card .payee-icon-fallback svg').exists()).toBe(true)
  })

  it('shows the next four payments, leaving the rest to View all', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockResolvedValue(
      Array.from({ length: 8 }, (_, index) => ({
        ...rent,
        stream_id: `stream-${index}`,
        merchant_name: `Bill ${index + 1}`,
      })),
    )
    const wrapper = mountHome()
    await flushPromises()

    const names = wrapper.findAll('.upcoming-name').map((name) => name.text())
    expect(names).toEqual(['Bill 1', 'Bill 2', 'Bill 3', 'Bill 4'])
  })

  it('leaves payments that don’t count out of Coming up', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockResolvedValue([
      { ...rent, stream_id: 'joint', merchant_name: 'Joint checking', status: 'NOT_COUNTED' },
      rent,
    ])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.findAll('.upcoming-name').map((name) => name.text())).toEqual(['Landlord'])
  })

  it('lists upcoming recurring charges with cadence and next date', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    expect(getRecurringTransactions).toHaveBeenCalledWith(undefined, 20, false, true)
    expect(wrapper.get('#recurring-heading').text()).toBe('Coming up')
    expect(wrapper.get('.upcoming-name').text()).toBe('Landlord')
    expect(wrapper.get('.upcoming-meta').text()).toBe('Monthly')
    expect(wrapper.get('.upcoming-date').text()).toBe('Oct 1')
    expect(wrapper.get('.upcoming-amount').text()).toBe('-$1,450.00')
  })

  it.each([
    [0, 'Today'],
    [1, 'Tomorrow'],
    [5, 'In 5 days'],
  ])('says how soon a payment %i days away is due', async (days, meta) => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const due = new Date()
    due.setDate(due.getDate() + days)
    const next_date = [
      due.getFullYear(),
      String(due.getMonth() + 1).padStart(2, '0'),
      String(due.getDate()).padStart(2, '0'),
    ].join('-')
    vi.mocked(getRecurringTransactions).mockResolvedValue([{ ...rent, next_date }])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.upcoming-meta .tag').text()).toBe(meta)
  })

  it('shows a paycheck as a positive amount', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockResolvedValue([
      { ...rent, stream_id: 'pay', merchant_name: 'Payroll', amount: -2400, is_inflow: true },
    ])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.upcoming-amount').text()).toBe('+$2,400.00')
    expect(wrapper.get('.upcoming-amount').classes()).toContain('transaction-amount-inflow')
  })

  it('shows an empty state when Plaid has not identified streams', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockResolvedValue([])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.text()).toContain('No recurring transactions found yet.')
  })

  it('leaves syncing recurring transactions to the background', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    const wrapper = mountHome()
    await flushPromises()

    const heading = wrapper.get('.recurring-card .card-heading')
    expect(heading.findAll('button').map((element) => element.text())).toEqual(['View all'])
  })

  it('keeps the rest of the dashboard working when recurring streams fail', async () => {
    vi.mocked(getLinkedItemIds).mockResolvedValue(['saved-item'])
    vi.mocked(getRecurringTransactions).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('.balance-amount').text()).toBe('$1,250.50')
    expect(wrapper.get('.transaction-name').text()).toBe('Coffee Shop')
    expect(wrapper.text()).toContain('We couldn’t load your recurring transactions.')
  })
})
