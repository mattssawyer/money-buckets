import { describe, expect, it } from 'vitest'
import {
  BILLS,
  COMPACT,
  GUILT_FREE,
  GYM,
  INVESTMENTS,
  pour,
  pourPath,
  SAVINGS,
  SPENT,
  TAKE_HOME,
  total,
  type Landmarks,
} from './pour'

const page = (width: number): Landmarks => ({
  width,
  margin: width < 600 ? 20 : 64,
  source: 640,
  bills: 1080,
  savings: 1700,
  sortingTop: 2000,
  list: { top: 2200, bottom: 2540, left: width < 600 ? 20 : width - 560, width: 350 },
  left: 2760,
})

const names = (width: number) => pour(page(width), 0).ends.map((end) => end.name)

describe('the sample month', () => {
  it('adds up to the pay, with some guilt-free money left', () => {
    expect(total(BILLS) + total(INVESTMENTS) + total(SAVINGS) + GUILT_FREE).toBe(TAKE_HOME)
    expect(GUILT_FREE - GYM.amount - SPENT).toBeGreaterThan(0)
  })
})

describe('pourPath', () => {
  it('runs straight down where nothing changes', () => {
    expect(
      pourPath([
        { y: 0, x: 10, width: 5 },
        { y: 20, x: 10, width: 5 },
      ]),
    ).toBe('M10 0C10 10 10 10 10 20H15C15 10 15 10 15 0Z')
  })
})

describe('pour', () => {
  it('ends in every bill, investment and savings goal on a computer', () => {
    expect(names(1440)).toEqual(
      [...BILLS, GYM, ...INVESTMENTS, ...SAVINGS].map((line) => line.name),
    )
  })

  it('puts the smaller bills together where there’s less room', () => {
    const { ends } = pour(page(COMPACT - 1), 0)
    const bills = ends.filter((end) => end.y === 1080)
    expect(bills.map((end) => end.name)).toEqual(['Rent', 'Groceries', '4 more', 'Gym'])
    expect(total(bills)).toBe(total(BILLS) + GYM.amount)
  })

  it.each([390, 768, 1200, 1440])('moves no label as the gym is added on a %ipx page', (width) => {
    const places = (gym: number) => pour(page(width), gym).ends.map((end) => end.x)
    expect(places(GYM.amount / 2)).toEqual(places(0))
    expect(places(GYM.amount)).toEqual(places(0))
  })

  it.each([320, 390, 768, 1024, 1200, 1440, 2560])('keeps every label on a %ipx page', (width) => {
    const { ends } = pour(page(width), GYM.amount)
    for (const end of ends) {
      expect(end.x).toBeGreaterThanOrEqual(20)
      expect(end.x).toBeLessThan(width - 40)
    }
  })
})
