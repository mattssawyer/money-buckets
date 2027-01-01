import { formatMoney } from '../money'
import type { PlanPart } from '../spendingPlan/progress'

/** Made-up transactions for the landing page. */
export const SAMPLES: { payee: string; bucket: PlanPart; amount: number }[] = [
  { payee: 'Corner Coffee', bucket: 'guiltFree', amount: 6.75 },
  { payee: 'Green Market', bucket: 'fixedCosts', amount: 84.12 },
  { payee: 'Lakeside Air', bucket: 'savings', amount: 220 },
  { payee: 'Index Fund', bucket: 'investments', amount: 150 },
  { payee: 'Nonna’s Kitchen', bucket: 'guiltFree', amount: 58.4 },
]

export const formatSignedAmount = (amount: number) => `-${formatMoney(amount)}`

/** The ones that drop into the buckets at the top of the page, in order. */
export const FALLING: { payee: string; bucket: PlanPart; amount: number }[] = [
  { payee: 'Luna Tacos', bucket: 'guiltFree', amount: 23.5 },
  { payee: 'City Power', bucket: 'fixedCosts', amount: 96.4 },
  { payee: 'Roth IRA', bucket: 'investments', amount: 300 },
  { payee: 'Star Cinema', bucket: 'guiltFree', amount: 31 },
  { payee: 'Rainy day', bucket: 'savings', amount: 150 },
  { payee: 'Hilltop Rent', bucket: 'fixedCosts', amount: 1450 },
  { payee: 'Page & Spine', bucket: 'guiltFree', amount: 18.99 },
  { payee: 'Jay Mobile', bucket: 'fixedCosts', amount: 115 },
]
