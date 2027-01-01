import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import LoginPage from '../views/LoginPage.vue'

const auth = vi.hoisted(() => ({
  isSignedIn: false,
  hasInvitation: false,
  signIn: vi.fn<() => void>(),
}))

vi.mock('../auth', async () => {
  const { ref } = await import('vue')
  return {
    useAuth: () => ({
      isLoaded: ref(true),
      isSignedIn: ref(auth.isSignedIn),
      hasInvitation: () => auth.hasInvitation,
      signIn: auth.signIn,
    }),
  }
})

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  auth.isSignedIn = false
  auth.hasInvitation = false
  window.history.replaceState({}, '', '/accounts')
})

async function open() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<p>Home</p>' } },
      { path: '/login', component: LoginPage },
    ],
  })
  await router.push('/login')
  mount(LoginPage, { global: { plugins: [router] } })
  await flushPromises()
  return router
}

describe('login page', () => {
  it('goes straight to WorkOS to sign in, so an invitation started there carries on', async () => {
    auth.isSignedIn = false

    await open()

    expect(auth.signIn).toHaveBeenCalled()
  })

  it('leaves the landing page behind it, so Back doesn’t bounce into WorkOS again', async () => {
    const router = await open()
    expect(window.location.pathname).toBe('/')

    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('keeps the address of an invitation, which signing in reads', async () => {
    auth.hasInvitation = true
    window.history.replaceState({}, '', '/login?invitation_token=inv_123')

    await open()

    expect(window.location.search).toBe('?invitation_token=inv_123')
  })

  it('goes home when already signed in', async () => {
    auth.isSignedIn = true

    const router = await open()

    expect(auth.signIn).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/')
  })
})
