<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth } from '../auth'

const { isLoaded, isSignedIn, hasInvitation, signIn } = useAuth()
const router = useRouter()

// WorkOS's Initiate login URI. A sign-in that starts at WorkOS, such as an invitation email's
// link, comes here and has to go straight back to WorkOS, which keeps the invitation. Someone signed
// out who opens one of the app's pages gets this too.
watch(
  isLoaded,
  (loaded) => {
    if (!loaded) return
    if (isSignedIn.value) {
      void router.replace('/')
      return
    }
    // Back from WorkOS then opens the landing page, instead of coming here and bouncing forward.
    if (!hasInvitation()) window.history.replaceState(window.history.state, '', '/')
    void signIn()
  },
  { immediate: true },
)

// A browser may bring this page back as it was instead of loading the address again.
function leaveOnReturn(event: PageTransitionEvent) {
  if (event.persisted) void router.replace('/')
}
onMounted(() => window.addEventListener('pageshow', leaveOnReturn))
onBeforeUnmount(() => window.removeEventListener('pageshow', leaveOnReturn))
</script>

<template>
  <main class="login-redirect" role="status" aria-live="polite">Loading…</main>
</template>

<style scoped>
.login-redirect {
  display: grid;
  min-height: 100svh;
  place-items: center;
  color: var(--app-text-secondary);
}
</style>
