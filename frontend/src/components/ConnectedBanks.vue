<script setup lang="ts">
import { Ellipsis, Plus } from '@lucide/vue'
import { computed, onDeactivated, onMounted, onUnmounted, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import AccountTile from './AccountTile.vue'
import AppDialog from './AppDialog.vue'
import SameInstitutionNotices from './SameInstitutionNotices.vue'
import {
  getAccounts,
  getLinkedItems,
  removeItem,
  type PlaidAccount,
  type PlaidItem,
} from '../api/PlaidService'
import { closePlaidLink, linkItems } from '../plaid/plaidLink'
import { useReconnect } from '../plaid/useReconnect'
import { refreshSidebar } from '../sidebar'

/** The banks the user has connected: adding one, signing in to one again and disconnecting one. */
const router = useRouter()
const banks = ref<PlaidItem[]>([])
const accounts = ref<PlaidAccount[]>([])
const loading = ref(true)
const loadFailed = ref(false)
let disposed = false
let latest = 0

onMounted(load)
onDeactivated(closePlaidLink)
onUnmounted(() => {
  disposed = true
  closePlaidLink()
})

async function load() {
  loading.value = true
  loadFailed.value = false
  try {
    await fetchBanks()
  } catch {
    if (!disposed) loadFailed.value = true
  } finally {
    if (!disposed) loading.value = false
  }
}

async function fetchBanks() {
  const request = ++latest
  const [items, loaded] = await Promise.all([getLinkedItems(), getAccounts()])
  if (disposed || request !== latest) return
  banks.value = items
  accounts.value = loaded
}

/** Loads the banks again behind what's on screen, which stays if that fails. */
async function refresh() {
  if (loading.value) return
  if (loadFailed.value) return load()
  try {
    await fetchBanks()
  } catch {
    // The banks on screen are still the last answer.
  }
}
defineExpose({ refresh })

function bankName(bank?: PlaidItem) {
  return bank?.institution_name ?? 'Your bank'
}

function details(bank: PlaidItem) {
  if (bank.reconnect === 'LOGIN_REQUIRED') return 'Needs you to sign in again'
  if (bank.reconnect === 'EXPIRING') return 'Will disconnect soon'
  const count = accounts.value.filter((account) => account.item_id === bank.item_id).length
  // Its accounts can arrive a little after the bank does.
  const parts = [count ? `${count} ${count === 1 ? 'account' : 'accounts'}` : 'Connected']
  if (bank.investments) parts.push('Investments')
  return parts.join(' · ')
}

/* Adding */
const linking = ref(false)
const linkFailed = ref(false)
// Older connections to a bank just linked, which the user may want to remove.
const sameInstitution = ref<PlaidItem[]>([])

async function addBank() {
  if (linking.value) return
  linking.value = true
  linkFailed.value = false
  try {
    const result = await linkItems()
    if (disposed || !result) return
    sameInstitution.value = result.same_institution
    void refreshSidebar()
    await refresh()
  } catch {
    if (!disposed) linkFailed.value = true
  } finally {
    if (!disposed) linking.value = false
  }
}

function forgetOlder(itemIds: string[]) {
  sameInstitution.value = sameInstitution.value.filter((item) => !itemIds.includes(item.item_id))
}

function onOlderRemoved(itemIds: string[]) {
  forgetOlder(itemIds)
  takeAway(itemIds)
}

/** Takes removed banks off the list at once, then checks with the server. */
function takeAway(itemIds: string[]) {
  banks.value = banks.value.filter((bank) => !itemIds.includes(bank.item_id))
  void refreshSidebar()
  void refresh()
}

/* Signing in again */
const { reconnecting, failedItemId, reconnect } = useReconnect(async () => {
  void refreshSidebar()
  await refresh()
})
const busy = computed(() => linking.value || reconnecting.value !== null)

/* Disconnecting */
const menu = useTemplateRef<InstanceType<typeof Menu>>('menu')
const heading = useTemplateRef<HTMLElement>('heading')
const menuBank = ref<PlaidItem>()
let menuButton: HTMLElement | null = null
const menuItems = [
  { label: 'See its accounts', command: () => router.push('/accounts') },
  { label: 'Disconnect…', command: askToDisconnect },
]
const asking = ref(false)
const disconnecting = ref(false)
const disconnectFailed = ref(false)

function openMenu(event: MouseEvent, bank: PlaidItem) {
  menuBank.value = bank
  menuButton = event.currentTarget as HTMLElement
  menu.value?.toggle(event)
}

function askToDisconnect() {
  disconnectFailed.value = false
  asking.value = true
}

/** The menu that opened the dialog is gone, and its button may have gone with the bank. */
function restoreFocus() {
  const target = menuButton?.isConnected ? menuButton : heading.value
  target?.focus()
}

async function disconnect() {
  const bank = menuBank.value
  if (!bank || disconnecting.value) return
  disconnecting.value = true
  disconnectFailed.value = false
  try {
    await removeItem(bank.item_id)
    if (disposed) return
    asking.value = false
    forgetOlder([bank.item_id])
    takeAway([bank.item_id])
  } catch {
    if (!disposed) disconnectFailed.value = true
  } finally {
    if (!disposed) disconnecting.value = false
  }
}
</script>

<template>
  <section class="banks" aria-labelledby="banks-heading" :aria-busy="loading">
    <div class="section-head">
      <h2 id="banks-heading" ref="heading" class="card-title" tabindex="-1">Connected banks</h2>
      <Button
        :label="linking ? 'Connecting…' : 'Add a bank'"
        size="small"
        severity="secondary"
        outlined
        :loading="linking"
        :disabled="busy"
        @click="addBank"
      >
        <template v-if="!linking" #icon>
          <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
        </template>
      </Button>
    </div>

    <Message v-if="linkFailed" severity="error">
      We couldn’t connect that bank. Please try again.
    </Message>
    <SameInstitutionNotices
      :items="sameInstitution"
      @removed="onOlderRemoved"
      @dismiss="forgetOlder"
    />

    <div class="panel banks-card">
      <div v-if="loading" role="status" aria-label="Loading your banks">
        <div v-for="row in 2" :key="row" class="bank">
          <Skeleton size="2.25rem" border-radius="0.625rem" />
          <div class="bank-text">
            <Skeleton width="7rem" height="0.75rem" />
            <Skeleton width="4.5rem" height="0.625rem" />
          </div>
        </div>
      </div>

      <div v-else-if="loadFailed" class="bank" role="alert">
        <p class="bank-text">We couldn’t load your banks.</p>
        <Button label="Try again" size="small" severity="secondary" outlined @click="load" />
      </div>

      <p v-else-if="!banks.length" class="bank none">No banks connected yet.</p>

      <ul v-else class="bank-list">
        <li v-for="bank in banks" :key="bank.item_id" class="bank">
          <AccountTile type="depository" class="bank-tile" />
          <div class="bank-text">
            <span class="bank-name">{{ bankName(bank) }}</span>
            <span class="bank-details" :class="{ attention: bank.reconnect }">
              {{ details(bank) }}
            </span>
            <span v-if="failedItemId === bank.item_id" class="problem" role="alert">
              We couldn’t sign in. Try again.
            </span>
          </div>
          <Button
            v-if="bank.reconnect"
            :label="reconnecting === bank.item_id ? 'Signing in…' : 'Sign in'"
            :aria-label="`Sign in to ${bankName(bank)} again`"
            size="small"
            :loading="reconnecting === bank.item_id"
            :disabled="busy"
            @click="reconnect(bank)"
          />
          <Button
            severity="secondary"
            text
            size="small"
            class="bank-more"
            :aria-label="`More for ${bankName(bank)}`"
            aria-haspopup="true"
            aria-controls="bank-menu"
            @click="openMenu($event, bank)"
          >
            <template #icon>
              <Ellipsis :size="18" :stroke-width="1.75" aria-hidden="true" />
            </template>
          </Button>
        </li>
      </ul>
    </div>
    <Menu id="bank-menu" ref="menu" :model="menuItems" popup />

    <AppDialog
      v-model:visible="asking"
      class="bottom-sheet"
      aria-labelledby="disconnect-title"
      :closable="!disconnecting"
      :dismissable-mask="false"
      :style="{ width: 'min(28rem, calc(100vw - 2rem))' }"
      @after-hide="restoreFocus"
    >
      <template #header>
        <h2 id="disconnect-title" class="p-dialog-title">Disconnect {{ bankName(menuBank) }}?</h2>
      </template>
      <div class="disconnect">
        <p>
          Its transactions and recurring payments will be deleted, and its accounts will stop
          counting. Your net worth history stays.
        </p>
        <p v-if="disconnectFailed" class="problem" role="alert">
          We couldn’t disconnect {{ bankName(menuBank) }}. Try again in a minute.
        </p>
        <div class="disconnect-actions">
          <Button
            label="Cancel"
            severity="secondary"
            :disabled="disconnecting"
            @click="asking = false"
          />
          <Button
            label="Disconnect"
            severity="danger"
            :loading="disconnecting"
            :disabled="disconnecting"
            @click="disconnect"
          />
        </div>
      </div>
    </AppDialog>
  </section>
</template>

<style scoped>
.banks {
  display: grid;
  gap: 0.5rem;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: var(--app-control-height-sm);
}

.card-title:focus {
  outline: none;
}

.banks-card {
  padding: 0 1.25rem;
}

.bank-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.bank {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.75rem;
  margin: 0;
  padding: 0.625rem 0;
}

.bank + .bank {
  border-top: 1px solid var(--app-divider);
}

.none {
  color: var(--app-text-secondary);
}

.bank-tile {
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 0.625rem;
}

.bank-tile :deep(svg) {
  width: 1.125rem;
  height: 1.125rem;
}

.bank-text {
  display: grid;
  flex: 1;
  gap: 0.125rem;
  min-width: 0;
  font-size: var(--text-base);
}

.bank-name {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
}

.bank-details {
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
}

.bank-details.attention {
  color: var(--app-soon);
}

.problem {
  color: var(--app-danger);
  font-size: var(--text-sm);
}

.bank :deep(.p-button) {
  flex: none;
  white-space: nowrap;
}

.bank .bank-more {
  margin-right: -0.5rem;
}

/* A finger gets the whole target, in line with the buttons of the cards below. */
@media (max-width: 900px), (pointer: coarse) {
  .bank .bank-more {
    width: var(--app-touch-target);
    margin-right: -0.8125rem;
  }
}

.disconnect {
  display: grid;
  gap: 0.75rem;
  line-height: 1.6;
}

.disconnect-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.5rem;
}
</style>
