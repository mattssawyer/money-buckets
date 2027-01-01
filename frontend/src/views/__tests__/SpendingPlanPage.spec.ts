import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { createMemoryHistory, createRouter } from 'vue-router'
import SpendingPlanPage from '../SpendingPlanPage.vue'
import {
  getPlanChanges,
  getPlanSuggestions,
  getSpendingPlan,
  type SpendingPlanResponse,
} from '../../api/SpendingPlanService'
import {
  getSpendingByBucket,
  getTransactions,
  type RecurringStream,
  type SpendingByBucket,
} from '../../api/PlaidService'
import { evaluationResponse } from '../../spendingPlan/__tests__/evaluationFixture'
import { periodRange } from '../../spending/period'
import { fakeSuggestions } from '../../components/__tests__/fakePlanSuggestions'
import { fromEvaluation } from '../../spendingPlan/savedPlan'

vi.mock('../../components/UserMenu.vue', () => ({ default: { template: '<div />' } }))

vi.mock('../../api/SpendingPlanService', () => ({
  getSpendingPlan: vi.fn<() => void>(),
  getPlanChanges: vi.fn<() => void>(),
  getPlanSuggestions: vi.fn<() => void>(),
}))

vi.mock('../../api/PlaidService', async (original) => ({
  ...(await original<typeof import('../../api/PlaidService')>()),
  getSpendingByBucket: vi.fn<() => void>(),
  getTransactions: vi.fn<() => void>(),
}))

// The dialog's editor is covered by its own tests; here it only needs to report a save.
vi.mock('../../components/SpendingPlanSetup.vue', () => ({
  default: {
    name: 'SpendingPlanSetup',
    props: ['saved', 'replacing', 'focusBuffer'],
    emits: ['saved'],
    template: '<div class="setup-stub" />',
  },
}))

enableAutoUnmount(afterEach)

const savedResponse: SpendingPlanResponse = {
  account_id: 'checking',
  take_home: 5200,
  gross_pay: null,
  fixed_cost_buffer_percent: 15,
  updated_at: '2026-09-22T19:30:00Z',
  // 1,450 rent plus the 15% buffer.
  evaluation: evaluationResponse({
    plan_income: 5200,
    fixed_cost_subtotal: 1450,
    buffer: 217.5,
    buckets: {
      FIXED_COSTS: {
        amount: 1667.5,
        share: 32,
        target: { min: 50, max: 60 },
        status: 'below',
        flagged: false,
      },
    },
    guilt_free: {
      amount: 3532.5,
      share: 68,
      target: { min: 20, max: 35 },
      status: 'above',
      flagged: false,
    },
  }),
  lines: [
    {
      bucket: 'FIXED_COSTS',
      name: 'Rent/mortgage',
      amount: 1450,
      from_paycheck: false,
      percent_of_gross: null,
      items: [],
    },
  ],
}

const spending: SpendingByBucket = {
  start: '2026-09-01',
  end: '2026-09-30',
  total: 1450,
  buckets: [{ bucket: 'FIXED_COSTS', amount: 1450, categories: [] }],
}

function routerAt(path = '/spending-plan') {
  const history = createMemoryHistory()
  history.replace(path)
  return createRouter({
    history,
    routes: [
      { path: '/spending-plan', name: 'spending-plan', component: SpendingPlanPage },
      { path: '/transactions', name: 'transactions', component: { template: '<p />' } },
    ],
  })
}

function mountPage(router = routerAt()) {
  return mount(SpendingPlanPage, {
    global: {
      plugins: [[PrimeVue, { unstyled: true }], router],
      stubs: {
        AppSidebar: true,
        RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
    },
  })
}

function button(wrapper: VueWrapper, label: string) {
  const result = wrapper.findAll('button').find((element) => element.text() === label)
  if (!result) throw new Error(`Button not found: ${label}`)
  return result
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getSpendingPlan).mockResolvedValue(null)
  vi.mocked(getPlanChanges).mockResolvedValue({ on_plan: [], changes: [], lines: [] })
  vi.mocked(getPlanSuggestions).mockResolvedValue(fakeSuggestions([]))
  vi.mocked(getSpendingByBucket).mockResolvedValue(spending)
  vi.mocked(getTransactions).mockResolvedValue([])
})

