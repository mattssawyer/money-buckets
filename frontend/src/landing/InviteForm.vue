<script setup lang="ts">
import { ref } from 'vue'
import { CONTACT_EMAIL } from '../legal/legal'

// Nothing is stored yet: this opens an email to us instead. Saving requests would need a table and
// an update to /privacy.
const email = ref('')
const asked = ref(false)

function request() {
  const subject = encodeURIComponent('Money Buckets invite')
  const body = encodeURIComponent(`Please invite ${email.value} to Money Buckets.`)
  window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`
  asked.value = true
}
</script>

<template>
  <div>
    <form class="invite" @submit.prevent="request">
      <input
        v-model="email"
        type="email"
        name="email"
        required
        autocomplete="email"
        aria-label="Email address"
        placeholder="you@example.com"
      />
      <button type="submit">Request an invite</button>
    </form>
    <!-- Not every browser has an email app to open. -->
    <p class="note" role="status">
      <template v-if="asked">
        Send the email that just opened. If nothing opened, write to
        <a :href="`mailto:${CONTACT_EMAIL}`">{{ CONTACT_EMAIL }}</a
        >.
      </template>
      <template v-else>Free. We never see your bank password.</template>
    </p>
  </div>
</template>

<style scoped>
/* Always on the black parts of the page. */
.invite {
  display: flex;
  gap: 0.375rem;
  max-width: 29rem;
  padding: 0.375rem;
  background: var(--app-surface);
  border-radius: 1rem;
}

.invite:focus-within {
  outline: 2px solid var(--app-text-inverse);
  outline-offset: 3px;
}

input {
  flex: 1;
  min-width: 0;
  padding: 0 0.875rem;
  color: var(--app-text);
  font-size: 1.0625rem;
  background: none;
  border: 0;
  outline: 0;
}

input::placeholder {
  color: var(--app-text-secondary);
  opacity: 1;
}

button {
  min-height: 2.875rem;
  padding: 0 1.125rem;
  color: var(--app-text-inverse);
  font-size: 1rem;
  font-weight: 500;
  white-space: nowrap;
  background: var(--app-text);
  border: 0;
  border-radius: var(--app-radius-control);
  cursor: pointer;
}

button:hover {
  background: var(--landing-ink-hover);
}

button:focus-visible {
  outline-color: var(--app-text);
}

.note {
  min-height: 1.5em;
  margin-top: 0.875rem;
  color: var(--landing-on-ink-quiet);
  font-size: 0.9375rem;
}

.note a {
  color: var(--app-text-inverse);
}

@media (max-width: 400px) {
  button {
    padding: 0 0.875rem;
  }

  input {
    padding: 0 0.625rem;
  }
}
</style>
