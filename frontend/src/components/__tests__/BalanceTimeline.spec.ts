import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import type { ComingDay } from '../../accounts/forecast'
import BalanceTimeline from '../BalanceTimeline.vue'

const past = [
  { date: '2026-09-01', value: 100 },
  { date: '2026-09-02', value: 1400 },
  { date: '2026-09-03', value: 700 },
]
const coming: ComingDay[] = [
  { date: '2026-09-04', value: 700, events: [], payday: false },
  { date: '2026-09-05', value: 100, events: ['Landlord'], payday: false },
  { date: '2026-09-06', value: 1400, events: ['Acme'], payday: true },
]

function mountTimeline(props: Partial<InstanceType<typeof BalanceTimeline>['$props']> = {}) {
  const wrapper = mount(BalanceTimeline, {
    props: { past, coming, days: 3, since: '2026-09-02', ...props },
  })
  vi.spyOn(wrapper.get('svg').element, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 600,
  } as DOMRect)
  return wrapper
}

async function pointAt(wrapper: ReturnType<typeof mountTimeline>, clientX: number) {
  wrapper.get('svg').element.dispatchEvent(new MouseEvent('pointermove', { clientX }))
  await nextTick()
}

describe('BalanceTimeline', () => {
  it('runs from the lowest day to the highest, with the days ahead drawn apart', () => {
    const days = mountTimeline().findAll('g')

    expect(days.map((day) => day.findAll('.dot').length)).toEqual([1, 14, 7, 7, 1, 14])
    expect(days.map((day) => day.classes('day-future'))).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
    ])
  })

  it('stays level when the balance never moves', () => {
    const flat = past.map((day) => ({ ...day, value: -50 }))
    const days = mountTimeline({ past: flat, coming: [] }).findAll('g')

    expect(days.map((day) => day.findAll('.dot').length)).toEqual([7, 7, 7])
  })

  it('picks out the pay period, up to payday', () => {
    const days = mountTimeline().findAll('g')

    expect(days.map((day) => day.classes('day-current'))).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
    ])
  })

  it('reports the day pointed at, and nothing once the pointer leaves', async () => {
    const wrapper = mountTimeline()

    await pointAt(wrapper, 450)
    await wrapper.get('svg').trigger('pointerleave')

    expect(wrapper.emitted('point')).toEqual([[coming[1]], [null]])
  })

  it('leaves days before the history blank, and counts pointing from the first real one', async () => {
    const wrapper = mountTimeline({ days: 6 })
    expect(wrapper.findAll('svg > .dot')).toHaveLength(3)

    await pointAt(wrapper, 10)

    expect(wrapper.emitted('point')).toEqual([[past[0]]])
  })

  it('picks out a day pointed at elsewhere', () => {
    const lit = mountTimeline({ highlight: '2026-09-05' }).findAll('.day-lit')
    expect(lit).toHaveLength(1)
  })

  it('describes the past and what’s ahead for screen readers', () => {
    const label = mountTimeline().get('svg').attributes('aria-label')

    expect(label).toContain('from $100.00')
    expect(label).toContain('to $700.00 today')
    expect(label).toContain('would make it $1,400.00')
    expect(mountTimeline({ coming: [] }).get('svg').attributes('aria-label')).not.toContain('Known')
  })
})