const netflix = {
  stream_id: 'netflix',
  merchant_name: 'Netflix',
  amount: 17.99,
  iso_currency_code: 'USD',
  frequency: 'MONTHLY',
  is_inflow: false,
  share_percent: 100,
  plan_bucket: 'FIXED_COSTS',
  plan_line: 'Subscriptions',
  status: 'DETECTED',
} as RecurringStream

describe('spending plan page', () => {
  it('shows what it already filled in when there is no plan yet', async () => {
    const pay = {
      ...netflix,
      stream_id: 'pay',
      merchant_name: 'Acme',
      amount: -2500,
      frequency: 'SEMI_MONTHLY',
      is_inflow: true,
      category: 'INCOME',
    }
    const cardPayment = {
      ...netflix,
      stream_id: 'card',
      plan_line: null,
      plan_bucket: null,
      category_detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT',
    }
    vi.mocked(getPlanSuggestions).mockResolvedValue({
      ...fakeSuggestions([netflix, pay, cardPayment]),
      take_home: 5000,
    })
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('Your plan is half done')
    expect(wrapper.findAll('dl > div').map((row) => row.text())).toEqual([
      'Your pay$5,000 a month',
      '1 subscription$18 a month',
    ])
    await button(wrapper, 'Finish your plan').trigger('click')
    expect(wrapper.findComponent({ name: 'SpendingPlanDialog' }).props('header')).toBe(
      'Create your spending plan',
    )
  })

  it('says so when it can’t look for pay and bills, and tries again', async () => {
    vi.mocked(getPlanSuggestions).mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.text()).toContain('We couldn’t look for your pay and bills.')

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Nothing to fill in yet')
  })

  it('shows a loading state until the saved plan arrives', async () => {
    const wrapper = mountPage()
    expect(wrapper.find('[aria-label="Loading your spending plan"]').exists()).toBe(true)

    await flushPromises()

    expect(wrapper.find('[aria-label="Loading your spending plan"]').exists()).toBe(false)
  })

  it('links to the accounts the plan is built from', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(null)
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('.accounts-link').text()).toBe('Tracked accounts')
    expect(wrapper.get('.accounts-link').attributes('href')).toBe('/accounts')
  })

  it('offers setup when no plan has been saved', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await button(wrapper, 'Get started').trigger('click')

    const dialog = wrapper.getComponent({ name: 'Dialog' })
    expect(dialog.props('visible')).toBe(true)
    expect(dialog.props('header')).toBe('Create your spending plan')
    const setup = wrapper.getComponent({ name: 'SpendingPlanSetup' })
    expect(setup.props('saved')).toBeUndefined()
    expect(setup.props('replacing')).toBe(false)
  })

  it('closes the setup dialog when you click the mask', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await button(wrapper, 'Get started').trigger('click')
    const dialog = wrapper.getComponent({ name: 'Dialog' })
    expect(dialog.props('dismissableMask')).toBe(true)

    dialog.vm.$emit('update:visible', false)
    await wrapper.vm.$nextTick()
    expect(wrapper.getComponent({ name: 'Dialog' }).props('visible')).toBe(false)
  })

  it('shows the overview after a plan is saved', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await button(wrapper, 'Get started').trigger('click')

    wrapper.getComponent({ name: 'SpendingPlanSetup' }).vm.$emit('saved', {
      accountId: 'checking',
      takeHome: 4000,
      bufferPercent: 15,
      updatedAt: '2026-09-22T19:30:00Z',
      plan: { fixedCosts: [], investments: [], savings: [] },
      evaluation: fromEvaluation(evaluationResponse({ plan_income: 4000 })),
    })
    await flushPromises()

    expect(wrapper.getComponent({ name: 'Dialog' }).props('visible')).toBe(false)
    expect(wrapper.get('[aria-label="Plan income"]').text()).toBe('$4,000')
    expect(wrapper.text()).not.toContain('Create your spending plan')
  })

  it('shows a saved plan and edits it without a new setup', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('[aria-label="Plan income"]').text()).toBe('$5,200')

    await button(wrapper, 'Edit plan').trigger('click')

    expect(wrapper.getComponent({ name: 'Dialog' }).props('header')).toBe('Edit your spending plan')
    const setup = wrapper.getComponent({ name: 'SpendingPlanSetup' })
    expect(setup.props('saved')).toMatchObject({ accountId: 'checking', takeHome: 5200 })
    expect(setup.props('replacing')).toBe(false)
    expect(setup.props('focusBuffer')).toBe(false)
  })

  it('edits the plan at the buffer when the buffer is clicked', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[aria-label^="Miscellaneous buffer"]').trigger('click')

    expect(wrapper.getComponent({ name: 'Dialog' }).props('header')).toBe('Edit your spending plan')
    const setup = wrapper.getComponent({ name: 'SpendingPlanSetup' })
    expect(setup.props('saved')).toMatchObject({ bufferPercent: 15 })
    expect(setup.props('focusBuffer')).toBe(true)
  })

  it('starts a new setup that replaces the saved plan', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    const wrapper = mountPage()
    await flushPromises()

    await button(wrapper, 'Start over').trigger('click')

    expect(wrapper.getComponent({ name: 'Dialog' }).props('header')).toBe(
      'Start a new spending plan',
    )
    const setup = wrapper.getComponent({ name: 'SpendingPlanSetup' })
    expect(setup.props('saved')).toBeUndefined()
    expect(setup.props('replacing')).toBe(true)
  })

  it('lets you retry when the saved plan fails to load', async () => {
    vi.mocked(getSpendingPlan).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t load your spending plan.')
    expect(wrapper.text()).not.toContain('Get started')

    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()

    expect(wrapper.get('[aria-label="Plan income"]').text()).toBe('$5,200')
  })

  it('shows what’s left for guilt-free spending this month', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('.headline-amount').text()).toBe('$3,533')
    expect(getSpendingByBucket).toHaveBeenCalledWith(undefined, periodRange('THIS_MONTH'))
  })

  it('keeps the plan when this month’s spending fails, and tries again', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    vi.mocked(getSpendingByBucket).mockRejectedValueOnce(new Error('Server unavailable'))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t load this month’s spending')
    expect(wrapper.text()).toContain('Rent/mortgage')

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('We couldn’t load this month’s spending')
    expect(wrapper.get('.headline-amount').text()).toBe('$3,533')
  })

  it('lists one bucket’s transactions', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    const router = routerAt('/spending-plan')
    const wrapper = mountPage(router)
    await flushPromises()

    await wrapper.get('[aria-label="See transactions: Fixed costs"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe('/transactions?type=FIXED_COSTS')
  })

  it('goes to the bucket its address asks for once the plan has loaded, every time', async () => {
    vi.mocked(getSpendingPlan).mockResolvedValue(savedResponse)
    const router = routerAt('/spending-plan#savings')
    const wrapper = mountPage(router)
    await flushPromises()

    const pointedAt = () => wrapper.get('.bucket-pointed-at').attributes('aria-labelledby')
    expect(pointedAt()).toBe('overview-savings-heading')
    // Out of the address, so the same link works again.
    expect(router.currentRoute.value.hash).toBe('')

    await router.push('/spending-plan#fixedCosts')
    await flushPromises()
    expect(pointedAt()).toBe('overview-fixedCosts-heading')
  })
})
