import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import AppFrame from '../AppFrame.vue'

enableAutoUnmount(afterEach)

function page(name: string, refresh: () => Promise<void>) {
  return defineComponent({
    setup(_, { expose }) {
      const typed = ref('')
      expose({ refresh })
      return () =>
        h('main', { class: 'page-scroller' }, [
          name,
          h('input', {
            value: typed.value,
            onInput: (event: Event) => (typed.value = (event.target as HTMLInputElement).value),
          }),
        ])
    },
  })
}

async function mountFrame() {
  const refreshHome = vi.fn<() => Promise<void>>().mockResolvedValue()
  const refreshAccounts = vi.fn<() => Promise<void>>().mockResolvedValue()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: page('Home', refreshHome) },
      { path: '/accounts', name: 'accounts', component: page('Accounts', refreshAccounts) },
    ],
  })
  await router.push('/')
  const wrapper = mount(AppFrame, {
    attachTo: document.body,
    global: { plugins: [router], stubs: { AppSidebar: true } },
  })
  await flushPromises()
  return { wrapper, router, refreshHome, refreshAccounts }
}

describe('app frame', () => {
  it('brings a page back as it was left, and loads it again only then', async () => {
    const { wrapper, router, refreshHome, refreshAccounts } = await mountFrame()
    await wrapper.get('input').setValue('half typed')
    wrapper.get('main').element.scrollTop = 240

    await router.push('/accounts')
    await flushPromises()
    expect(wrapper.get('main').text()).toBe('Accounts')
    expect(wrapper.get('main').element.scrollTop).toBe(0)
    expect(refreshAccounts).not.toHaveBeenCalled()
    expect(refreshHome).not.toHaveBeenCalled()

    // Taking the page off the screen loses its place in a browser.
    await router.push('/')
    await flushPromises()
    expect(wrapper.get('input').element.value).toBe('half typed')
    expect(wrapper.get('main').element.scrollTop).toBe(240)
    expect(refreshHome).toHaveBeenCalledTimes(1)
  })

  it('loads the page again when the sidebar changed something', async () => {
    const { wrapper, refreshHome } = await mountFrame()
    wrapper.getComponent({ name: 'AppSidebar' }).vm.$emit('changed')
    await flushPromises()

    expect(refreshHome).toHaveBeenCalledTimes(1)
  })

  it('loads the page again after a long time away', async () => {
    const { refreshHome } = await mountFrame()
    const state = vi.spyOn(document, 'visibilityState', 'get')
    const now = vi.spyOn(Date, 'now')
    const turn = (visibility: DocumentVisibilityState, minutes: number) => {
      state.mockReturnValue(visibility)
      now.mockReturnValue(1e12 + minutes * 60_000)
      document.dispatchEvent(new Event('visibilitychange'))
    }
    turn('hidden', 0)
    turn('visible', 1)
    expect(refreshHome).not.toHaveBeenCalled()

    turn('hidden', 2)
    turn('visible', 10)
    expect(refreshHome).toHaveBeenCalledTimes(1)
    state.mockRestore()
    now.mockRestore()
  })
})
