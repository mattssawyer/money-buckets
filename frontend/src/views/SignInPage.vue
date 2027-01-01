<script setup lang="ts">
import Button from 'primevue/button'
import Message from 'primevue/message'
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useAuth } from '../auth'

const { isLoaded, hasInvitation, signIn, signUp } = useAuth()
const inviteOnly = import.meta.env.VITE_INVITE_ONLY === 'true'
const needsInvitation = ref(false)
const logoUrl = `${import.meta.env.BASE_URL}logo.svg`

// With sign-up turned off, WorkOS answers a sign-up without an invitation with a bare
// "Page not found", so say why here instead of sending people there.
async function createAccount() {
  if (inviteOnly && !hasInvitation()) {
    needsInvitation.value = true
    return
  }
  await signUp()
}
</script>

<template>
  <main class="sign-in-page" aria-labelledby="sign-in-title">
    <div class="sign-in-layout">
      <RouterLink to="/" class="sign-in-brand" aria-label="Money Buckets home">
        <img :src="logoUrl" alt="" class="sign-in-logo" width="36" height="36" />
        <span>Money Buckets</span>
      </RouterLink>

      <section class="panel sign-in-card">
        <h1 id="sign-in-title">Your finances, together.</h1>
        <p class="sign-in-subtitle">Sign in or create an account to get started</p>
        <div class="sign-in-actions" :aria-busy="!isLoaded">
          <Button
            label="Sign in"
            size="large"
            fluid
            :disabled="!isLoaded"
            :loading="!isLoaded"
            @click="signIn"
          />
          <p class="sign-in-secondary">New to Money Buckets?</p>
          <Button
            label="Create an account"
            severity="secondary"
            variant="outlined"
            size="large"
            fluid
            :disabled="!isLoaded"
            @click="createAccount"
          />
          <Message v-if="needsInvitation" severity="info" role="status">
            Money Buckets is invite-only right now. If you've been invited, open the link in your
            invitation email to create your account.
          </Message>
        </div>
      </section>

      <p class="sign-in-legal">
        By creating an account, you agree to the
        <RouterLink to="/terms">terms of service</RouterLink> and
        <RouterLink to="/privacy">privacy policy</RouterLink>.
      </p>
    </div>
  </main>
</template>

<style scoped>
.sign-in-page {
  display: grid;
  min-height: 100vh;
  min-height: 100svh;
  place-items: center;
  padding: 2rem 1rem;
}

.sign-in-layout {
  width: min(100%, 26rem);
}

.sign-in-brand {
  display: flex;
  width: fit-content;
  margin-inline: auto;
  color: var(--app-text);
  text-decoration: none;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  margin-bottom: 1.75rem;
  font-size: var(--text-lg);
}

.sign-in-logo {
  display: block;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: var(--app-radius-chip);
}

.sign-in-brand span {
  font-weight: 600;
  letter-spacing: -0.015em;
}

.sign-in-card {
  padding: clamp(1.5rem, 5vw, 2.25rem);
}

.sign-in-subtitle {
  margin-top: 0.5rem;
  color: var(--app-text-secondary);
  line-height: 1.5;
}

.sign-in-actions {
  display: grid;
  gap: 0.75rem;
  padding-top: 1.5rem;
}

.sign-in-secondary {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0.75rem;
  margin: 0.25rem 0 0;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  text-align: center;
}

.sign-in-legal {
  margin-top: 1.25rem;
  color: var(--app-text-secondary);
  font-size: var(--text-sm);
  line-height: 1.6;
  text-align: center;
  text-wrap: balance;
}

.sign-in-legal a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 0.15em;
}

.sign-in-secondary::before,
.sign-in-secondary::after {
  content: '';
  height: 1px;
  background: var(--app-divider);
}
</style>
