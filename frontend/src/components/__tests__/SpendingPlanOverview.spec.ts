import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import SpendingPlanOverview from '../SpendingPlanOverview.vue'
import type { PlanShareResponse } from '../../api/SpendingPlanService'
import { evaluationResponse } from '../../spendingPlan/__tests__/evaluationFixture'
import { defaultPlan } from '../../spendingPlan/plan'
import { fromEvaluation, type SavedPlan } from '../../spendingPlan/savedPlan'

enableAutoUnmount(afterEach)

function part(
  amount: number,
  share: number | null,
  status: PlanShareResponse['status'],
  min: number,
  max: number,
  flagged = false,
) {
  return { amount, share, status, target: { min, max }, flagged }
}

// The server's evaluation of the plan below: 5,200 take-home + 600 from the paycheck.
const evaluation = evaluationResponse({
  plan_income: 5800,
  from_paycheck: 600,
  fixed_cost_subtotal: 1477.48,
  buffer: 221.62,
  buckets: {
    FIXED_COSTS: part(1699.1, 29, 'below', 50, 60),
    INVESTMENTS: part(600, 10, 'within', 10, 10),
    SAVINGS: part(200, 3, 'below', 5, 10),
  },
  guilt_free: part(3300.9, 57, 'above', 20, 35),
})

const plan: SavedPlan = {
  evaluation: fromEvaluation(evaluation),
  accountId: 'checking',
  takeHome: 5200,
  grossPay: null,
  bufferPercent: 15,
  updatedAt: '2026-09-22T19:30:00Z',
  plan: {
    fixedCosts: [
      { name: 'Rent/mortgage', amount: 1450, items: [], fromPaycheck: false },
      {
        name: 'Subscriptions',
        amount: null,
        fromPaycheck: false,
        items: [
          { name: 'Netflix', amount: 15.49, streamId: 'netflix' },
          { name: 'Spotify', amount: 11.99, streamId: 'spotify' },
        ],
      },
      { name: 'Clothes', amount: null, items: [], fromPaycheck: false },
    ],
    investments: [
      { name: '401(k)', amount: 600, items: [], fromPaycheck: true },
      { name: 'Roth IRA', amount: null, items: [], fromPaycheck: false },
    ],
    savings: [{ name: 'Vacations', amount: 200, items: [], fromPaycheck: false }],
  },
}

function mountOverview(saved: SavedPlan = plan) {
  return mount(SpendingPlanOverview, {
    props: { plan: saved },
    global: { stubs: { RouterLink: RouterLinkStub }, plugins: [[PrimeVue, { unstyled: true }]] },
  })
}

function button(wrapper: ReturnType<typeof mountOverview>, label: string) {
  const result = wrapper.findAll('button').find((element) => element.text() === label)
  if (!result) throw new Error(`Button not found: ${label}`)
  return result
}

