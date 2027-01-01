import type { LineProgress, PartProgress, PlanPart } from './progress'
import type { SavedPlan } from './savedPlan'

/** The plan's parts as money flows through them: what's automatic first, then what's left. */
export const FLOW_PARTS: readonly PlanPart[] = ['fixedCosts', 'investments', 'savings', 'guiltFree']

/** How many lines one part is split into before the smallest are put together. */
const MOST_LINES = 5

export interface FlowLine {
  key: string
  name: string
  amount: number
  /** What the line is made of, for a closer look. */
  detail: string
  /** Guilt-free money that hasn't been spent. */
  left?: boolean
}

export interface FlowPart {
  id: PlanPart
  amount: number
  /** Largest first, then what's left to spend. */
  lines: FlowLine[]
}

export interface MoneyFlow {
  /** Take-home pay and what comes out of the paycheck. */
  income: number
  /** What goes out beyond income, once a part is past its plan. */
  over: number
  parts: FlowPart[]
}

/**
 * Where the month's income goes. Fixed costs, investments and savings happen on their own, so they
 * count at their planned amounts from the first of the month, or at what went out where that's
 * more. Guilt-free spending is split into what's spent and what's left. Null until take-home pay is
 * known, since there's nothing to flow from.
 */
export function moneyFlow(
  plan: SavedPlan,
  progress: Record<PlanPart, PartProgress>,
  spendingKnown: boolean,
): MoneyFlow | null {
  const { income } = plan.evaluation
  if (income === null) return null
  const parts = FLOW_PARTS.map((id): FlowPart => {
    const lines =
      id === 'guiltFree'
        ? guiltFreeLines(progress.guiltFree, spendingKnown)
        : automaticLines(progress[id].lines)
    return { id, amount: total(lines), lines: gather(lines) }
  }).filter((part) => part.amount > 0)

  const out = parts.reduce((sum, part) => sum + part.amount, 0)
  // Rounding in the lines isn't money over the plan.
  const over = out - income < 1 ? 0 : out - income
  return { income, over, parts }
}

function automaticLines(lines: LineProgress[]): FlowLine[] {
  // The buffer is there for costs past their lines, so it's used up by them first.
  const past = lines.reduce(
    (sum, line) => (line.buffer ? sum : sum + Math.max(line.spent - (line.planned ?? 0), 0)),
    0,
  )
  return lines
    .map((line) => ({
      key: line.key,
      name: line.buffer ? 'Buffer' : line.name,
      amount: line.buffer
        ? Math.max((line.planned ?? 0) - past, 0)
        : Math.max(line.planned ?? 0, line.spent),
      detail: line.buffer ? 'For costs you forgot' : automaticDetail(line),
    }))
    .filter((line) => line.amount > 0)
}

function automaticDetail(line: LineProgress): string {
  if (line.state === 'UNPLANNED') return 'Not in your plan'
  if (line.fromPaycheck) return 'From your paycheck'
  if (line.state === 'OVER') return 'More than planned'
  return line.state === 'DONE' ? 'Out this month' : 'Planned'
}

function guiltFreeLines(part: PartProgress, spendingKnown: boolean): FlowLine[] {
  const spent = part.lines
    .filter((line) => line.spent > 0)
    .map((line) => ({ key: line.key, name: line.name, amount: line.spent, detail: 'Spent' }))
  const left = part.left ?? 0
  if (left <= 0) return spent
  return [
    ...spent,
    {
      key: 'left',
      name: spendingKnown ? 'Left to spend' : 'To spend',
      amount: left,
      detail: spendingKnown ? 'Yours to spend this month' : 'Planned',
      left: true,
    },
  ]
}

/** Largest first, with the smallest put together where there are too many to tell apart. */
function gather(lines: FlowLine[]): FlowLine[] {
  const left = lines.filter((line) => line.left)
  const sorted = lines.filter((line) => !line.left).sort((a, b) => b.amount - a.amount)
  if (sorted.length <= MOST_LINES) return [...sorted, ...left]
  const small = sorted.slice(MOST_LINES - 1)
  return [
    ...sorted.slice(0, MOST_LINES - 1),
    {
      key: 'more',
      name: `${small.length} more`,
      amount: total(small),
      detail: small.map((line) => line.name).join(', '),
    },
    ...left,
  ]
}

