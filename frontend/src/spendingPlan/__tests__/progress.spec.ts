import { describe, expect, it } from 'vitest'
import { daysLeftInMonth, partProgress, planLeft } from '../progress'
import { fromEvaluation, type SavedPlan } from '../savedPlan'
import { evaluationResponse } from './evaluationFixture'
import { bucketSpending, charge, spendingOf } from './spendingFixture'

function share(amount: number) {
  return {
    amount,
    share: 0,
    target: { min: 0, max: 0 },
    status: 'within' as const,
    flagged: false,
  }
}

const saved: SavedPlan = {
  accountId: 'checking',
  takeHome: 4000,
  grossPay: null,
  bufferPercent: 10,
  updatedAt: '2026-09-01T00:00:00Z',
  evaluation: fromEvaluation(
    evaluationResponse({
      from_paycheck: 300,
      buffer: 150,
      buckets: {
        FIXED_COSTS: share(1650),
        INVESTMENTS: share(500),
        SAVINGS: share(200),
      },
      guilt_free: share(1950),
    }),
  ),
  plan: {
    fixedCosts: [
      { name: 'Rent', amount: 1200, items: [], fromPaycheck: false },
      { name: 'Groceries', amount: 300, items: [], fromPaycheck: false },
      { name: 'Clothes', amount: null, items: [], fromPaycheck: false },
    ],
    investments: [
      { name: '401(k)', amount: 300, items: [], fromPaycheck: true },
      { name: 'Roth IRA', amount: 200, items: [], fromPaycheck: false },
    ],
    savings: [{ name: 'Vacations', amount: 200, items: [], fromPaycheck: false }],
  },
}

function fixedCosts(...charges: Parameters<typeof charge>[0][]) {
  const spending = spendingOf(
    bucketSpending(
      'FIXED_COSTS',
      charges.map((each) => charge(each)),
    ),
  )
  return partProgress(saved, spending, 'fixedCosts')
}

describe('progress against the plan', () => {
  it('puts each charge on its line, newest first', () => {
    const { lines } = fixedCosts(
      { plan_line: 'Groceries', amount: 40, date: '2026-09-02' },
      { plan_line: 'Groceries', amount: 60, date: '2026-09-09' },
    )

    const groceries = lines.find((line) => line.name === 'Groceries')!
    expect(groceries).toMatchObject({ planned: 300, spent: 100, state: 'PARTLY' })
    expect(groceries.charges.map((each) => each.amount)).toEqual([60, 40])
  })

  it('calls a line done to the dollar, and over only past that', () => {
    const state = (amount: number) => fixedCosts({ plan_line: 'Rent', amount }).lines[0]!.state

    expect(state(1199.8)).toBe('DONE')
    expect(state(1200.4)).toBe('DONE')
    expect(state(1201)).toBe('OVER')
    expect(state(1100)).toBe('PARTLY')
  })

  it('counts the user’s share of a shared account', () => {
    const { lines } = fixedCosts({ plan_line: 'Rent', amount: 2400, share_percent: 50 })

    expect(lines[0]).toMatchObject({ spent: 1200, state: 'DONE' })
  })

  it('lists every charge, so the lines add up to the bucket', () => {
    const part = fixedCosts(
      { plan_line: 'Rent', amount: 1200 },
      { plan_line: 'Clothes', amount: 50 },
      { plan_line: 'Old line', amount: 20 },
      { amount: 5 },
    )

    expect(part.lines.map((line) => [line.name, line.spent, line.state])).toEqual([
      ['Rent', 1200, 'DONE'],
      ['Groceries', 0, 'NONE'],
      ['Clothes', 50, 'UNPLANNED'],
      ['Old line', 20, 'UNPLANNED'],
      ['Everything else', 5, 'UNPLANNED'],
      ['Miscellaneous buffer (10%)', 0, 'NONE'],
    ])
    expect(part).toMatchObject({ planned: 1650, spent: 1275, left: 375 })
  })

  it('counts what the paycheck puts in, which never reaches the bank', () => {
    const part = partProgress(saved, spendingOf(), 'investments')

    expect(part).toMatchObject({ planned: 500, spent: 300, left: 200 })
    expect(part.lines.map((line) => line.state)).toEqual(['DONE', 'NONE'])
  })

  it('lists guilt-free spending by category, without planned amounts', () => {
    const spending = spendingOf(bucketSpending('GUILT_FREE', [charge({ amount: 2000 })]))
    const part = partProgress(saved, spending, 'guiltFree')

    expect(part).toMatchObject({ planned: 1950, spent: 2000, left: -50 })
    expect(part.lines).toHaveLength(1)
    expect(part.lines[0]).toMatchObject({ planned: null, spent: 2000, state: 'UNPLANNED' })
  })

  it('takes everything that went out from take-home pay', () => {
    const spending = spendingOf(bucketSpending('GUILT_FREE', [charge({ amount: 4100 })]))

    expect(planLeft(saved, spending)).toBe(-100)
    expect(planLeft({ ...saved, takeHome: null }, spending)).toBeNull()
  })

  it('counts the days left in a month', () => {
    expect(daysLeftInMonth(new Date(2026, 8, 24))).toBe(6)
    expect(daysLeftInMonth(new Date(2028, 1, 1))).toBe(28)
    expect(daysLeftInMonth(new Date(2026, 11, 31))).toBe(0)
  })
})