describe('spending plan overview', () => {
  it('shows plan income with the paycheck contribution added back', () => {
    const wrapper = mountOverview()

    expect(wrapper.get('[aria-label="Plan income"]').text()).toBe('$5,800')
    expect(wrapper.text()).toContain('$5,200 take-home + $600 from your paycheck')
    expect(wrapper.text()).toContain('Saved Sep 22, 2026')
  })

  it('breaks income into the four buckets with shares and targets', () => {
    const wrapper = mountOverview()

    expect(wrapper.get('[aria-label="Fixed costs amount"]').text()).toBe('$1,699.10')
    expect(wrapper.get('[aria-label="Investments amount"]').text()).toBe('$600')
    expect(wrapper.get('[aria-label="Savings amount"]').text()).toBe('$200')
    expect(wrapper.get('[aria-label="Guilt-free spending amount"]').text()).toBe('$3,300.90')
    expect(wrapper.text()).toContain('Target 50–60%')
    expect(wrapper.text()).toContain('Target ~10%')
    expect(wrapper.get('[role="img"]').attributes('aria-label')).toBe(
      'How income splits: Fixed costs 29%, Investments 10%, Savings 3%, Guilt-free spending 57%',
    )
    expect(wrapper.findAll('.split-segment')).toHaveLength(4)
  })

  it('lists planned lines with their breakdowns and skips blank ones', () => {
    const wrapper = mountOverview()
    const fixedCosts = wrapper.get('[aria-labelledby="overview-fixedCosts-heading"]')

    expect(fixedCosts.text()).toContain('Rent/mortgage')
    expect(fixedCosts.text()).toContain('Netflix')
    expect(fixedCosts.text()).toContain('$27.48')
    expect(fixedCosts.text()).not.toContain('Clothes')
    expect(wrapper.get('[aria-labelledby="overview-investments-heading"]').text()).toContain(
      'From paycheck',
    )
    expect(wrapper.get('[aria-labelledby="overview-investments-heading"]').text()).not.toContain(
      'Roth IRA',
    )
  })

  it('says when a paycheck line is a percent of gross pay', () => {
    const wrapper = mountOverview({
      ...plan,
      grossPay: 10000,
      plan: {
        ...plan.plan,
        investments: [
          { name: '401(k)', amount: 600, items: [], fromPaycheck: true, percentOfGross: 6 },
        ],
      },
    })

    expect(wrapper.get('[aria-labelledby="overview-investments-heading"]').text()).toContain(
      'From paycheck · 6% of gross pay',
    )
  })

  it('lists the miscellaneous buffer under fixed costs, unless it is zero', () => {
    const wrapper = mountOverview()
    const fixedCosts = wrapper.get('[aria-labelledby="overview-fixedCosts-heading"]')

    expect(fixedCosts.get('.buffer-line').text()).toBe('Miscellaneous buffer (15%) $221.62')
    expect(fixedCosts.get('.bucket-total').text()).toBe('$1,699.10')

    const withoutBuffer = mountOverview({
      ...plan,
      bufferPercent: 0,
      evaluation: fromEvaluation({
        ...evaluation,
        buffer: 0,
        buckets: { ...evaluation.buckets, FIXED_COSTS: part(1477.48, 25, 'below', 50, 60) },
      }),
    })
    expect(withoutBuffer.find('.buffer-line').exists()).toBe(false)
    expect(withoutBuffer.get('[aria-label="Fixed costs amount"]').text()).toBe('$1,477.48')
  })

  it('opens the buffer for changing when it is clicked', async () => {
    const wrapper = mountOverview()

    await wrapper.get('[aria-label^="Miscellaneous buffer"]').trigger('click')

    expect(wrapper.emitted('editBuffer')).toHaveLength(1)
  })

  it('flags fixed costs over target and a plan that exceeds income', () => {
    const wrapper = mountOverview({
      ...plan,
      takeHome: 2000,
      plan: {
        ...plan.plan,
        fixedCosts: [{ name: 'Rent/mortgage', amount: 2400, items: [], fromPaycheck: false }],
      },
      evaluation: fromEvaluation(
        evaluationResponse({
          plan_income: 2600,
          from_paycheck: 600,
          fixed_cost_subtotal: 2400,
          buffer: 360,
          buckets: {
            FIXED_COSTS: part(2760, 106, 'above', 50, 60, true),
            INVESTMENTS: part(600, 23, 'above', 10, 10),
            SAVINGS: part(200, 8, 'within', 5, 10),
          },
          guilt_free: part(-960, -37, 'below', 20, 35, true),
        }),
      ),
    })

    expect(wrapper.text()).toContain('106% · over target')
    expect(wrapper.text()).toContain('-37% · over income')
    expect(wrapper.get('[aria-label="Guilt-free spending amount"]').text()).toBe('-$960')
    expect(wrapper.findAll('.split-segment')).toHaveLength(3)
  })

  it('asks for take-home pay when the plan has none', () => {
    const wrapper = mountOverview({
      ...plan,
      takeHome: null,
      plan: defaultPlan(),
      evaluation: fromEvaluation(evaluationResponse()),
    })

    expect(wrapper.text()).toContain('Add your take-home pay to see how it splits.')
    expect(wrapper.find('[role="img"]').exists()).toBe(false)
    expect(wrapper.findAll('.bucket-empty')).toHaveLength(3)
  })

  it('asks the page to start over, and links to the accounts it is built from', async () => {
    const wrapper = mountOverview()

    await button(wrapper, 'Start over').trigger('click')

    expect(wrapper.emitted('startOver')).toHaveLength(1)
    expect(wrapper.getComponent(RouterLinkStub).props('to')).toBe('/accounts')
  })
})
