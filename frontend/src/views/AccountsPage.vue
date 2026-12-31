<script setup lang="ts">
import { CloudOff, Landmark, Plus } from '@lucide/vue'
import { onDeactivated, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import SkeletonRows from '../components/SkeletonRows.vue'
import PageHeader from '../components/PageHeader.vue'
import InfoTip from '../components/InfoTip.vue'
import AccountSettings from '../components/AccountSettings.vue'
import ReconnectNotice from '../components/ReconnectNotice.vue'
import SameInstitutionNotices from '../components/SameInstitutionNotices.vue'
import { getAccounts, type PlaidAccount, type PlaidItem } from '../api/PlaidService'
import { getBalanceHistory, type BalanceHistory } from '../api/InvestmentsService'
import { rangeStart } from '../investments/history'
import { refreshSidebar } from '../sidebar'
import { TAB_BAR_QUERY, useMediaQuery } from '../useMediaQuery'
import { closePlaidLink, linkItems } from '../plaid/plaidLink'

const accounts = ref<PlaidAccount[]>([])
// Which accounts count, and the user's share of each, show in the sidebar too.
watch(accounts, (_, before) => {
  if (before.length) void refreshSidebar()
})
const loading = ref(true)
const loadError = ref(false)
/** Each account's balance over the last three months. */
const history = ref<BalanceHistory>()
const historyFailed = ref(false)
const list = useTemplateRef<{ refresh: () => Promise<unknown> }>('list')

/** The account picked, which is in the address so the sidebar can link to it and show it. */
const route = useRoute()
const router = useRouter()
const selected = ref<string>()
watch(
  () => (route.name === 'accounts' ? (route.query.account ?? '') : undefined),
  (asked) => {
    if (asked !== undefined) selected.value = typeof asked === 'string' && asked ? asked : undefined
  },
  { immediate: true },
)
const inSheet = useMediaQuery(TAB_BAR_QUERY)

function onSelected(id?: string) {
  selected.value = id
  // A sheet has a step of its own in the history, which this would replace.
  if (!inSheet.value) void router.replace({ query: { account: id } })
}

const linking = ref(false)
const linkError = ref('')
// Older connections to the bank just linked, which the user may want to remove.
const sameInstitution = ref<PlaidItem[]>([])
let disposed = false

onMounted(load)
onDeactivated(closePlaidLink)

onUnmounted(() => {
  disposed = true
  closePlaidLink()
})

async function load() {
  loading.value = true
  loadError.value = false
  void loadHistory()
  try {
    accounts.value = await getAccounts()
  } catch {
    if (!disposed) loadError.value = true
  } finally {
    if (!disposed) loading.value = false
  }
}

/** The list is complete without it, so it can arrive later. The last answer stays if it fails. */
async function loadHistory() {
  try {
    const loaded = await getBalanceHistory(rangeStart('3M', new Date()))
    if (disposed) return
    history.value = loaded
    historyFailed.value = false
  } catch {
    if (!disposed && !history.value) historyFailed.value = true
  }
}

/** Loads the accounts again behind what's on screen, which stays if that fails. */
async function refresh() {
  if (loadError.value) return load()
  void loadHistory()
  void list.value?.refresh()
  try {
    const loaded = await getAccounts()
    if (!disposed) accounts.value = loaded
  } catch {
    // The accounts on screen are still the last answer.
  }
}
defineExpose({ refresh })

/** Connects banks through Plaid Link, then lists their accounts. */
async function linkAccount() {
  if (linking.value) return
  linking.value = true
  linkError.value = ''
  try {
    const result = await linkItems()
    if (disposed || !result) return
    sameInstitution.value = result.same_institution
    await load()
  } catch {
    if (!disposed) linkError.value = 'We couldn’t connect that account. Please try again.'
  } finally {
    if (!disposed) linking.value = false
  }
}

function forgetOlder(itemIds: string[]) {
  sameInstitution.value = sameInstitution.value.filter((item) => !itemIds.includes(item.item_id))
}

function onOlderRemoved(itemIds: string[]) {
  forgetOlder(itemIds)
  void load()
}
</script>

<template>
  <main class="accounts-page page-scroller" aria-labelledby="accounts-heading">
    <PageHeader title="Accounts" heading-id="accounts-heading">
      <template #beside>
        <InfoTip
          label="About accounts"
          text="Choose which accounts count toward your spending and your net worth. For an account you split with someone, set your share, and only your part counts."
        />
      </template>
      <Button
        v-if="accounts.length"
        :label="linking ? 'Connecting…' : 'Add an account'"
        :aria-label="linking ? 'Connecting…' : 'Add an account'"
        :loading="linking"
        :disabled="linking"
        class="add-account-button"
        @click="linkAccount"
      >
        <template #icon v-if="!linking">
          <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
        </template>
      </Button>
    </PageHeader>

    <div class="accounts-content">
      <ReconnectNotice @reconnected="load" />
      <SameInstitutionNotices
        :items="sameInstitution"
        @removed="onOlderRemoved"
        @dismiss="forgetOlder"
      />
      <Message v-if="linkError" severity="error">{{ linkError }}</Message>

      <div v-if="loading" class="page-loading" role="status" aria-label="Loading your accounts">
        <SkeletonRows :rows="4" />
        <SkeletonRows :rows="2" />
      </div>

      <section v-else-if="loadError" class="panel prompt" aria-labelledby="load-error-heading">
        <div class="prompt-content">
          <div class="prompt-icon" aria-hidden="true">
            <CloudOff :size="24" :stroke-width="1.75" />
          </div>
          <h2 id="load-error-heading">We couldn’t load your accounts.</h2>
          <p>Check your connection and try again.</p>
          <Button label="Try again" severity="secondary" @click="load" />
        </div>
      </section>

      <section v-else-if="!accounts.length" class="panel prompt" aria-labelledby="empty-heading">
        <div class="prompt-content">
          <div class="prompt-icon" aria-hidden="true">
            <Landmark :size="24" :stroke-width="1.75" />
          </div>
          <h2 id="empty-heading">No accounts yet</h2>
          <p>Connect a bank or credit card account through Plaid to see it here.</p>
          <Button
            :label="linking ? 'Connecting…' : 'Add an account'"
            :loading="linking"
            :disabled="linking"
            @click="linkAccount"
          >
            <template #icon v-if="!linking">
              <Plus :size="16" :stroke-width="1.75" aria-hidden="true" />
            </template>
          </Button>
        </div>
      </section>

      <AccountSettings
        v-else
        ref="list"
        v-model:accounts="accounts"
        :selected="selected"
        :history="history"
        :history-failed="historyFailed"
        @update:selected="onSelected"
      />
    </div>
  </main>
</template>

<style scoped>
.accounts-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
  min-height: 0;
  padding: var(--app-page-padding);
  overflow: auto;
}

.accounts-content {
  display: grid;
  gap: 1.25rem;
  width: 100%;
  max-width: 84rem;
}

.page-loading {
  display: grid;
  gap: 2rem;
  padding: 0 1.25rem;
}

.prompt {
  display: grid;
  min-height: 20rem;
  padding: 3rem 1.5rem;
  place-items: center;
}

.prompt-content {
  width: min(100%, 27rem);
  text-align: center;
}

.prompt-icon {
  display: grid;
  width: 3rem;
  height: 3rem;
  margin: 0 auto 1.25rem;
  place-items: center;
  color: var(--app-text-secondary);
  background: var(--app-inset);
  border-radius: var(--app-radius-control);
}

.prompt h2 {
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.015em;
}

.prompt p {
  margin: 0.75rem 0 1.5rem;
  color: var(--app-text-secondary);
  line-height: 1.7;
}

@media (max-width: 900px) {
  .accounts-page {
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }
}

@media (max-width: 640px) {
  .page-loading {
    padding: 0;
  }
}
</style>
