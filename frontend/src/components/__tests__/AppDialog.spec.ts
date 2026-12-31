import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, KeepAlive, ref } from 'vue'
import PrimeVue from 'primevue/config'
import AppDialog from '../AppDialog.vue'

enableAutoUnmount(afterEach)

const global = {
  plugins: [[PrimeVue, { unstyled: true }] as [typeof PrimeVue, object]],
  stubs: { teleport: true },
}

async function open(props: { unsaved?: boolean } = {}) {
  const wrapper = mount(AppDialog, {
    props: { visible: true, ...props },
    slots: { header: '<h2>Editor</h2>', default: '<p>Fields</p>' },
    attachTo: document.body,
    global,
  })
  await flushPromises()
  return wrapper
}

const button = (wrapper: Awaited<ReturnType<typeof open>>, label: string) =>
  wrapper.findAll('button').find((element) => element.text() === label)!

describe('app dialog', () => {
  it('closes when asked if nothing would be lost', async () => {
    const wrapper = await open()
    await wrapper.get('[aria-label="Close"]').trigger('click')

    expect(wrapper.emitted('update:visible')).toEqual([[false]])
  })

  it('asks before losing changes, and stays open when they’re kept', async () => {
    const wrapper = await open({ unsaved: true })
    await wrapper.get('[aria-label="Close"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('update:visible')).toBeUndefined()
    expect(wrapper.text()).toContain('Discard your changes?')

    await button(wrapper, 'Keep editing').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('update:visible')).toBeUndefined()
    expect(wrapper.text()).not.toContain('Discard your changes?')
  })

  it('closes once the changes are discarded', async () => {
    const wrapper = await open({ unsaved: true })
    await wrapper.get('[aria-label="Close"]').trigger('click')
    await flushPromises()
    await button(wrapper, 'Discard changes').trigger('click')

    expect(wrapper.emitted('update:visible')).toEqual([[false]])
  })

  it('closes with its page, which is kept while another one shows', async () => {
    const visible = ref(true)
    const showing = ref(true)
    const Page = defineComponent({
      setup: () => () =>
        h('div', [
          h(AppDialog, {
            visible: visible.value,
            'onUpdate:visible': (value: boolean) => (visible.value = value),
          }),
        ]),
    })
    mount(
      defineComponent({ setup: () => () => h(KeepAlive, () => (showing.value ? h(Page) : null)) }),
      { global },
    )
    await flushPromises()
    showing.value = false
    await flushPromises()

    expect(visible.value).toBe(false)
  })
})
