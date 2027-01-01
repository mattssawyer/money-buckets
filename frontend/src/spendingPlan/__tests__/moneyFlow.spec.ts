import { describe, expect, it } from 'vitest'
import { moneyFlow, placeFlow, type MoneyFlow } from '../moneyFlow'
import { PLAN_PARTS, partProgress, type PartProgress, type PlanPart } from '../progress'
import { fromEvaluation, type SavedPlan } from '../savedPlan'
import type { SpendingByBucket } from '../../api/PlaidService'
import { evaluationResponse } from './evaluationFixture'
import { bucketSpending, charge, spendingOf } from './spendingFixture'

function line(name: string, amount: number) {
  return { name, amount, items: [], fromPaycheck: false }
}

const share = { share: null, status: null, target: { min: 0, max: 0 }, flagged: false }

/** 3,000 a month: 1,100 fixed with its buffer, 500 to savings and 1,400 guilt-free. */
const plan: SavedPlan = {
  accountId: null,
  takeHome: 3000,
  grossPay: null,
  bufferPercent: 10,
  updatedAt: '2026-09-22T19:30:00Z',
  plan: {
    fixedCosts: [line('Phone', 100), line('Rent', 900)],
    investments: [],
    savings: [line('Vacations', 500)],
  },
  evaluation: fromEvaluation(
    evaluationResponse({
      plan_income: 3000,
      fixed_cost_subtotal: 1000,
      buffer: 100,
      buckets: {
        FIXED_COSTS: { ...share, amount: 1100 },
        INVESTMENTS: { ...share, amount: 0 },
        SAVINGS: { ...share, amount: 500 },
      },
      guilt_free: { ...share, amount: 1400 },
    }),
  ),
}

function flowOf(spending?: SpendingByBucket, saved = plan) {
  const progress = Object.fromEntries(
    PLAN_PARTS.map((id) => [id, partProgress(saved, spending, id)]),
  ) as Record<PlanPart, PartProgress>
  return moneyFlow(saved, progress, spending !== undefined)!
}

function amounts(flow: MoneyFlow, id: PlanPart) {
  const part = flow.parts.find((candidate) => candidate.id === id)
  return part?.lines.map(({ name, amount }) => [name, amount])
}

describe('money flow', () => {
  it('shows the whole plan before anything has gone out', () => {
    const flow = flowOf(spendingOf())

    expect(flow).toMatchObject({ income: 3000, over: 0 })
    // Nothing is planned for investments, so it isn't there.
    expect(flow.parts.map(({ id, amount }) => [id, amount])).toEqual([
      ['fixedCosts', 1100],
      ['savings', 500],
      ['guiltFree', 1400],
    ])
    expect(amounts(flow, 'fixedCosts')).toEqual([
      ['Rent', 900],
      ['Phone', 100],
      ['Buffer', 100],
    ])
    expect(amounts(flow, 'guiltFree')).toEqual([['Left to spend', 1400]])
  })

  it('splits guilt-free money into what’s spent and what’s left', () => {
    const flow = flowOf(
      spendingOf(bucketSpending('GUILT_FREE', [charge({ merchant_name: 'Cafe', amount: 300 })])),
    )

    const lines = amounts(flow, 'guiltFree')!
    expect(lines.map(([, amount]) => amount)).toEqual([300, 1100])
    expect(lines[1]![0]).toBe('Left to spend')
  })

  it('takes costs past their lines out of the buffer, and only then goes over', () => {
    const phone = (amount: number) =>
      flowOf(spendingOf(bucketSpending('FIXED_COSTS', [charge({ amount, plan_line: 'Phone' })])))

    const within = phone(160)
    expect(within.over).toBe(0)
    expect(amounts(within, 'fixedCosts')).toContainEqual(['Buffer', 40])

    const past = phone(250)
    expect(past.over).toBe(50)
    expect(amounts(past, 'fixedCosts')).toEqual([
      ['Rent', 900],
      ['Phone', 250],
    ])
  })

  it('puts the smallest lines together when there are many', () => {
    const many = [700, 60, 50, 40, 30, 20].map((amount, index) => line(`Cost ${index}`, amount))
    const flow = flowOf(undefined, { ...plan, plan: { ...plan.plan, fixedCosts: many } })

    const lines = amounts(flow, 'fixedCosts')!
    expect(lines).toHaveLength(5)
    expect(lines[4]).toEqual(['3 more', 90])
  })

  it('waits for take-home pay', () => {
    const saved = { ...plan, takeHome: null, evaluation: { ...plan.evaluation, income: null } }
    expect(flowOf(undefined, saved)).toBeNull()
  })

  it('draws every dollar at one scale, with room for each label', () => {
    const placed = placeFlow(flowOf(spendingOf()), {
      height: 300,
      partRoom: 40,
      lineRoom: 24,
      partGap: 10,
    })

    const scale = placed.income.height / 3000
    for (const drawn of [...placed.parts, ...placed.lines]) {
      expect(drawn.height / drawn.amount).toBeCloseTo(scale)
    }
    const middles = placed.lines.map((each) => each.middle)
    middles.slice(1).forEach((middle, index) => {
      expect(middle - middles[index]!).toBeGreaterThanOrEqual(23.9)
    })
    const last = placed.lines[placed.lines.length - 1]!
    expect(last.top + last.height).toBeLessThanOrEqual(placed.height + 0.01)
  })
})
