import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import PlanCheckIn from '../PlanCheckIn.vue'
import {
  answerPlanChanges,
  finishPlanCheckIn,
  getPlanCheckIn,
  previewPlanCheckIn,
  undoPlanCheckIn,
  type PlanChange,
  type PlanCheckIn as CheckIn,
} from '../../api/SpendingPlanService'

vi.mock('../../api/SpendingPlanService', () => ({
  answerPlanChanges: vi.fn<() => void>(),
  finishPlanCheckIn: vi.fn<() => void>(),
  getPlanCheckIn: vi.fn<() => void>(),
  previewPlanCheckIn: vi.fn<() => void>(),
  undoPlanCheckIn: vi.fn<() => void>(),
}))
enableAutoUnmount(afterEach)

const internet: PlanChange = {
  id: 'internet',
  type: 'AMOUNT',
  name: 'Internet Co',
  bucket: 'FIXED_COSTS',
  line: 'Internet',
  amount: 40,
  plan_amount: 25,
  line_amount: null,
  ended: null,
  category: null,
  category_detailed: null,
  since: '2026-11-03',
}
const gym: PlanChange = {
  ...internet,
  id: 'gym',
  type: 'ADD',
  name: 'City Gym',
  line: 'Subscriptions',
  amount: 28,
  plan_amount: null,
  since: null,
}
const transfer: PlanChange = { ...gym, id: 'transfer', name: 'Transfer', bucket: null, line: null }
const pay: PlanChange = {
  ...internet,
  id: 'take-home',
  type: 'PAY',
  name: null,
  bucket: null,
  line: null,
  amount: 3000,
  plan_amount: 4500,
}
const stopped: PlanChange = { ...pay, id: 'take-home-stopped:x', type: 'PAY_STOPPED', amount: null }

const due = (...changes: PlanChange[]): CheckIn => ({
  month: '2027-01-01',
  due: true,
  changes,
  lines: [
    { bucket: 'FIXED_COSTS', name: 'Internet' },
    { bucket: 'SAVINGS', name: 'Gifts' },
  ],
  guilt_free: 1560,
  can_undo: false,
})
const done: CheckIn = { ...due(), due: false, guilt_free: 1515, can_undo: true }

async function mountCheckIn(checkIn: CheckIn | null) {
  vi.mocked(getPlanCheckIn).mockResolvedValue(checkIn)
  const wrapper = mount(PlanCheckIn, {
    attachTo: document.body,
    global: { plugins: [[PrimeVue, { unstyled: true }]], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  const press = async (label: string) => {
    const button = wrapper
      .findAll('button')
      .find((each) => each.text() === label || each.attributes('aria-label') === label)
    if (!button) throw new Error(`Button not found: ${label}`)
    await button.trigger('click')
    await flushPromises()
  }
  const text = () => wrapper.text().replace(/\s+/g, ' ')
  return { wrapper, press, text }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 9) })
  vi.mocked(previewPlanCheckIn).mockResolvedValue(1515)
  return () => vi.useRealTimers()
})

