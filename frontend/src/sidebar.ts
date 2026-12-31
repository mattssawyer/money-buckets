import { computed, onScopeDispose, readonly, ref } from 'vue'
import {
  getAccounts,
  getRecurringCandidates,
  getSpendingByBucket,
  type Bucket,
  type PlaidAccount,
  type SpendingByBucket,
} from './api/PlaidService'
import {
  getGuiltFreeLeft,
  getSpendingPlan,
  type GuiltFreeLeftResponse,
} from './api/SpendingPlanService'
import { BUCKET_STYLES } from './api/plaidLabels'
import { accountLabel, yourPart } from './accounts/useSelectedAccount'
import { formatWholeDollars } from './money'
import { periodRange } from './spending/period'
import { fromSaved, type SavedPlan } from './spendingPlan/savedPlan'

/*
 * What the sidebar says about the user's money. It's kept between pages, so moving to another one
 * shows the last figures at once and updates them quietly.
 */
const accounts = ref<PlaidAccount[]>()
/** Undefined until loaded, and null when there's no plan. */
const plan = ref<SavedPlan | null>()
const spending = ref<SpendingByBucket>()
const guiltFreeLeft = ref<GuiltFreeLeftResponse | null>()
const toConfirm = ref(0)
const failed = ref(false)
let shown = 0
let latest = 0

/** Loads the sidebar's figures again after something changed them. Does nothing while it's hidden. */
export async function refreshSidebar(): Promise<void> {
  if (!shown) return
  const request = ++latest
  const month = periodRange('THIS_MONTH')
  let anyFailed = false
  // Each keeps its last answer when it fails, so one failure doesn't empty the rest.
  async function update<T>(load: Promise<T>, set: (value: T) => void) {
    try {
      const value = await load
      if (request === latest) set(value)
    } catch {
      anyFailed = true
    }
  }
  await Promise.all([
    update(getAccounts(), (value) => {
      accounts.value = value.filter((account) => account.tracks_spending)
    }),
    update(getSpendingPlan(), (value) => (plan.value = value && fromSaved(value))),
    update(getSpendingByBucket(undefined, month), (value) => (spending.value = value)),
    update(getGuiltFreeLeft(month), (value) => (guiltFreeLeft.value = value)),
    update(getRecurringCandidates(), (value) => {
      toConfirm.value = value.filter((candidate) => candidate.status === 'SUGGESTED').length
    }),
  ])
  if (request === latest) failed.value = anyFailed
}

export type SidebarBucket = Exclude<Bucket, 'UNSORTED'>
const BUCKETS: SidebarBucket[] = ['FIXED_COSTS', 'GUILT_FREE', 'SAVINGS', 'INVESTMENTS']

/** What the plan still has in a bucket this month, or undefined while that isn't known. */
function leftIn(bucket: SidebarBucket): number | undefined {
  if (bucket === 'GUILT_FREE') return guiltFreeLeft.value?.left ?? undefined
  if (!plan.value || !spending.value) return undefined
  const { buckets, fromPaycheck } = plan.value.evaluation
  const planned = {
    FIXED_COSTS: buckets.fixedCosts.amount,
    SAVINGS: buckets.savings.amount,
    // Investments taken from the paycheck never pass through the bank, so they can't be spent.
    INVESTMENTS: buckets.investments.amount - fromPaycheck,
  }[bucket]
  // Nothing planned isn't a limit of $0 to go over.
  if (planned <= 0) return undefined
  const spent = spending.value.buckets.find((entry) => entry.bucket === bucket)?.amount ?? 0
  return planned - spent
}

/**
 * The sidebar's figures, loaded while the component using them is on screen. Before sign-in is ready
 * nothing can load, so `load` is false then.
 */
export function useSidebar(load = true) {
  if (load) {
    shown++
    onScopeDispose(() => shown--)
    void refreshSidebar()
  }

  return {
    accounts: computed(() =>
      accounts.value?.map((account) => {
        const { current, iso_currency_code: currency } = account.balances
        // Only US dollars are shown, as in the balance on Home.
        const amount = current != null && currency === 'USD' ? yourPart(account, current) : null
        return {
          id: account.account_id,
          name: account.name,
          /** With its last digits, for telling it apart outside the list. */
          label: accountLabel(account),
          type: account.type,
          subtype: account.subtype,
          amount: money(amount),
        }
      }),
    ),
    /** Null without a plan; amounts are missing until they load. */
    buckets: computed(() =>
      plan.value === null
        ? null
        : BUCKETS.map((bucket) => {
            const left = leftIn(bucket)
            return {
              id: bucket,
              name: BUCKET_STYLES[bucket].label.replace(' spending', ''),
              color: BUCKET_STYLES[bucket].color,
              left:
                left === undefined
                  ? undefined
                  : `${formatWholeDollars(Math.abs(left))} ${Math.round(left) < 0 ? 'over' : 'left'}`,
            }
          }),
    ),
    toConfirm: readonly(toConfirm),
    failed: readonly(failed),
  }
}

function money(amount: number | null) {
  if (amount === null) return undefined
  // Rounded first, so a few cents owed isn't "-$0".
  const rounded = Math.round(amount)
  return `${rounded < 0 ? '-' : ''}${formatWholeDollars(Math.abs(rounded))}`
}
