<script setup lang="ts">
import { CloudOff, Landmark, Plus } from '@lucide/vue'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import AppSidebar from '../components/AppSidebar.vue'
import SkeletonCard from '../components/SkeletonCard.vue'
import UserMenu from '../components/UserMenu.vue'
import InfoTip from '../components/InfoTip.vue'
import AccountSettings from '../components/AccountSettings.vue'
import ReconnectNotice from '../components/ReconnectNotice.vue'
import SameInstitutionNotices from '../components/SameInstitutionNotices.vue'
import { getAccounts, type PlaidAccount, type PlaidItem } from '../api/PlaidService'
import { refreshSidebar } from '../sidebar'
import { closePlaidLink, linkItems } from '../plaid/plaidLink'

const accounts = ref<PlaidAccount[]>([])
// Which accounts count, and the user's share of each, show in the sidebar too.
watch(accounts, (_, before) => {
  if (before.length) void refreshSidebar()
})
const loading = ref(true)
const loadError = ref(false)
const linking = ref(false)
const linkError = ref('')
// Older connections to the bank just linked, which the user may want to remove.
const sameInstitution = ref<PlaidItem[]>([])
let disposed = false

onMounted(load)

onUnmounted(() => {
  disposed = true
  closePlaidLink()
})

async function load() {
  loading.value = true
  loadError.value = false
  try {
    accounts.value = await getAccounts()
  } catch {
    if (!disposed) loadError.value = true
  } finally {
    if (!disposed) loading.value = false
  }
}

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
  <div class="app-shell">
    <AppSidebar />
    <main class="accounts-page" aria-labelledby="accounts-heading">
      <header class="page-heading">
        <div class="title-row">
          <div class="page-title">
            <h1 id="accounts-heading">Accounts</h1>
            <InfoTip
              label="About accounts"
              text="Choose which accounts count toward your spending and your net worth. For an account you split with someone, set your share, and only your part counts."
            />
          </div>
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
        </div>
        <UserMenu />
      </header>

      <div class="accounts-content">
        <ReconnectNotice @reconnected="load" />
        <SameInstitutionNotices
          :items="sameInstitution"
          @removed="onOlderRemoved"
          @dismiss="forgetOlder"
        />
        <Message v-if="linkError" severity="error">{{ linkError }}</Message>

        <div v-if="loading" class="page-loading" aria-label="Loading your accounts">
          <SkeletonCard height="14rem" :lines="4" />
          <SkeletonCard height="8rem" :lines="2" />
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

        <AccountSettings v-else v-model:accounts="accounts" />
      </div>
    </main>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  align-items: stretch;
  height: 100svh;
}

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

.page-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  /* As tall on every page, so the title doesn't move between them. */
  min-height: var(--app-control-height);
}

/* Capped so each account's balance and switches stay close to its name; the header spans the page. */
.accounts-content {
  display: grid;
  gap: 1.25rem;
  width: 100%;
  max-width: 64rem;
}

.title-row {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  /* As wide as the cards, so the button lines up with their right edge. */
  max-width: 64rem;
}

.page-title {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.page-loading {
  display: grid;
  gap: 1.25rem;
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

/* Adding an account shrinks to an icon beside the avatar, as on Home. */
@media (max-width: 640px) {
  .page-heading {
    gap: 0.5rem;
  }

  .add-account-button {
    width: 2.5rem;
    height: 2.5rem;
    padding: 0;
  }

  .add-account-button :deep(.p-button-label) {
    display: none;
  }
}
</style>
