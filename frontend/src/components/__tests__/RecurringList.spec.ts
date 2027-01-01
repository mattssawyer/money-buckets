import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import RecurringList from '../RecurringList.vue'
import {
  answerRecurringCandidate,
  getRecurringCandidates,
  getRecurringTransactions,
  undoRecurringAnswer,
  type RecurringCandidate,
  type RecurringStream,
} from '../../api/PlaidService'
import {
  answerPlanChanges,
  getPlanChanges,
  undoPlanChange,
  type PlanChange,
  type PlanChangesResponse,
} from '../../api/SpendingPlanService'

vi.mock('../../api/PlaidService', () => ({
  answerRecurringCandidate: vi.fn<() => void>(),
  getRecurringCandidates: vi.fn<() => void>(),
  getRecurringTransactions: vi.fn<() => void>(),
  undoRecurringAnswer: vi.fn<() => void>(),
}))
vi.mock('../../api/SpendingPlanService', () => ({
  answerPlanChanges: vi.fn<() => void>(),
  getPlanChanges: vi.fn<() => void>(),
  undoPlanChange: vi.fn<() => void>(),
}))
enableAutoUnmount(afterEach)

const rent = {
  stream_id: 'rent',
  account_id: 'checking',
  merchant_name: 'Landlord',
  amount: 1000,
  iso_currency_code: 'USD',
  frequency: 'MONTHLY',
  is_inflow: false,
  category: 'RENT_AND_UTILITIES',
  category_detailed: null,
  share_percent: 100,
  plan_bucket: 'FIXED_COSTS',
  plan_line: 'Rent/mortgage',
  kind: 'BILL',
  merchant_key: 'landlord',
  status: 'DETECTED',
} as RecurringStream
const phone: RecurringStream = {
  ...rent,
  stream_id: 'phone',
  merchant_name: 'Verizon',
  amount: 55,
  plan_line: 'Phone',
  merchant_key: 'verizon',
}
const gym = {
  ...rent,
  stream_id: 'gym',
  merchant_name: 'Gym Co',
  amount: 89,
  plan_line: 'Gym',
  merchant_key: 'gym co',
  status: 'SUGGESTED',
  probability: 0.8,
} as RecurringCandidate

const addPhone: PlanChange = {
  id: 'phone',
  type: 'ADD',
  name: 'Verizon',
  bucket: 'FIXED_COSTS',
  line: 'Phone',
  amount: 55,
  plan_amount: null,
  line_amount: null,
  ended: null,
  category: null,
  category_detailed: null,
}
const place = (stream_id: string, line: string) =>
  ({ stream_id, bucket: 'FIXED_COSTS', line }) as const
const start: PlanChangesResponse = {
  on_plan: [place('rent', 'Rent/mortgage')],
  changes: [addPhone],
  lines: [{ bucket: 'FIXED_COSTS', name: 'Phone' }],
}

async function mountList() {
  const wrapper = mount(RecurringList, {
    attachTo: document.body,
    global: {
      plugins: [[PrimeVue, { unstyled: true }]],
      stubs: { RouterLink: RouterLinkStub, TransactionPanel: true },
    },
  })
  await flushPromises()
  const press = async (label: string) => {
    await wrapper.get(`[aria-label="${label}"]`).trigger('click')
    await flushPromises()
  }
  return { wrapper, press }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getRecurringTransactions).mockResolvedValue([rent, phone])
  vi.mocked(getRecurringCandidates).mockResolvedValue([gym])
  vi.mocked(getPlanChanges).mockResolvedValue(start)
})

