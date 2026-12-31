import { describe, expect, it } from 'vitest'
import { sumOfPoints } from '../history'

describe('sumOfPoints', () => {
  it('adds balances up day by day, each from the day it starts', () => {
    expect(
      sumOfPoints([
        [
          { date: '2026-09-02', value: 10.1 },
          { date: '2026-09-03', value: 20.2 },
        ],
        [{ date: '2026-09-03', value: 0.1 }],
        [{ date: '2026-09-01', value: 5 }],
      ]),
    ).toEqual([
      { date: '2026-09-01', value: 5 },
      { date: '2026-09-02', value: 10.1 },
      { date: '2026-09-03', value: 20.3 },
    ])
  })

  it('is empty without any', () => {
    expect(sumOfPoints([])).toEqual([])
  })
})
