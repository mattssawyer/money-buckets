import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import SpendingPlanDialog from '../SpendingPlanDialog.vue'
import { TAB_BAR_QUERY } from '../../useMediaQuery'

vi.mock('../SpendingPlanSetup.vue', () => ({
  default: {
    name: 'SpendingPlanSetup',
    props: ['saved', 'part', 'focusBuffer'],
    emits: ['update:part'],
    template: '<div />',
  },
}))

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function mountDialog(props = {}) {
  return mount(SpendingPlanDialog, {
    props: { visible: true, header: 'Edit your spending plan', ...props },
    global: { stubs: { AppDialog: { template: '<div><slot name="header" /><slot /></div>' } } },
    attachTo: document.body,
  })
}

describe('spending plan dialog', () => {
  describe('on a phone', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === TAB_BAR_QUERY }))
    })

    it('names the part that’s open, and leads back to the plan', async () => {
      const wrapper = mountDialog()
      const setup = wrapper.getComponent({ name: 'SpendingPlanSetup' })
      expect(wrapper.find('[aria-label="Back to your plan"]').exists()).toBe(false)

      setup.vm.$emit('update:part', 'investments')
      await vi.waitFor(() => expect(wrapper.get('h2').text()).toBe('Investments'))
      await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.get('h2').element))

      await wrapper.get('[aria-label="Back to your plan"]').trigger('click')
      expect(wrapper.get('h2').text()).toBe('Edit your spending plan')
      expect(setup.props('part')).toBeUndefined()
    })

    it('opens on fixed costs when it’s for the buffer', () => {
      const wrapper = mountDialog({ focusBuffer: true })
      expect(wrapper.getComponent({ name: 'SpendingPlanSetup' }).props('part')).toBe('fixedCosts')
    })
  })

  it('keeps its title on larger screens, where the whole plan shows', () => {
    const wrapper = mountDialog({ focusBuffer: true })
    expect(wrapper.get('h2').text()).toBe('Edit your spending plan')
    expect(wrapper.find('[aria-label="Back to your plan"]').exists()).toBe(false)
  })
})
