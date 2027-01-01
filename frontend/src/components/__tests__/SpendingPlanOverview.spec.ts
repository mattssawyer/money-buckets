import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, RouterLinkStub } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import SpendingPlanOverview from '../SpendingPlanOverview.vue'
import type { SpendingByBucket } from '../../api/PlaidService'
import type { PlanShareResponse } from '../../api/SpendingPlanService'
import { bucketSpending, charge, spendingOf } from '../../spendingPlan/__tests__/spendingFixture'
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

/** The first days of a month: rent paid, one subscription, and lunch. */
const spending = spendingOf(
  bucketSpending('FIXED_COSTS', [
    charge({ merchant_name: 'Landlord', amount: 1450, plan_line: 'Rent/mortgage' }),
    charge({ merchant_name: 'Netflix', amount: 15.49, plan_line: 'Subscriptions' }),
  ]),
  bucketSpending('GUILT_FREE', [charge({ merchant_name: 'Cafe', amount: 20 })]),
)

function mountOverview(
  saved: SavedPlan = plan,
  props: { spending?: SpendingByBucket; spendingFailed?: boolean } = { spending },
) {
  return mount(SpendingPlanOverview, {
    props: { plan: saved, ...props },
    global: { stubs: { RouterLink: RouterLinkStub }, plugins: [[PrimeVue, { unstyled: true }]] },
  })
}

function flowLine(wrapper: ReturnType<typeof mountOverview>, name: string) {
  const found = wrapper.findAll('.line').find((element) => element.text().startsWith(name))
  if (!found) throw new Error(`Not in the flow: ${name}`)
  return found.text().slice(name.length)
}

function section(wrapper: ReturnType<typeof mountOverview>, id: string) {
  return wrapper.get(`[aria-labelledby="overview-${id}-heading"]`)
}