describe('recurring list and the plan', () => {
  it('says how much of it is on the plan, and which bills are not', async () => {
    const { wrapper } = await mountList()
    expect(wrapper.get('.in-plan').text()).toBe('$1,000 of it is in your spending plan')
    const rows = wrapper.findAll('.columns .row').map((row) => row.text())
    expect(rows[0]).toContain('Rent/mortgage')
    expect(rows[1]).toContain('Not in your plan')
  })

  it('counts payments Plaid gave no currency for as dollars, like their rows do', async () => {
    vi.mocked(getRecurringTransactions).mockResolvedValue([
      { ...rent, iso_currency_code: null },
      { ...phone, iso_currency_code: 'USD' },
      { ...phone, stream_id: 'abroad', merchant_key: 'abroad', iso_currency_code: 'EUR' },
    ])
    const { wrapper } = await mountList()
    expect(wrapper.get('.goes-out').text()).toContain('$1,055')
    expect(wrapper.get('.in-plan').text()).toBe('$1,000 of it is in your spending plan')
    expect(wrapper.get('.group-total').text()).toContain('$1,055')
  })

  it('shows what each payment comes to in a month', async () => {
    vi.mocked(getRecurringTransactions).mockResolvedValue([
      { ...rent, amount: 64, frequency: 'SEMI_MONTHLY', share_percent: 50 },
      { ...phone, amount: 120, frequency: 'ANNUALLY' },
      { ...rent, stream_id: 'pay', amount: -2000, frequency: 'SEMI_MONTHLY', is_inflow: true },
    ])
    const { wrapper } = await mountList()
    const figures = wrapper.findAll('.columns .figures').map((each) => each.text())
    expect(figures).toEqual(['-$64.00', '-$10.00$120.00 yearly', '+$4,000.00'])
  })

  it('leaves bills the plan doesn’t have for the monthly check-in', async () => {
    vi.mocked(getRecurringCandidates).mockResolvedValue([])
    const { wrapper } = await mountList()
    expect(wrapper.find('.guesses').exists()).toBe(false)
    expect(wrapper.find('.columns .missing').exists()).toBe(false)
  })

  it('puts a confirmed bill on the plan, and Undo takes both back', async () => {
    const { wrapper, press } = await mountList()
    const added = { ...start, on_plan: [...start.on_plan, place('gym', 'Gym')] }
    vi.mocked(answerPlanChanges).mockResolvedValue(added)
    vi.mocked(getPlanChanges).mockResolvedValue(added)
    vi.mocked(getRecurringCandidates).mockResolvedValue([{ ...gym, status: 'CONFIRMED' }])

    await press('Yes, Gym Co repeats')
    expect(answerRecurringCandidate).toHaveBeenCalled()
    expect(answerPlanChanges).toHaveBeenCalledWith([{ id: 'gym', type: 'ADD', accepted: true }])
    expect(wrapper.get('.guesses').text()).toContain('Gym Co is in your plan')
    expect(wrapper.get('.guesses').text()).toContain('$89 a month under Gym')

    vi.mocked(undoPlanChange).mockResolvedValue(start)
    vi.mocked(getPlanChanges).mockResolvedValue(start)
    vi.mocked(getRecurringCandidates).mockResolvedValue([gym])
    await press('Undo: Gym Co is in your plan')
    expect(undoPlanChange).toHaveBeenCalledWith('gym', true)
    expect(undoRecurringAnswer).toHaveBeenCalled()
    expect(wrapper.get('.guesses').text()).toContain('Does Gym Co repeat?')
  })

  it('asks which line a confirmed bill goes on when it has none', async () => {
    const { wrapper, press } = await mountList()
    const asking = {
      ...start,
      changes: [addPhone, { ...addPhone, id: 'gym', name: 'Gym Co', bucket: null, line: null }],
    }
    vi.mocked(answerPlanChanges).mockResolvedValue(asking)
    vi.mocked(getPlanChanges).mockResolvedValue(asking)
    vi.mocked(getRecurringCandidates).mockResolvedValue([{ ...gym, status: 'CONFIRMED' }])
    await press('Yes, Gym Co repeats')
    expect(wrapper.find('select[aria-label="Add Gym Co to a line"]').exists()).toBe(true)
  })

  it('still counts a confirmed bill that couldn’t go on the plan, and says so', async () => {
    const { wrapper, press } = await mountList()
    vi.mocked(answerPlanChanges).mockRejectedValue(new Error('offline'))
    vi.mocked(getRecurringCandidates).mockResolvedValue([{ ...gym, status: 'CONFIRMED' }])
    await press('Yes, Gym Co repeats')
    expect(wrapper.text()).toContain('Gym Co repeats, but we couldn’t add it to your plan.')
    expect(wrapper.get('.columns').text()).toContain('Gym Co')
  })

  it('can leave a bill just confirmed out of the plan', async () => {
    const { wrapper, press } = await mountList()
    const asking = { ...start, changes: [{ ...addPhone, id: 'gym', name: 'Gym Co', line: null }] }
    vi.mocked(answerPlanChanges).mockResolvedValue(asking)
    vi.mocked(getPlanChanges).mockResolvedValue(asking)
    vi.mocked(getRecurringCandidates).mockResolvedValue([{ ...gym, status: 'CONFIRMED' }])
    await press('Yes, Gym Co repeats')
    vi.mocked(answerPlanChanges).mockResolvedValue({ ...start, changes: [] })
    await press('Skip: Gym Co')
    expect(answerPlanChanges).toHaveBeenLastCalledWith([
      { id: 'gym', type: 'ADD', accepted: false, amount: 55 },
    ])
    expect(wrapper.get('.guesses').text()).toContain('Gym Co stays out of your plan')
  })

  it('offers a plan when there is none, and says when it can’t check', async () => {
    vi.mocked(getPlanChanges).mockResolvedValue(null)
    const { wrapper } = await mountList()
    expect(wrapper.get('.in-plan').text()).toBe('Make a spending plan with these filled in')

    vi.mocked(getPlanChanges).mockRejectedValue(new Error('offline'))
    const { wrapper: failed } = await mountList()
    expect(failed.get('.in-plan').text()).toContain('We couldn’t check your spending plan.')
    expect(failed.get('.columns').text()).toContain('Landlord')
  })
})