function total(lines: FlowLine[]): number {
  return lines.reduce((sum, line) => sum + line.amount, 0)
}

export interface Band {
  top: number
  height: number
}

export interface PlacedLine extends FlowLine, Band {
  part: PlanPart
  /** Where it leaves its part. */
  from: number
  /** The middle of its label. */
  middle: number
}

export interface PlacedPart extends FlowPart, Band {
  /** Where it leaves income. */
  from: number
  middle: number
}

export interface PlacedFlow {
  height: number
  income: Band
  over: Band | null
  parts: PlacedPart[]
  lines: PlacedLine[]
}

export interface FlowSpacing {
  /** The height the parts are drawn in, which sets how thick a dollar is. */
  height: number
  /** The least room a part or a line takes, so its label fits. */
  partRoom: number
  lineRoom: number
  partGap: number
  /** Leave out the lines, where there's no room for a third column. */
  partsOnly?: boolean
}

/** Works out where everything goes, all at one scale, with each column centred on the others. */
export function placeFlow(flow: MoneyFlow, spacing: FlowSpacing): PlacedFlow {
  const { partRoom, lineRoom, partGap } = spacing
  const gaps = partGap * Math.max(flow.parts.length - 1, 0)
  const perDollar = scaleToFit(
    flow.parts.map((part) => part.amount),
    spacing.height - gaps,
    partRoom,
  )

  const rows = flow.parts.map((part) => Math.max(part.amount * perDollar, partRoom))
  const partsHeight = rows.reduce((sum, row) => sum + row, 0) + gaps
  const lineRows = spacing.partsOnly
    ? []
    : flow.parts.map((part) =>
        part.lines.map((line) => Math.max(line.amount * perDollar, lineRoom)),
      )
  const linesHeight =
    lineRows.flat().reduce((sum, row) => sum + row, 0) + (lineRows.length ? gaps : 0)
  const height = Math.max(partsHeight, linesHeight)

  const out = flow.parts.reduce((sum, part) => sum + part.amount, 0)
  const sourceTop = (height - out * perDollar) / 2
  let from = sourceTop
  let top = (height - partsHeight) / 2
  let lineTop = (height - linesHeight) / 2
  const parts: PlacedPart[] = []
  const lines: PlacedLine[] = []
  flow.parts.forEach((part, index) => {
    const row = rows[index]!
    const thick = part.amount * perDollar
    const partTop = top + (row - thick) / 2
    parts.push({ ...part, from, top: partTop, height: thick, middle: top + row / 2 })
    from += thick
    top += row + partGap

    let leaves = partTop
    lineRows[index]?.forEach((lineRow, position) => {
      const line = part.lines[position]!
      const lineThick = line.amount * perDollar
      lines.push({
        ...line,
        part: part.id,
        from: leaves,
        top: lineTop + (lineRow - lineThick) / 2,
        height: lineThick,
        middle: lineTop + lineRow / 2,
      })
      leaves += lineThick
      lineTop += lineRow
    })
    lineTop += partGap
  })

  const overHeight = flow.over * perDollar
  const incomeHeight = out * perDollar - overHeight
  return {
    height,
    income: { top: sourceTop, height: incomeHeight },
    over: flow.over > 0 ? { top: sourceTop + incomeHeight, height: overHeight } : null,
    parts,
    lines,
  }
}

/** Pixels per dollar at which every amount, given at least `room`, fits in `height`. */
function scaleToFit(amounts: number[], height: number, room: number): number {
  let large = amounts
  let free = height
  for (;;) {
    const scale =
      Math.max(free, 0) /
      Math.max(
        large.reduce((sum, amount) => sum + amount, 0),
        1,
      )
    const fits = large.filter((amount) => amount * scale >= room)
    if (fits.length === large.length) return scale
    // The small ones take their least room, and the rest share what remains.
    free -= room * (large.length - fits.length)
    large = fits
  }
}

/** A band from one column to the next that sets off and arrives level. */
export function bandPath(
  x0: number,
  top0: number,
  x1: number,
  top1: number,
  thickness: number,
): string {
  const middle = (x0 + x1) / 2
  return (
    `M${x0} ${top0}C${middle} ${top0} ${middle} ${top1} ${x1} ${top1}` +
    `V${top1 + thickness}C${middle} ${top1 + thickness} ${middle} ${top0 + thickness} ${x0} ${top0 + thickness}Z`
  )
}
