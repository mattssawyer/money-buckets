import { describe, expect, it } from 'vitest'
import type { PlanChange } from '../../api/SpendingPlanService'
import { changeBrief, changeDetail, changeTitle } from '../planChanges'

const change: PlanChange = {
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

describe('plan change wording', () => {
  it('says where a new bill’s amount comes from', () => {
    expect(changeTitle(change)).toBe('Verizon isn’t in your plan')
    expect(changeDetail(change)).toBe('$55 a month, for Phone')
    expect(changeDetail({ ...change, line_amount: 60 })).toBe(
      '$55 a month, out of the $60 you have for Phone',
    )
    expect(changeDetail({ ...change, line_amount: 40 })).toBe('$55 a month. You have $40 for Phone')
  })

  it('says which way an amount went', () => {
    const pay: PlanChange = { ...change, type: 'PAY', name: null, amount: 4000, plan_amount: 5000 }
    expect(changeTitle(pay)).toBe('Your pay went down to $4,000 a month')
    expect(changeBrief(pay)).toEqual({ title: 'Your pay', detail: '$5,000 → $4,000' })
  })

  it('keeps it to a few words on phones', () => {
    expect(changeBrief(change).detail).toBe('Not in your plan · $55')
    const ended: PlanChange = { ...change, type: 'REMOVE', amount: null, plan_amount: 55 }
    expect(changeBrief({ ...ended, ended: 'STOPPED' }).detail).toBe('Seems to have stopped')
    expect(changeBrief({ ...ended, ended: 'DISMISSED' }).detail).toBe('You said it doesn’t repeat')
    expect(changeBrief({ ...ended, ended: 'NOT_COUNTED' }).detail).toBe(
      'Its payments aren’t counted',
    )
  })
})
