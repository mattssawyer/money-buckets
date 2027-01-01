<script setup lang="ts">
import { isAxiosError } from 'axios'
import { computed, ref, useTemplateRef } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight } from '@lucide/vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import AppDialog from '../components/AppDialog.vue'
import ConnectedBanks from '../components/ConnectedBanks.vue'
import PageHeader from '../components/PageHeader.vue'
import { getAccounts, getAllTransactions } from '../api/PlaidService'
import { deleteCurrentUser } from '../api/UserService'
import { useAuth } from '../auth'
import { saveCsv, transactionsCsv } from '../spending/exportTransactions'

const CONFIRMATION = 'delete'

const { user, signOut } = useAuth()

const email = computed(() => user.value?.email ?? '')
const dialogVisible = ref(false)
const typed = ref('')
const deleting = ref(false)
const deleteError = ref('')

const confirmed = computed(() => typed.value.trim().toLowerCase() === CONFIRMATION)

const banks = useTemplateRef<{ refresh: () => Promise<unknown> }>('banks')
defineExpose({ refresh: () => banks.value?.refresh() ?? Promise.resolve() })

const downloading = ref(false)
/** What came of the last download, when there's no file to show for it. */
const downloadNote = ref('')

async function downloadTransactions() {
  if (downloading.value) return
  downloading.value = true
  downloadNote.value = ''
  try {
    const [transactions, accounts] = await Promise.all([getAllTransactions(), getAccounts()])
    if (transactions.length) await saveCsv(transactionsCsv(transactions, accounts))
    else downloadNote.value = 'There are no transactions to download yet.'
  } catch {
    downloadNote.value = 'We couldn’t get your transactions. Try again.'
  } finally {
    downloading.value = false
  }
}

function openDialog() {
  typed.value = ''
  deleteError.value = ''
  dialogVisible.value = true
}

async function deleteAccount() {
  if (!confirmed.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteCurrentUser()
  } catch (error) {
    deleteError.value =
      isAxiosError(error) && error.response?.status === 503
        ? 'Deleting accounts isn’t set up on this server.'
        : 'We couldn’t finish deleting your account. Try again.'
    deleting.value = false
    return
  }
  // The sign-in is already gone; this only clears it from the browser.
  signOut()
}
</script>

<template>
  <div class="page">
    <main class="settings-page page-scroller" aria-labelledby="settings-heading">
      <PageHeader title="Settings" heading-id="settings-heading" back />

      <div class="settings">
        <ConnectedBanks ref="banks" />

        <section class="group" aria-labelledby="account-heading">
          <h2 id="account-heading" class="card-title">Your account</h2>
          <div class="panel settings-card">
            <div class="setting-row">
              <div class="setting-text">
                <span class="setting-name">Email</span>
                <span class="setting-detail">{{ email || 'No email on file' }}</span>
              </div>
              <Button
                label="Sign out"
                size="small"
                severity="secondary"
                outlined
                @click="signOut"
              />
            </div>
          </div>
        </section>

        <section class="group" aria-labelledby="data-heading">
          <h2 id="data-heading" class="card-title">Your data</h2>
          <div class="panel settings-card">
            <div class="setting-row">
              <div class="setting-text">
                <span class="setting-name">Download transactions</span>
                <span class="setting-detail" role="status">
                  {{ downloadNote || 'A spreadsheet file (CSV)' }}
                </span>
              </div>
              <Button
                label="Download"
                aria-label="Download transactions"
                size="small"
                severity="secondary"
                outlined
                :loading="downloading"
                :disabled="downloading"
                @click="downloadTransactions"
              />
            </div>
            <RouterLink to="/privacy" class="setting-row setting-link">
              Privacy policy
              <ChevronRight :size="16" :stroke-width="1.75" aria-hidden="true" />
            </RouterLink>
            <RouterLink to="/terms" class="setting-row setting-link">
              Terms of service
              <ChevronRight :size="16" :stroke-width="1.75" aria-hidden="true" />
            </RouterLink>
          </div>
        </section>

        <div class="panel settings-card">
          <div class="setting-row">
            <div class="setting-text">
              <span class="setting-name">Delete account</span>
              <span class="setting-detail">
                Disconnects your banks and permanently deletes your data.
              </span>
            </div>
            <Button
              label="Delete…"
              size="small"
              severity="danger"
              outlined
              aria-haspopup="dialog"
              @click="openDialog"
            />
          </div>
        </div>
      </div>
    </main>

    <AppDialog
      v-model:visible="dialogVisible"
      aria-labelledby="delete-title"
      :closable="!deleting"
      :dismissable-mask="false"
      :style="{ width: 'min(28rem, calc(100vw - 2rem))' }"
    >
      <template #header>
        <h2 id="delete-title" class="p-dialog-title">Delete your account?</h2>
      </template>
      <form class="delete-form" @submit.prevent="deleteAccount">
        <p>
          Your banks will be disconnected, and your accounts, transactions, spending plan and
          sign-in will be deleted right away. This can’t be undone.
        </p>
        <label for="delete-confirmation">Type “{{ CONFIRMATION }}” to confirm</label>
        <InputText
          id="delete-confirmation"
          v-model="typed"
          autocomplete="off"
          :disabled="deleting"
          autofocus
        />
        <p v-if="deleteError" class="delete-error" role="alert">{{ deleteError }}</p>
        <div class="delete-actions">
          <Button
            label="Cancel"
            severity="secondary"
            :disabled="deleting"
            @click="dialogVisible = false"
          />
          <Button
            type="submit"
            label="Delete everything"
            severity="danger"
            :loading="deleting"
            :disabled="!confirmed || deleting"
          />
        </div>
      </form>
    </AppDialog>
  </div>
</template>

<style scoped>
.settings-page {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1.25rem;
  min-width: 0;
  min-height: 0;
  padding: var(--app-page-padding);
  overflow: auto;
}

.settings {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2rem;
  width: min(100%, 40rem);
}

.group {
  display: grid;
  gap: 0.75rem;
}

.settings-card {
  padding: 0 1.25rem;
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 3.75rem;
  padding: 0.625rem 0;
}

.setting-row + .setting-row {
  border-top: 1px solid var(--app-divider);
}

.setting-link {
  min-height: 3rem;
  color: var(--app-text);
  font-size: var(--text-base);
  font-weight: 500;
  text-decoration: none;
}

.setting-link svg {
  flex: none;
  color: var(--app-text-secondary);
  transition: translate 120ms ease;
}

.setting-link:hover svg {
  color: var(--app-text);
  translate: 2px 0;
}

.setting-text {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
  font-size: var(--text-base);
}

.setting-name {
  font-weight: 500;
}

.setting-detail {
  overflow: hidden;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  text-overflow: ellipsis;
}

.setting-row :deep(.p-button) {
  flex: none;
  white-space: nowrap;
}

.delete-form {
  display: grid;
  gap: 0.75rem;
  line-height: 1.6;
}

.delete-form label {
  margin-top: 0.25rem;
  font-weight: 500;
}

.delete-error {
  color: var(--app-danger);
}

.delete-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

@media (max-width: 900px) {
  .settings-page {
    padding: 1.25rem 1.25rem calc(var(--app-tabbar-height) + env(safe-area-inset-bottom) + 1.5rem);
  }
}
</style>
