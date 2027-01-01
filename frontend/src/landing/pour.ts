import { PLAN_COLORS } from '../spendingPlan/plan'

/**
 * The landing page's drawing: one month's pay pours out of the top of the page, and each bucket's
 * money runs down to what it's for. Every width is to scale. All figures are made up.
 */

export const TAKE_HOME = 5200

export const BILLS = [
  { name: 'Rent', amount: 1450 },
  { name: 'Groceries', amount: 480 },
  { name: 'Utilities', amount: 235 },
  { name: 'Insurance', amount: 210 },
  { name: 'Phone', amount: 115 },
  { name: 'Subscriptions', amount: 110 },
] as const
export const INVESTMENTS = [
  { name: 'Roth IRA', amount: 300 },
  { name: 'Brokerage', amount: 220 },
] as const
export const SAVINGS = [
  { name: 'Emergency fund', amount: 300 },
  { name: 'Vacation', amount: 220 },
] as const

/** The payment the page asks about. It only counts once the visitor says it repeats. */
export const GYM = { name: 'Climbing gym', amount: 89 }

export const total = (lines: readonly { amount: number }[]) =>
  lines.reduce((sum, line) => sum + line.amount, 0)

const FIXED = total(BILLS)
const INVESTED = total(INVESTMENTS)
const SAVED = total(SAVINGS)
export const GUILT_FREE = TAKE_HOME - FIXED - INVESTED - SAVED
export const SPENT = 418

/** Where a band is at one height: its left edge and its width. */
export interface Stop {
  y: number
  x: number
  width: number
}

/** A band through its stops that leaves and arrives at each one straight down. */
export function pourPath(stops: Stop[]): string {
  let down = `M${stops[0]!.x} ${stops[0]!.y}`
  let up = ''
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!
    const b = stops[i]!
    const middle = (a.y + b.y) / 2
    down += `C${a.x} ${middle} ${b.x} ${middle} ${b.x} ${b.y}`
    up = `C${b.x + b.width} ${middle} ${a.x + a.width} ${middle} ${a.x + a.width} ${a.y}` + up
  }
  const last = stops[stops.length - 1]!
  return `${down}H${last.x + last.width}${up}Z`
}

/** Heights on the page the bands have to meet, measured from its top. */
export interface Landmarks {
  width: number
  /** The left edge of the page's content. */
  margin: number
  /** The bottom of the black top, where the pay pours out. */
  source: number
  bills: number
  savings: number
  sortingTop: number
  /** The middle of the list of transactions, which the guilt-free band runs behind. */
  list: { top: number; bottom: number; left: number; width: number }
  /** The top of the orange section. */
  left: number
}

export interface Band {
  key: string
  color: string
  path: string
}

export interface End {
  key: string
  name: string
  amount: number
  x: number
  y: number
}

/** Below this width the bills are put together and the text sits under the bands. */
export const COMPACT = 1200
export const PHONE = 600

/** How far apart the labels can be, up to `most`, for the last one to start by `end`. */
function labelRoom(widths: number[], most: number, end: number): number {
  for (let room = most; room > 50; room -= 2) {
    const last = widths.slice(0, -1).reduce((x, width) => x + Math.max(width + 16, room), 0)
    if (last <= end) return room
  }
  return 50
}

