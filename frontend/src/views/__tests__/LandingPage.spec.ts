import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount, RouterLinkStub } from '@vue/test-utils'
import { nextTick } from 'vue'
import LandingPage from '../LandingPage.vue'

const auth = vi.hoisted(() => ({ signIn: vi.fn<() => void>() }))
vi.mock('../../auth', () => ({ useAuth: () => auth }))

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountPage() {
  return mount(LandingPage, {
    attachTo: document.body,
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

const figure = (wrapper: ReturnType<typeof mountPage>) => wrapper.get('.figure').text()
const button = (wrapper: ReturnType<typeof mountPage>, text: string) =>
  wrapper.findAll('.ask button').find((found) => found.text() === text)!

describe('LandingPage', () => {
  it('names itself in the tab only while it’s open', () => {
    document.title = 'Money Buckets'
    const wrapper = mountPage()
    expect(document.title).toBe('Money Buckets: your money, sorted for you')
    wrapper.unmount()
    expect(document.title).toBe('Money Buckets')
  })

  it('links to the privacy policy and the terms', () => {
    const targets = mountPage()
      .findAllComponents(RouterLinkStub)
      .map((link) => link.props('to'))
    expect(targets).toEqual(expect.arrayContaining(['/privacy', '/terms']))
  })

  it('goes straight to signing in, without a page in between', async () => {
    const links = mountPage()
      .findAll('a')
      .filter((link) => link.text() === 'Sign in')
    expect(links).toHaveLength(2)
    for (const link of links) await link.trigger('click')
    expect(auth.signIn).toHaveBeenCalledTimes(2)
  })

  it('takes the gym out of what’s left once it’s a bill, and puts it back on undo', async () => {
    const wrapper = mountPage()
    expect(figure(wrapper)).toBe('$1,142')

    await button(wrapper, 'Yes').trigger('click')
    await vi.waitFor(() => expect(figure(wrapper)).toBe('$1,053'))
    expect(wrapper.get('.ask').text()).toContain('$1,471')
    expect(document.activeElement).toBe(button(wrapper, 'Undo').element)

    await button(wrapper, 'Undo').trigger('click')
    await vi.waitFor(() => expect(figure(wrapper)).toBe('$1,142'))
    expect(document.activeElement).toBe(button(wrapper, 'Yes').element)
  })

  it('shows the gym’s label only once it’s a bill', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 1440, 900),
    )
    const wrapper = mountPage()
    await nextTick()
    const hidden = () => wrapper.findAll('.ends li.is-out').map((end) => end.text())
    expect(wrapper.findAll('.ends li')).toHaveLength(11)
    expect(hidden()).toEqual(['Climbing gym $89'])

    await button(wrapper, 'Yes').trigger('click')
    expect(hidden()).toEqual([])
  })

  it('leaves the numbers alone when the gym doesn’t repeat', async () => {
    const wrapper = mountPage()
    await button(wrapper, 'No').trigger('click')
    expect(wrapper.get('.ask').text()).toContain('Left out of your bills')
    expect(figure(wrapper)).toBe('$1,142')
  })
})