describe('monthly check-in', () => {
  it('asks for the month it is here, and stays out of the way without a plan', async () => {
    const { wrapper } = await mountCheckIn(null)
    expect(getPlanCheckIn).toHaveBeenCalledWith('2027-01-01')
    expect(wrapper.find('div').exists()).toBe(false)
  })

  it('takes every change with one button, and says what it comes to', async () => {
    const { wrapper, press, text } = await mountCheckIn(due(internet, gym))
    expect(text()).toContain('January’s plan is ready')
    expect(text()).toContain(
      '2 bills changed. You’ll have $1,515 to spend guilt-free, $45 less than December.',
    )
    expect(text()).toContain('Since November')
    expect(text()).toContain('New, under Subscriptions')

    vi.mocked(finishPlanCheckIn).mockResolvedValue(done)
    await press('Use this plan')
    expect(finishPlanCheckIn).toHaveBeenCalledWith('2027-01-01', [
      { id: 'internet', type: 'AMOUNT', accepted: true, amount: 40 },
      { id: 'gym', type: 'ADD', accepted: true, amount: 28 },
    ])
    expect(text()).toContain('January’s plan is set. $1,515 to spend guilt-free.')
    expect(wrapper.emitted('changed')).toHaveLength(1)

    vi.mocked(undoPlanCheckIn).mockResolvedValue(due(internet, gym))
    await press('Undo')
    expect(text()).toContain('January’s plan is ready')
    expect(wrapper.emitted('changed')).toHaveLength(2)
  })

  it('leaves out what is skipped, and the total follows', async () => {
    const { press, text } = await mountCheckIn(due(internet, gym))
    vi.mocked(previewPlanCheckIn).mockResolvedValue(1543)
    await press('Skip City Gym')
    expect(previewPlanCheckIn).toHaveBeenLastCalledWith('2027-01-01', [
      { id: 'internet', type: 'AMOUNT', accepted: true, amount: 40 },
    ])
    expect(text()).toContain('1 bill changed. You’ll have $1,543')
    expect(text()).toContain('Left out of your plan')

    await press('Skip Internet Co')
    expect(text()).toContain('Stays at $25')
    expect(text()).toContain('$1,560 to spend guilt-free, the same as December')
    vi.mocked(finishPlanCheckIn).mockResolvedValue({ ...done, guilt_free: 1560 })
    await press('Keep December’s plan')
    expect(vi.mocked(finishPlanCheckIn).mock.calls[0]![1].map((each) => each.accepted)).toEqual([
      false,
      false,
    ])
    expect(text()).toContain('January’s plan is the same as December’s')
  })

  it('leaves out a bill with no line until one is picked', async () => {
    const { wrapper, press, text } = await mountCheckIn(due(internet, transfer))
    expect(text()).toContain('1 bill changed.')
    await wrapper.get('select').setValue('1')
    await flushPromises()
    expect(text()).toContain('2 bills changed.')
    vi.mocked(finishPlanCheckIn).mockResolvedValue(done)
    await press('Use this plan')
    expect(vi.mocked(finishPlanCheckIn).mock.calls[0]![1][1]).toEqual({
      id: 'transfer',
      type: 'ADD',
      accepted: true,
      amount: 28,
      bucket: 'SAVINGS',
      line: 'Gifts',
    })
  })

  it('needs nothing from the user when nothing changed', async () => {
    vi.mocked(finishPlanCheckIn).mockResolvedValue({ ...done, can_undo: false })
    const { wrapper, text } = await mountCheckIn(due())
    expect(finishPlanCheckIn).toHaveBeenCalledWith('2027-01-01', [])
    expect(text()).toBe('Nothing changed. January’s plan is the same as December’s.')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('is gone once the month is done', async () => {
    const { wrapper } = await mountCheckIn(done)
    expect(wrapper.find('div').exists()).toBe(false)
  })

  it('brings up pay that dropped or stopped without waiting for the month', async () => {
    const waiting = { ...done, can_undo: false, changes: [pay, stopped] }
    const { wrapper, press, text } = await mountCheckIn(waiting)
    expect(text()).toContain('Your pay went down to $3,000 a month')
    expect(text()).toContain('Your pay seems to have stopped')
    expect(text()).not.toContain('plan is ready')

    vi.mocked(answerPlanChanges).mockResolvedValue({ on_plan: [], changes: [], lines: [] })
    vi.mocked(getPlanCheckIn).mockResolvedValue({ ...waiting, changes: [stopped] })
    await press('Update your pay')
    expect(answerPlanChanges).toHaveBeenCalledWith([
      { id: 'take-home', type: 'PAY', accepted: true, amount: 3000 },
    ])
    expect(wrapper.emitted('changed')).toHaveLength(1)

    vi.mocked(getPlanCheckIn).mockResolvedValue({ ...waiting, changes: [] })
    await press('OK, hide this')
    expect(wrapper.find('section').exists()).toBe(false)
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('shows what it is now when something changed meanwhile', async () => {
    const { press, text, wrapper } = await mountCheckIn(due(internet))
    vi.mocked(finishPlanCheckIn).mockResolvedValue('outdated')
    vi.mocked(getPlanCheckIn).mockResolvedValue(due({ ...internet, amount: 45 }))
    await press('Use this plan')
    expect(text()).toContain('Something changed since this was loaded')
    expect(text()).toContain('$45')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('keeps the card when it can’t be saved', async () => {
    const { press, text } = await mountCheckIn(due(internet))
    vi.mocked(finishPlanCheckIn).mockRejectedValue(new Error('offline'))
    await press('Use this plan')
    expect(text()).toContain('We couldn’t save that')
    expect(text()).toContain('January’s plan is ready')
  })
})