function line(wrapper: ReturnType<typeof mountOverview>, name: string) {
  const found = wrapper
    .findAll('.plan-line')
    .find((element) => element.get('.line-name').text().startsWith(name))
  if (!found) throw new Error(`Line not found: ${name}`)
  return found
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

  it('is headed by the guilt-free money that’s left', () => {
    const wrapper = mountOverview()

    expect(wrapper.get('#plan-left-heading').text()).toContain('Left for guilt-free spending in')
    expect(wrapper.get('.headline-amount').text()).toBe('$3,281')
    expect(wrapper.text()).toContain('$20 of $3,301 spent')
  })

  it('shows where the money goes, and takes you to a bucket’s lines', async () => {
    const wrapper = mountOverview()

    // Automatic buckets count at what's planned, whether or not it has gone out.
    expect(flowLine(wrapper, 'Subscriptions')).toBe('$27')
    expect(flowLine(wrapper, 'Vacations')).toBe('$200')
    expect(flowLine(wrapper, 'Left to spend')).toBe('$3,281')

    const scrolled = vi.fn<() => void>()
    section(wrapper, 'savings').element.scrollIntoView = scrolled
    await wrapper.get('[aria-label="Savings $200, go to its lines"]').trigger('click')
    expect(scrolled).toHaveBeenCalled()
  })

  it('gives each bucket’s share of income and its target', () => {
    const shares = mountOverview().get('[aria-label="How your income splits"]').text()

    expect(shares).toContain('Fixed costs 29%')
    expect(shares).toContain('Target 50–60%')
    expect(shares).toContain('Target ~10%')
  })

  it('says how much is over the plan', () => {
    const wrapper = mountOverview(plan, {
      spending: spendingOf(bucketSpending('GUILT_FREE', [charge({ amount: 5300 })])),
    })

    expect(wrapper.get('#plan-left-heading').text()).toContain('Over your guilt-free spending for')
    expect(wrapper.get('.headline-amount').text()).toBe('$1,999')
    expect(wrapper.get('.over-label').text()).toContain('$1,999')
  })

  it('opens a line to what’s planned and what went out', async () => {
    const wrapper = mountOverview()
    const subscriptions = line(wrapper, 'Subscriptions')

    expect(subscriptions.text()).toContain('$15 of $27')
    expect(subscriptions.find('.plan-bar').exists()).toBe(true)
    // Paid in full, so there's a check in place of a bar.
    expect(line(wrapper, 'Rent/mortgage').find('.plan-bar').exists()).toBe(false)
    expect(line(wrapper, 'Rent/mortgage').find('[aria-label="Done"]').exists()).toBe(true)

    await subscriptions.get('button').trigger('click')

    expect(subscriptions.get('button').attributes('aria-expanded')).toBe('true')
    expect(subscriptions.get('.line-details').text()).toContain('Spotify')
    expect(subscriptions.get('.line-details').text()).toContain('$15.49')
  })

  it('skips lines left blank', () => {
    const wrapper = mountOverview()

    expect(section(wrapper, 'fixedCosts').text()).not.toContain('Clothes')
    expect(section(wrapper, 'investments').text()).not.toContain('Roth IRA')
  })

  it('folds lines with nothing on them into one row once some have', async () => {
    const wrapper = mountOverview(plan, {
      spending: spendingOf(
        bucketSpending('FIXED_COSTS', [charge({ amount: 1450, plan_line: 'Rent/mortgage' })]),
      ),
    })
    const fixedCosts = section(wrapper, 'fixedCosts')

    const fold = fixedCosts.get('.quiet-toggle')
    expect(fold.text()).toContain('2 more, nothing yet')
    expect(fold.text()).toContain('Subscriptions, Buffer')
    expect(fold.text()).toContain('$249')
    expect(fixedCosts.findAll('.plan-line')).toHaveLength(1)

    await fold.trigger('click')
    expect(fixedCosts.findAll('.plan-line')).toHaveLength(3)
  })

  it('lists the whole plan while nothing has gone out', () => {
    const wrapper = mountOverview(plan, { spending: spendingOf() })

    expect(wrapper.find('.quiet-toggle').exists()).toBe(false)
    expect(section(wrapper, 'fixedCosts').findAll('.plan-line')).toHaveLength(3)
  })

  it('shows the plan alone, and says so, when spending can’t be loaded', async () => {
    const wrapper = mountOverview(plan, { spendingFailed: true })

    expect(wrapper.text()).toContain('We couldn’t load this month’s spending')
    expect(wrapper.find('.plan-bar').exists()).toBe(false)
    expect(wrapper.find('.headline-amount').exists()).toBe(false)
    expect(flowLine(wrapper, 'To spend')).toBe('$3,301')
    expect(line(wrapper, 'Rent/mortgage').text()).toContain('$1,450')

    await button(wrapper, 'Try again').trigger('click')
    expect(wrapper.emitted('retrySpending')).toHaveLength(1)
  })

  it('says when some spending is still being sorted', () => {
    const wrapper = mountOverview(plan, {
      spending: spendingOf(bucketSpending('UNSORTED', [charge({ amount: 80 })])),
    })

    expect(wrapper.text()).toContain('$80 is still being sorted, so this may change.')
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

    expect(section(wrapper, 'investments').text()).toContain('From your paycheck · 6% of gross pay')
  })

  it('lists the miscellaneous buffer under fixed costs, unless it is zero', () => {
    const buffer = '[aria-label="Miscellaneous buffer (15%) $221.62, change"]'
    expect(section(mountOverview(), 'fixedCosts').find(buffer).exists()).toBe(true)

    const withoutBuffer = mountOverview({
      ...plan,
      bufferPercent: 0,
      evaluation: fromEvaluation({ ...evaluation, buffer: 0 }),
    })
    expect(withoutBuffer.text()).not.toContain('Miscellaneous buffer')
  })

  it('asks for one bucket’s transactions', async () => {
    const wrapper = mountOverview()

    await wrapper.get('[aria-label="See transactions: Savings"]').trigger('click')

    expect(wrapper.emitted('openTransactions')).toEqual([['SAVINGS']])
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

    const shares = wrapper.get('[aria-label="How your income splits"]').text()
    expect(shares).toContain('Fixed costs 106% · over target')
    expect(shares).toContain('Guilt-free spending -37% · over income')
  })

  it('asks for take-home pay when the plan has none', () => {
    const wrapper = mountOverview({
      ...plan,
      takeHome: null,
      plan: defaultPlan(),
      evaluation: fromEvaluation(evaluationResponse()),
    })

    expect(wrapper.text()).toContain('Add your take-home pay to see what’s left.')
    expect(wrapper.find('.headline-amount').exists()).toBe(false)
    expect(wrapper.find('.money-flow').exists()).toBe(false)
    expect(wrapper.find('[aria-label="How your income splits"]').exists()).toBe(false)
    // Only guilt-free spending, which needs no plan, has anything to list.
    expect(wrapper.findAll('.bucket-empty')).toHaveLength(2)
  })

  it('asks the page to start over, and links to the accounts it is built from', async () => {
    const wrapper = mountOverview()

    await button(wrapper, 'Start over').trigger('click')

    expect(wrapper.emitted('startOver')).toHaveLength(1)
    expect(wrapper.getComponent(RouterLinkStub).props('to')).toBe('/accounts')
  })
})