/** @param gym how much of the gym's payment counts as a bill, from none to all of it */
export function pour(at: Landmarks, gym: number): { bands: Band[]; ends: End[] } {
  const { width: page, margin } = at
  const compact = page < COMPACT
  const phone = page < PHONE
  // Dollars to pixels where the pay pours out, and once the bands have narrowed.
  const wide = page / TAKE_HOME
  const narrow = ((compact ? 0.3 : 0.42) * Math.min(page, 1600)) / TAKE_HOME
  // Labels sit closer together on phones narrower than most.
  const tight = Math.min(page / 390, 1)
  // Text grows with the window (base.css), and so does the room for it.
  const spread = Math.min(Math.max(page / 1440, 1), 1.17)
  const hold = at.source + (phone ? 76 : 104)
  const bands: Band[] = []
  const ends: End[] = []

  const fixed = FIXED + gym
  const guiltFree = GUILT_FREE - gym

  const gap = phone ? 4 : 10
  const right = page - (phone ? 10 : margin)
  const railGuiltFree = right - guiltFree * narrow
  const railSavings = railGuiltFree - gap - SAVED * narrow
  const railInvestments = railSavings - gap - INVESTED * narrow

  // Labels are placed as if the gym didn't count, so they hold still while it's added.
  const clear = right - GUILT_FREE * narrow

  const investmentsX = fixed * wide
  const savingsX = investmentsX + INVESTED * wide
  const guiltFreeX = savingsX + SAVED * wide

  // A solid start under each bucket's lines, so no seams show between them.
  const block = (key: string, color: string, x: number, width: number) =>
    bands.push({
      key,
      color,
      path: `M${x} ${at.source}h${width + 0.5}V${hold}h${-width - 0.5}Z`,
    })
  block('fixed', PLAN_COLORS.fixedCosts, 0, fixed * wide)
  block('investments', PLAN_COLORS.investments, investmentsX, INVESTED * wide)
  block('savings', PLAN_COLORS.savings, savingsX, SAVED * wide)

  const shownBills = compact
    ? [...BILLS.slice(0, 2), { name: `${BILLS.length - 2} more`, amount: total(BILLS.slice(2)) }]
    : BILLS
  // The gym always has its place, so nothing has to move over when it's added.
  const bills = [...shownBills, { name: GYM.name, amount: gym }]
  const room = labelRoom(
    [...shownBills, GYM].map((bill) => bill.amount * narrow),
    phone ? 86 * tight : 119 * spread,
    clear - 2 * gap - (SAVED + INVESTED) * narrow - margin - (phone ? 36 : 112 * spread),
  )
  let from = 0
  let to = margin
  for (const bill of bills) {
    const width = bill.amount * narrow
    bands.push({
      key: bill.name,
      color: PLAN_COLORS.fixedCosts,
      path: pourPath([
        { y: at.source, x: from, width: bill.amount * wide },
        { y: hold, x: from, width: bill.amount * wide },
        { y: at.bills, x: to, width },
      ]),
    })
    ends.push({
      key: bill.name,
      name: compact && bill.name === GYM.name ? 'Gym' : bill.name,
      amount: bill.name === GYM.name ? GYM.amount : bill.amount,
      x: to,
      y: at.bills,
    })
    from += bill.amount * wide
    to += Math.max(width + 16, room)
  }

  const aside = phone
    ? [0, 80, 164, 252].map((x) => x * tight)
    : compact
      ? [0, 120, 240, 390].map((x) => x * Math.min((clear - margin - 80) / 390, 1))
      : [570, 680, 790, 922].map((x) => x * spread + Math.min(clear - margin - 1010 * spread, 0))
  const automatic = [
    ...INVESTMENTS.map((line) => ({
      ...line,
      color: PLAN_COLORS.investments,
      start: investmentsX,
      rail: railInvestments,
    })),
    ...SAVINGS.map((line) => ({
      ...line,
      color: PLAN_COLORS.savings,
      start: savingsX,
      rail: railSavings,
    })),
  ]
  automatic.forEach((line, index) => {
    // The second of a pair starts where the first one stops.
    const before = index % 2 ? automatic[index - 1]!.amount : 0
    const start = line.start + before * wide
    const rail = line.rail + before * narrow
    const x = margin + aside[index]!
    bands.push({
      key: line.name,
      color: line.color,
      path: pourPath([
        { y: at.source, x: start, width: line.amount * wide + 1 },
        { y: hold, x: start, width: line.amount * wide + 1 },
        { y: at.bills - 20, x: rail, width: line.amount * narrow + 1 },
        {
          y: Math.max(at.savings - (compact ? 230 : 330), at.bills),
          x: rail,
          width: line.amount * narrow + 1,
        },
        { y: at.savings, x, width: Math.max(line.amount * narrow, 8) },
      ]),
    })
    ends.push({
      key: line.name,
      name: phone && line.name === 'Emergency fund' ? 'Emergency' : line.name,
      amount: line.amount,
      x,
      y: at.savings,
    })
  })

  // Some of it is spent by the time it passes the transactions, so it comes out thinner.
  const middle = at.list.left + at.list.width / 2
  const before = guiltFree * narrow * (phone ? 1.6 : 1)
  const after = (guiltFree - SPENT) * narrow * (phone ? 1.6 : 1)
  bands.push({
    key: 'guiltFree',
    color: PLAN_COLORS.guiltFree,
    path: pourPath([
      { y: at.source, x: guiltFreeX, width: page - guiltFreeX },
      { y: hold, x: guiltFreeX, width: page - guiltFreeX },
      { y: at.bills - 20, x: railGuiltFree, width: guiltFree * narrow },
      {
        y: compact ? at.list.top - 90 : at.sortingTop - 90,
        x: railGuiltFree,
        width: guiltFree * narrow,
      },
      { y: at.list.top + 40, x: middle - before / 2, width: before },
      { y: at.list.bottom - 40, x: middle - after / 2, width: after },
      { y: at.left + 1, x: 0, width: page },
    ]),
  })

  return { bands, ends }
}
