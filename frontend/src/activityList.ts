import { ref } from 'vue'

/** The two lists of what's gone in and out. Each has its own address. */
export type ActivityList = 'transactions' | 'recurring'

/** The one opened last, which is what the Activity tab goes back to on narrow screens. */
export const lastActivityList = ref<ActivityList>('transactions')
