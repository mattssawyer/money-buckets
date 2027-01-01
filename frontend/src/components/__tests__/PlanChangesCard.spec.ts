import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import PlanChangesCard from '../PlanChangesCard.vue'
import {
  answerPlanChanges,
  getPlanChanges,
  undoPlanChange,
  type PlanChange,
  type PlanChangesResponse,
} from '../../api/SpendingPlanService'

vi.mock('../../api/SpendingPlanService', () => ({
  answerPlanChanges: vi.fn<() => void>(),
  getPlanChanges: vi.fn<() => void>(),
  undoPlanChange: vi.fn<() => void>(),
}))
enableAutoUnmount(afterEach)

const netflix: PlanChange = {
  id: 'netflix',
  type: 'AMOUNT',
  name: 'Netflix',
  bucket: 'FIXED_COSTS',
  line: 'Subscriptions',
  amount: 19.99,
  plan_amount: 17.99,
  line_amount: null,
  ended: null,
  category: 'ENTERTAINMENT',
  category_detailed: null,
}
const mystery: PlanChange = {
  ...netflix,
  id: 'mystery',
  type: 'ADD',
  name: 'Mystery Co',
  bucket: null,
  line: null,
  amount: 12,
  plan_amount: null,
}
const spotify: PlanChange = {
  ...netflix,
  id: 'spotify',
  type: 'REMOVE',
  name: 'Spotify',
  amount: null,
  plan_amount: 11.99,
  ended: 'STOPPED',
}
const withChanges = (...changes: PlanChange[]): PlanChangesResponse => ({
  on_plan: [],
  changes,
  lines: [
    { bucket: 'FIXED_COSTS', name: 'Phone' },
    { bucket: 'SAVINGS', name: 'Gifts' },
  ],
})

async function mountCard(...changes: PlanChange[]) {
  vi.mocked(getPlanChanges).mockResolvedValue(withChanges(...changes))
  const wrapper = mount(PlanChangesCard, {
    attachTo: document.body,
    global: { plugins: [[PrimeVue, { unstyled: true }]] },
  })
  await flushPromises()
  return wrapper
}

const press = async (wrapper: Awaited<ReturnType<typeof mountCard>>, label: string) => {
  await wrapper.get(`[aria-label="${label}"]`).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('plan changes card', () => {
  it('is not there when nothing changed', async () => {
    const wrapper = await mountCard()
    expect(wrapper.find('section').exists()).toBe(false)
  })

  it('takes a new amount, as the user was shown it, and goes away', async () => {
    const wrapper = await mountCard(netflix)
    expect(wrapper.text()).toContain('Netflix went up to $19.99 a month')
    expect(wrapper.text()).toContain('Your plan has $17.99 under Subscriptions')
    vi.mocked(answerPlanChanges).mockResolvedValue(withChanges())

    await press(wrapper, 'Update: Netflix')

    expect(answerPlanChanges).toHaveBeenCalledWith([
      { id: 'netflix', type: 'AMOUNT', accepted: true, amount: 19.99 },
    ])
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.find('section').exists()).toBe(false)
  })

  it('lets an ignored change be taken back', async () => {
    const wrapper = await mountCard(netflix)
    vi.mocked(answerPlanChanges).mockResolvedValue(withChanges())
    await press(wrapper, 'Ignore: Netflix')
    expect(wrapper.text()).toContain('Netflix stays as it is')
    expect(wrapper.emitted('changed')).toBeUndefined()

    vi.mocked(undoPlanChange).mockResolvedValue(withChanges(netflix))
    await press(wrapper, 'Undo ignoring Netflix')
    expect(undoPlanChange).toHaveBeenCalledWith('netflix', false)
    expect(wrapper.text()).toContain('Netflix went up')
  })

  it('asks for a line when a bill has none, and leaves it out of Update all', async () => {
    const wrapper = await mountCard(netflix, mystery, spotify)
    vi.mocked(answerPlanChanges).mockResolvedValue(withChanges(mystery))
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Update all')!
      .trigger('click')
    await flushPromises()
    expect(vi.mocked(answerPlanChanges).mock.calls[0]![0].map((each) => each.id)).toEqual([
      'netflix',
      'spotify',
    ])

    await wrapper.get('select').setValue('1')
    await flushPromises()
    expect(answerPlanChanges).toHaveBeenLastCalledWith([
      { id: 'mystery', type: 'ADD', accepted: true, amount: 12, bucket: 'SAVINGS', line: 'Gifts' },
    ])
  })

  it('shows the current changes when one is out of date', async () => {
    const wrapper = await mountCard(netflix)
    vi.mocked(answerPlanChanges).mockResolvedValue('outdated')
    vi.mocked(getPlanChanges).mockResolvedValue(withChanges({ ...netflix, amount: 22.99 }))
    await press(wrapper, 'Update: Netflix')
    expect(wrapper.text()).toContain('Something changed since this was loaded')
    expect(wrapper.text()).toContain('$22.99')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('keeps the change when it can’t be saved', async () => {
    const wrapper = await mountCard(netflix)
    vi.mocked(answerPlanChanges).mockRejectedValue(new Error('offline'))
    await press(wrapper, 'Update: Netflix')
    expect(wrapper.text()).toContain('We couldn’t save that')
    expect(wrapper.text()).toContain('Netflix went up')
  })
})
