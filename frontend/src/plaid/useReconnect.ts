import { getCurrentScope, onScopeDispose, readonly, ref } from 'vue'
import { createReconnectLinkToken, finishReconnect, type PlaidItem } from '../api/PlaidService'
import { openPlaidLink } from './plaidLink'

/**
 * Signing in to a bank again through Link's update mode, one bank at a time. The item has synced by
 * the time `onReconnected` is called; closing Link without signing in changes nothing.
 */
export function useReconnect(onReconnected: () => Promise<void>) {
  const reconnecting = ref<string | null>(null)
  const failedItemId = ref<string | null>(null)
  let disposed = false
  if (getCurrentScope()) onScopeDispose(() => (disposed = true))

  async function reconnect(item: PlaidItem) {
    if (reconnecting.value) return
    reconnecting.value = item.item_id
    failedItemId.value = null
    try {
      const publicToken = await openPlaidLink(await createReconnectLinkToken(item.item_id))
      if (disposed || !publicToken) return
      await finishReconnect(item.item_id)
      if (disposed) return
      await onReconnected()
    } catch {
      if (!disposed) failedItemId.value = item.item_id
    } finally {
      if (!disposed) reconnecting.value = null
    }
  }

  return { reconnecting: readonly(reconnecting), failedItemId: readonly(failedItemId), reconnect }
}
