import { createClient, LoginRequiredError, type User } from '@workos-inc/authkit-js'
import { computed, readonly, ref, shallowRef } from 'vue'

type AuthClient = Awaited<ReturnType<typeof createClient>>

const user = shallowRef<User | null>(null)
const isLoaded = ref(false)
let client: AuthClient | undefined
let started = () => {}
const ready = new Promise<void>((resolve) => (started = resolve))

/**
 * Starts the WorkOS AuthKit session: finishes a sign-in when WorkOS redirects back with a code,
 * or picks up an earlier session.
 */
export async function startAuth(clientId: string): Promise<void> {
  client = await createClient(clientId, {
    redirectUri: `${window.location.origin}/`,
    // An HTTP-only refresh cookie needs a WorkOS custom domain, so the single-use refresh token
    // is kept in localStorage instead. The Content-Security-Policy in index.html is what stops
    // injected scripts from reading it.
    devMode: true,
    onRefresh: (response) => (user.value = response.user),
    onRefreshFailure: () => (user.value = null),
  })
  user.value = client.getUser()
  isLoaded.value = true
  started()
}

/** A fresh access token for the API, or null when signed out. */
async function getAccessToken(): Promise<string | null> {
  if (!client) return null
  try {
    return await client.getAccessToken()
  } catch (error) {
    if (error instanceof LoginRequiredError) return null
    throw error
  }
}

/** An invitation link from WorkOS lands on the app first; its token goes along to WorkOS. */
function invitation(): { invitationToken?: string } {
  const invitationToken = new URLSearchParams(window.location.search).get('invitation_token')
  return invitationToken ? { invitationToken } : {}
}

/**
 * Whether this browser could be signed in, known before WorkOS answers: it has a session from
 * before, or it's coming back from WorkOS with a code. If not, the visitor is signed out.
 */
function mightBeSignedIn(): boolean {
  return (
    // WorkOS adds the client ID to the end of this key.
    Object.keys(window.localStorage).some((key) => key.startsWith('workos:refresh-token')) ||
    new URLSearchParams(window.location.search).has('code')
  )
}

/** Sends the user to WorkOS to sign in, once it's ready if they ask before then. */
async function signIn(): Promise<void> {
  await ready
  await client?.signIn(invitation())
}

/** Sends the user to WorkOS to create an account, which needs an invitation. */
async function signUp(): Promise<void> {
  await client?.signUp(invitation())
}

/** Ends the session at WorkOS and comes back to the landing page. */
function signOut(): void {
  if (client?.getUser()) {
    client.signOut({ returnTo: `${window.location.origin}/` })
  } else {
    window.location.assign('/')
  }
}

export function useAuth() {
  return {
    user: readonly(user),
    isLoaded: readonly(isLoaded),
    isSignedIn: computed(() => user.value !== null),
    getAccessToken,
    hasInvitation: () => invitation().invitationToken !== undefined,
    mightBeSignedIn,
    signIn,
    signUp,
    signOut,
  }
}
