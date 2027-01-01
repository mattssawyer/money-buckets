import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FallingTransactions from './FallingTransactions.vue'
import { FALLING } from './samples'

const animation = {
  play: vi.fn<() => void>(),
  pause: vi.fn<() => void>(),
  cancel: vi.fn<() => void>(),
  currentTime: 0,
}

describe('FallingTransactions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 1440, 600),
    )
    HTMLElement.prototype.animate = vi.fn<() => Animation>(() => animation as unknown as Animation)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  })

  it('can be paused and played again', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const wrapper = mount(FallingTransactions)
    await nextTick()
    await nextTick()
    expect(animation.play).toHaveBeenCalled()

    await wrapper.get('[aria-label="Pause the animation"]').trigger('click')
    expect(animation.pause).toHaveBeenCalled()

    animation.play.mockClear()
    await wrapper.get('[aria-label="Play the animation"]').trigger('click')
    expect(animation.play).toHaveBeenCalled()
  })

  it('holds still, with nothing to pause, for people who ask for less motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const wrapper = mount(FallingTransactions)
    await nextTick()
    await nextTick()
    expect(HTMLElement.prototype.animate).not.toHaveBeenCalled()
    expect(wrapper.findAll('.chip')).toHaveLength(FALLING.length)
    expect(wrapper.find('button').exists()).toBe(false)
  })
})
