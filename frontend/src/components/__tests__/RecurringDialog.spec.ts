import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import RecurringDialog from '../RecurringDialog.vue'
import {
  answerRecurringCandidate,
  getPayeeTransactions,
  getRecurringCandidates,
  getRecurringTransactions,
  undoRecurringAnswer,
  type RecurringCandidate,
  type RecurringStream,
} from '../../api/PlaidService'

vi.mock('../../api/PlaidService', () => ({
  answerRecurringCandidate: vi.fn<() => void>(),
  getPayeeTransactions: vi.fn<() => void>(),
  getRecurringCandidates: vi.fn<() => void>(),
  getRecurringTransactions: vi.fn<() => void>(),
  undoRecurringAnswer: vi.fn<() => void>(),
}))
enableAutoUnmount(afterEach)

const power: RecurringStream = {
  stream_id: 'power',
  account_id: 'checking',
  merchant_name: 'Alabama Power',
  description: 'ALABAMA POWER',
  amount: 155.59,
  iso_currency_code: 'USD',
  frequency: 'MONTHLY',
  frequency_set: false,
  next_date: '2026-10-17',
  last_date: '2026-09-17',
  is_inflow: false,
  category: 'RENT_AND_UTILITIES',
  category_detailed: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
  share_percent: 100,
  plan_bucket: 'FIXED_COSTS',
  plan_line: 'Utilities',
  kind: 'BILL',
  merchant_key: 'alabama power',
  status: 'DETECTED',
}

const youtube: RecurringStream = {
  ...power,
  stream_id: 'youtube',
  merchant_name: 'YouTube',
  amount: 13.99,
  merchant_key: 'youtube',
  status: 'DISMISSED',
}

const rent: RecurringCandidate = {
  ...power,
  stream_id: 'candidate-rent',
  merchant_name: 'Sterling Group',
  amount: 1554.91,
  frequency: 'QUARTERLY',
  next_date: '2026-12-29',
  merchant_key: 'sterling group',
  kind: 'BILL',
  probability: 0.9,
  status: 'CONFIRMED',
}

const cursor: RecurringCandidate = {
  ...rent,
  stream_id: 'candidate-cursor',
  merchant_name: 'Cursor',
  amount: 20,
  frequency: 'MONTHLY',
  next_date: null,
  last_date: '2026-09-01',
  merchant_key: 'cursor',
  status: 'SUGGESTED',
}

function mountDialog(props: { visible: boolean; accountId?: string; accountLabel?: string }) {
  return mount(RecurringDialog, {
    props,
    attachTo: document.body,
    global: {
      plugins: [[PrimeVue, { unstyled: true }]],
      stubs: { teleport: true },
    },
  })
}

type Wrapper = ReturnType<typeof mountDialog>

/** Names in one of the groups, or in the lists of guesses or ruled-out payees. */
const names = (wrapper: Wrapper, within: string) =>
  wrapper.findAll(`${within} :is(.name, .question)`).map((name) => name.text())
const repeating = (wrapper: Wrapper) => names(wrapper, '.columns')
const guesses = (wrapper: Wrapper) => names(wrapper, '.guesses')
const ruledOut = (wrapper: Wrapper) =>
  wrapper.find('.dismissed-toggle').exists() ? wrapper.get('.dismissed-toggle').text() : ''

async function open(wrapper: Wrapper, name: string) {
  const row = wrapper.findAll('button.row').find((element) => element.text().includes(name))
  if (!row) throw new Error(`No row for ${name}`)
  await row.trigger('click')
  await flushPromises()
}

const answerNo = (wrapper: Wrapper, name: string) =>
  wrapper.get(`button[aria-label="No, ${name} doesn’t repeat"]`).trigger('click')

function button(wrapper: ReturnType<typeof mountDialog>, label: string) {
  const found = wrapper.findAll('button').find((element) => element.text() === label)
  if (!found) throw new Error(`No ${label} button`)
  return found
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getRecurringTransactions).mockResolvedValue([youtube, power])
  vi.mocked(getRecurringCandidates).mockResolvedValue([cursor, rent])
  vi.mocked(getPayeeTransactions).mockResolvedValue({ transactions: [], total: 0 })
})

