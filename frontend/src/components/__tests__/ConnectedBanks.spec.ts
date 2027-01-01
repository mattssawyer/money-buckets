import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ConnectedBanks from '../ConnectedBanks.vue'
import {
  createReconnectLinkToken,
  finishReconnect,
  getAccounts,
  getLinkedItems,
  removeItem,
  type LinkSessionResult,
  type PlaidAccount,
  type PlaidItem,
} from '../../api/PlaidService'
import { linkItems, openPlaidLink } from '../../plaid/plaidLink'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn<() => void>() }) }))
vi.mock('../../sidebar', () => ({ refreshSidebar: vi.fn<() => Promise<void>>() }))
vi.mock('../../sheetHistory', () => ({ openSheetStep: () => () => {} }))
vi.mock('../../api/PlaidService', () => ({
  createReconnectLinkToken: vi.fn<(itemId: string) => Promise<string>>(),
  finishReconnect: vi.fn<(itemId: string) => Promise<void>>(),
  getAccounts: vi.fn<() => Promise<PlaidAccount[]>>(),
  getLinkedItems: vi.fn<() => Promise<PlaidItem[]>>(),
  removeItem: vi.fn<(itemId: string) => Promise<void>>(),
}))
vi.mock('../../plaid/plaidLink', () => ({
  closePlaidLink: vi.fn<() => void>(),
  linkItems: vi.fn<() => Promise<LinkSessionResult | null>>(),
  openPlaidLink: vi.fn<(token: string) => Promise<string | null>>(),
}))

enableAutoUnmount(afterEach)

function bank(id: string, over: Partial<PlaidItem> = {}): PlaidItem {
  return {
    item_id: id,
    institution_id: id,
    institution_name: id,
    investments: false,
    investments_available: false,
    reconnect: null,
    ...over,
  }
}
const account = (id: string, item: string) => ({ account_id: id, item_id: item }) as PlaidAccount

async function mountBanks() {
  const wrapper = mount(ConnectedBanks, {
    attachTo: document.body,
    global: { plugins: [[PrimeVue, { unstyled: true }]], stubs: { teleport: true } },
  })
  await flushPromises()
  return wrapper
}

function button(wrapper: VueWrapper, label: string) {
  const result = wrapper
    .findAll('button')
    .find((element) => (element.attributes('aria-label') ?? element.text()) === label)
  if (!result) throw new Error(`Button not found: ${label}`)
  return result
}

async function askToDisconnect(wrapper: VueWrapper, name: string) {
  await button(wrapper, `More for ${name}`).trigger('click')
  await flushPromises()
  const item = wrapper.findAll('[role="menuitem"]').find((el) => el.text() === 'Disconnect…')!
  await item.find('[data-pc-section="itemcontent"]').trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getLinkedItems).mockResolvedValue([bank('Chase'), bank('Ally')])
  vi.mocked(getAccounts).mockResolvedValue([
    account('1', 'Chase'),
    account('2', 'Chase'),
    account('3', 'Ally'),
  ])
})

describe('connected banks', () => {
  it('lists each bank with how many accounts it has', async () => {
    const wrapper = await mountBanks()
    const rows = wrapper.findAll('li.bank').map((row) => row.text())
    expect(rows[0]).toContain('2 accounts')
    expect(rows[1]).toContain('1 account')
  })

  it('offers another try when the banks can’t load', async () => {
    vi.mocked(getLinkedItems).mockRejectedValueOnce(new Error('down'))
    const wrapper = await mountBanks()
    expect(wrapper.text()).toContain('We couldn’t load your banks.')

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Chase')
  })

  it('signs in again to a bank that stopped updating', async () => {
    vi.mocked(getLinkedItems).mockResolvedValueOnce([bank('Ally', { reconnect: 'LOGIN_REQUIRED' })])
    vi.mocked(createReconnectLinkToken).mockResolvedValue('token')
    vi.mocked(openPlaidLink).mockResolvedValue('public')
    const wrapper = await mountBanks()
    expect(wrapper.text()).toContain('Needs you to sign in again')

    await button(wrapper, 'Sign in to Ally again').trigger('click')
    await flushPromises()

    expect(finishReconnect).toHaveBeenCalledWith('Ally')
    expect(wrapper.text()).not.toContain('Needs you to sign in again')
  })

  it('disconnects a bank only once confirmed', async () => {
    const wrapper = await mountBanks()
    await askToDisconnect(wrapper, 'Chase')
    expect(wrapper.text()).toContain('Disconnect Chase?')
    expect(removeItem).not.toHaveBeenCalled()

    vi.mocked(getLinkedItems).mockResolvedValue([bank('Ally')])
    await button(wrapper, 'Disconnect').trigger('click')
    await flushPromises()

    expect(removeItem).toHaveBeenCalledWith('Chase')
    expect(wrapper.findAll('li.bank')).toHaveLength(1)
  })

  it('keeps the bank and says so when disconnecting fails', async () => {
    vi.mocked(removeItem).mockRejectedValue(new Error('syncing'))
    const wrapper = await mountBanks()
    await askToDisconnect(wrapper, 'Chase')
    await button(wrapper, 'Disconnect').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t disconnect Chase. Try again in a minute.')
    expect(wrapper.findAll('li.bank')).toHaveLength(2)
  })

  it('adds a bank, and warns when it was already connected', async () => {
    vi.mocked(linkItems).mockResolvedValue({
      item_ids: ['new'],
      same_institution: [bank('Chase')],
    })
    const wrapper = await mountBanks()
    await button(wrapper, 'Add a bank').trigger('click')
    await flushPromises()

    expect(getLinkedItems).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('You already had Chase connected')
  })
})
