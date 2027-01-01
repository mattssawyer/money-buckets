<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import AppFrame from './components/AppFrame.vue'
import BootSkeleton from './components/BootSkeleton.vue'
import LandingPage from './views/LandingPage.vue'
import LoginPage from './views/LoginPage.vue'
import SignInPage from './views/SignInPage.vue'
import { setAccessTokenProvider } from './api/client'
import { useAuth } from './auth'
import { useOnboarding } from './onboarding'

const { getAccessToken, isSignedIn, isLoaded, hasInvitation, mightBeSignedIn } = useAuth()
const onboarding = useOnboarding()
const route = useRoute()
const router = useRouter()
// The first route isn't known until the router resolves it, so a public page doesn't flash
// the sign-in page first.
const routerReady = ref(false)
router.isReady().then(() => (routerReady.value = true))
// Whether the signed-in user still needs onboarding is known, so Home doesn't flash first.
const onboardingChecked = ref(false)
const isHomePath = window.location.pathname === import.meta.env.BASE_URL

// Someone signed out at the root sees the landing page. A browser with no session shows it right
// away instead of waiting on WorkOS. An invitation link still gets the sign-in page, where they can
// create their account; any other page goes straight to signing in.
const showLanding = computed(
  () =>
    (routerReady.value ? route.name === 'home' : isHomePath) &&
    !isSignedIn.value &&
    (isLoaded.value || !mightBeSignedIn()) &&
    !hasInvitation(),
)

setAccessTokenProvider(getAccessToken)

const removeGuard = router.beforeEach((to) => onboarding.redirect(to) ?? true)
onUnmounted(removeGuard)

watch(
  isSignedIn,
  async (signedIn) => {
    if (!signedIn) return
    await Promise.all([onboarding.load(), router.isReady()])
    const target = onboarding.redirect(route)
    if (target) await router.replace(target)
    onboardingChecked.value = true
  },
  { immediate: true },
)
</script>

<template>
  <RouterView v-if="routerReady && route.meta.public" />
  <LandingPage v-else-if="showLanding" />
  <template v-else-if="isLoaded && routerReady">
    <SignInPage v-if="!isSignedIn && hasInvitation()" />
    <LoginPage v-else-if="!isSignedIn" />
    <AppFrame v-else-if="onboardingChecked && route.meta.framed" />
    <RouterView v-else-if="onboardingChecked" />
    <BootSkeleton v-else :home="route.name === 'home'" />
  </template>
  <!-- Before the router knows the page, the address says whether it's Home. -->
  <BootSkeleton v-else :home="routerReady ? route.name === 'home' : isHomePath" />
</template>