describe('recurring dialog', () => {
  it('waits until it is opened, then loads every stream and candidate, dismissed ones too', async () => {
    const wrapper = mountDialog({ visible: false, accountId: 'checking' })
    await flushPromises()
    expect(getRecurringTransactions).not.toHaveBeenCalled()

    await wrapper.setProps({ visible: true, accountLabel: 'Checking ••1234' })
    await flushPromises()

    expect(getRecurringTransactions).toHaveBeenCalledWith('checking', 50, true)
    expect(getRecurringCandidates).toHaveBeenCalledWith('checking')
    expect(wrapper.text()).toContain('Checking ••1234')
  })

  it('asks about guesses first, and folds what you ruled out away', async () => {
    const wrapper = mountDialog({ visible: true })
    await flushPromises()

    expect(guesses(wrapper)).toEqual(['Does Cursor repeat?'])
    expect(wrapper.get('.guesses .detail').text()).toBe('-$20.00 · Looks monthly')
    // Soonest first.
    expect(repeating(wrapper)).toEqual(['Alabama Power', 'Sterling Group'])
    expect(ruledOut(wrapper)).toBe('Not recurring (1)')
    expect(wrapper.text()).not.toContain('YouTube')

    await wrapper.get('.dismissed-toggle').trigger('click')
    expect(names(wrapper, '#recurring-dismissed')).toEqual(['YouTube'])
  })

  it('adds up what goes out in a month, by what it’s for, without pay', async () => {
    vi.mocked(getRecurringTransactions).mockResolvedValue([
      { ...power, share_percent: 50 },
      { ...power, stream_id: 'tv', merchant_name: 'TV', amount: 10, plan_line: 'Subscriptions' },
      {
        ...power,
        stream_id: 'pay',
        merchant_name: 'Payroll',
        amount: -2000,
        frequency: 'SEMI_MONTHLY',
        is_inflow: true,
        plan_line: null,
        plan_bucket: null,
        kind: 'PAYCHECK',
      },
    ])
    vi.mocked(getRecurringCandidates).mockResolvedValue([rent])
    const wrapper = mountDialog({ visible: true })
    await flushPromises()

    // Half of 155.59 and a third of 1,554.91, then 10.
    expect(wrapper.findAll('.group-heading').map((heading) => heading.text())).toEqual([
      'Bills$596 a month',
      'Subscriptions$10 a month · $120 a year',
      'Pay$4,000 a month',
    ])
    expect(wrapper.get('.goes-out').text()).toBe('$606goes out a month')
    expect(wrapper.get('button.row').text()).toContain('Utilities · Your 50%')
    expect(wrapper.get('button.row .amount').text()).toBe('-$77.80')
  })

  it('moves a guess in one click, then catches up without a loading state', async () => {
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    let saveAnswer: () => void = () => {}
    vi.mocked(answerRecurringCandidate).mockReturnValueOnce(
      new Promise((resolve) => (saveAnswer = resolve)),
    )
    await wrapper.get('button[aria-label="Yes, Cursor repeats"]').trigger('click')

    // It has moved before the save is even answered.
    expect(guesses(wrapper)).toEqual([])
    expect(repeating(wrapper)).toContain('Cursor')
    expect(getRecurringTransactions).toHaveBeenCalledTimes(1)

    vi.mocked(getRecurringCandidates).mockResolvedValue([rent, { ...cursor, status: 'CONFIRMED' }])
    saveAnswer()
    await flushPromises()
    expect(answerRecurringCandidate).toHaveBeenLastCalledWith(
      { kind: 'BILL', merchant_key: 'cursor' },
      true,
    )
    expect(getRecurringTransactions).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[role="status"][aria-label="Loading recurring"]').exists()).toBe(false)
    expect(repeating(wrapper)).toContain('Cursor')
  })

  it('keeps an answer when a load asked before it arrives after it', async () => {
    const wrapper = mountDialog({ visible: true })
    await flushPromises()

    // A change in the panel starts a quiet load; it's still on its way when the answer is given.
    let finishLoad: (streams: RecurringStream[]) => void = () => {}
    vi.mocked(getRecurringTransactions).mockReturnValueOnce(
      new Promise((resolve) => (finishLoad = resolve)),
    )
    await wrapper.getComponent({ name: 'TransactionPanel' }).vm.$emit('changed')
    vi.mocked(getRecurringCandidates).mockResolvedValue([rent, { ...cursor, status: 'DISMISSED' }])
    await answerNo(wrapper, 'Cursor')
    await flushPromises()
    finishLoad([youtube, power])
    await flushPromises()

    expect(guesses(wrapper)).toEqual([])
    expect(ruledOut(wrapper)).toBe('Not recurring (2)')
  })

  it('catches up once the last of several answers settles, even when that one failed', async () => {
    const gym = { ...cursor, stream_id: 'gym', merchant_name: 'Gym', merchant_key: 'gym' }
    vi.mocked(getRecurringCandidates).mockResolvedValue([cursor, gym])
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    let saveCursor: () => void = () => {}
    let failGym: (error: Error) => void = () => {}
    vi.mocked(answerRecurringCandidate)
      .mockReturnValueOnce(new Promise((resolve) => (saveCursor = resolve)))
      .mockReturnValueOnce(new Promise((_, reject) => (failGym = reject)))

    await answerNo(wrapper, 'Cursor')
    await answerNo(wrapper, 'Gym')
    saveCursor()
    await flushPromises()
    // The gym's answer is still being saved, so a load now would show its row as it was.
    expect(getRecurringTransactions).toHaveBeenCalledTimes(1)

    failGym(new Error('offline'))
    await flushPromises()
    expect(getRecurringTransactions).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('We couldn’t save your answer for Gym.')
  })

  it('passes on an answer that’s saved after the dialog has closed', async () => {
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    let saveAnswer: () => void = () => {}
    vi.mocked(answerRecurringCandidate).mockReturnValueOnce(
      new Promise((resolve) => (saveAnswer = resolve)),
    )
    await answerNo(wrapper, 'Cursor')
    await wrapper.setProps({ visible: false })
    expect(wrapper.emitted('changed')).toBeUndefined()

    saveAnswer()
    await flushPromises()
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(getRecurringTransactions).toHaveBeenCalledTimes(1)
  })

  it('puts a row back where it came from when you undo ruling it out', async () => {
    vi.mocked(getRecurringCandidates).mockResolvedValue([{ ...cursor, status: 'DISMISSED' }])
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    await wrapper.get('.dismissed-toggle').trigger('click')

    // Saves stay unanswered here, so this is where the rows go before the server is heard from.
    vi.mocked(undoRecurringAnswer).mockReturnValue(new Promise(() => {}))

    // One of Plaid's streams is recurring again; one of Jev's guesses is a guess again.
    await wrapper.get('button[aria-label="Undo dismissing YouTube"]').trigger('click')
    await wrapper.get('button[aria-label="Undo dismissing Cursor"]').trigger('click')
    await flushPromises()

    expect(undoRecurringAnswer).toHaveBeenCalledWith({ kind: 'BILL', merchant_key: 'youtube' })
    expect(undoRecurringAnswer).toHaveBeenCalledWith({ kind: 'BILL', merchant_key: 'cursor' })
    expect(repeating(wrapper)).toContain('YouTube')
    expect(guesses(wrapper)).toEqual(['Does Cursor repeat?'])
    expect(ruledOut(wrapper)).toBe('')
  })

  it('tells what’s behind it to load again once, when it closes, and only if something changed', async () => {
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    await wrapper.setProps({ visible: false })
    expect(wrapper.emitted('changed')).toBeUndefined()

    await wrapper.setProps({ visible: true })
    await flushPromises()
    await answerNo(wrapper, 'Cursor')
    await flushPromises()
    expect(wrapper.emitted('changed')).toBeUndefined()

    await wrapper.setProps({ visible: false })
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('puts the row back and says so when an answer can’t be saved', async () => {
    vi.mocked(answerRecurringCandidate).mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    await answerNo(wrapper, 'Cursor')
    await flushPromises()

    expect(wrapper.text()).toContain('We couldn’t save your answer for Cursor. Please try again.')
    expect(guesses(wrapper)).toEqual(['Does Cursor repeat?'])
    await wrapper.setProps({ visible: false })
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('opens a payee, and lists how often it’s paid once that’s changed', async () => {
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    await open(wrapper, 'Sterling Group')
    const repeats = wrapper.findAll('select').find((each) => each.html().includes('QUARTERLY'))!
    expect((repeats.element as HTMLSelectElement).value).toBe('QUARTERLY')

    vi.mocked(getRecurringCandidates).mockResolvedValue([
      cursor,
      { ...rent, frequency: 'MONTHLY', frequency_set: true, next_date: '2026-10-29' },
    ])
    const listed = () =>
      wrapper.findAll('button.row').find((each) => each.text().includes('Sterling'))!
    expect(listed().text()).toContain('every 3 months')
    await repeats.setValue('MONTHLY')
    await flushPromises()

    expect(answerRecurringCandidate).toHaveBeenCalledWith(
      { kind: 'BILL', merchant_key: 'sterling group' },
      true,
      'MONTHLY',
    )
    expect(getRecurringTransactions).toHaveBeenCalledTimes(2)
    expect(listed().text()).toContain('Next Oct 29')
    expect(listed().text()).not.toContain('every 3 months')
  })

  it('still lists Plaid’s streams when guesses can’t be loaded, and offers a retry when streams can’t', async () => {
    vi.mocked(getRecurringCandidates).mockRejectedValue(new Error('offline'))
    const wrapper = mountDialog({ visible: true })
    await flushPromises()
    expect(repeating(wrapper)).toEqual(['Alabama Power'])

    vi.mocked(getRecurringTransactions).mockRejectedValueOnce(new Error('offline'))
    await wrapper.setProps({ accountId: 'savings' })
    await flushPromises()
    expect(wrapper.text()).toContain('We couldn’t load your recurring transactions.')

    await button(wrapper, 'Try again').trigger('click')
    await flushPromises()
    expect(repeating(wrapper)).toEqual(['Alabama Power'])
  })
})
