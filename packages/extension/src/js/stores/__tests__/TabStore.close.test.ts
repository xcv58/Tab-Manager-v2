import { browser } from 'libs'
import { observable } from 'mobx'
import type Store from 'stores'
import type Tab from 'stores/Tab'
import TabStore from 'stores/TabStore'

jest.mock('libs', () => ({
  browser: { tabs: { query: jest.fn(), remove: jest.fn() } },
}))

const remove = browser.tabs.remove as jest.Mock
const query = browser.tabs.query as jest.Mock

function setup() {
  const tabs = [1, 2, 3, 4].map((id) => ({ id }) as Tab)
  const shortcutStore = observable(
    {
      combo: null as string | null,
      showMoveHint: jest.fn((hint: string) => {
        shortcutStore.combo = hint
      }),
      clearCombo: jest.fn(() => {
        shortcutStore.combo = null
      }),
      closeToast: jest.fn(),
    },
    {},
    { deep: false },
  )
  const windowStore = {
    removeTabs: jest.fn(),
    loadAllWindows: jest.fn(),
  }
  const prepareFocusForRemovedTabs = jest.fn(() => tabs[3])
  const restoreDomFocusAfterRemoval = jest.fn()
  const focusStore = { focusedTabId: null as number | null }
  const tabStore = new TabStore({
    shortcutStore,
    windowStore,
    focusStore,
    prepareFocusForRemovedTabs,
    restoreDomFocusAfterRemoval,
  } as unknown as Store)
  return {
    tabs,
    tabStore,
    focusStore,
    windowStore,
    shortcutStore,
    prepareFocusForRemovedTabs,
    restoreDomFocusAfterRemoval,
  }
}

beforeEach(() => {
  remove.mockReset().mockResolvedValue(undefined)
  query.mockReset()
})

it('updates the list and focus once while issuing individual close requests', async () => {
  const {
    tabs,
    tabStore,
    windowStore,
    prepareFocusForRemovedTabs,
    restoreDomFocusAfterRemoval,
  } = setup()
  tabStore.selectAll(tabs)
  let finish: () => void
  remove.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)))
  const targets = tabs.slice(0, 3)
  const close = tabStore.closeTabs(targets)
  await tabStore.closeTabs(targets)

  expect(remove.mock.calls).toEqual([[1], [2], [3]])
  expect(windowStore.removeTabs.mock.calls).toEqual([[[1, 2, 3]]])
  expect(prepareFocusForRemovedTabs.mock.calls).toEqual([[targets]])
  expect(restoreDomFocusAfterRemoval.mock.calls).toEqual([[tabs[3]]])
  expect([...tabStore.selection.keys()]).toEqual([1, 2, 3, 4])
  finish!()
  await close
  // A resolved request without a removal event can mean Stay on Page.
  expect([...tabStore.selection.keys()]).toEqual([1, 2, 3, 4])
  expect(query).not.toHaveBeenCalled()
})

it('keeps the focused target available until the browser confirms removal', async () => {
  const {
    tabs,
    tabStore,
    focusStore,
    windowStore,
    prepareFocusForRemovedTabs,
  } = setup()
  focusStore.focusedTabId = tabs[1].id
  await tabStore.closeTabs(tabs.slice(0, 3))
  expect(windowStore.removeTabs).toHaveBeenCalledWith([1, 3])
  expect(prepareFocusForRemovedTabs).toHaveBeenCalledWith([tabs[0], tabs[2]])
  await tabStore.closeTabs([tabs[1]])
  expect(remove.mock.calls).toEqual([[1], [2], [3], [2]])
  expect(windowStore.removeTabs).toHaveBeenCalledTimes(1)
})

it('continues past a missing tab without showing a failure or refreshing the list', async () => {
  const { tabs, tabStore, windowStore, shortcutStore } = setup()
  remove.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error())
  query.mockResolvedValue([tabs[3]])
  await tabStore.closeTabs(tabs.slice(0, 3))

  expect(remove.mock.calls).toEqual([[1], [2], [3]])
  expect(windowStore.loadAllWindows).not.toHaveBeenCalled()
  expect(shortcutStore.showMoveHint).not.toHaveBeenCalled()
})

it('removes a stale focused row once the browser confirms the tab is absent', async () => {
  const {
    tabs,
    tabStore,
    focusStore,
    windowStore,
    shortcutStore,
    prepareFocusForRemovedTabs,
    restoreDomFocusAfterRemoval,
  } = setup()
  focusStore.focusedTabId = tabs[0].id
  tabStore.selectAll([tabs[0], tabs[2]])
  remove.mockRejectedValueOnce(new Error('No tab with id 1'))
  query.mockResolvedValue(tabs.slice(1))
  await tabStore.closeTabs([tabs[0]])

  expect(windowStore.removeTabs.mock.calls).toEqual([[[1]]])
  expect(prepareFocusForRemovedTabs.mock.calls).toEqual([[[tabs[0]]]])
  expect(restoreDomFocusAfterRemoval.mock.calls).toEqual([[tabs[3]]])
  expect([...tabStore.selection.keys()]).toEqual([3])
  expect(windowStore.loadAllWindows).not.toHaveBeenCalled()
  expect(shortcutStore.showMoveHint).not.toHaveBeenCalled()
})

it('respects a newer selection while a rejected close is being reconciled', async () => {
  const { tabs, tabStore } = setup()
  tabStore.selectAll([tabs[0], tabs[1]])
  let reportOpenTabs: (open: Tab[]) => void
  query.mockReturnValueOnce(
    new Promise<Tab[]>((resolve) => {
      reportOpenTabs = resolve
    }),
  )
  remove.mockRejectedValueOnce(new Error())
  const close = tabStore.closeTabs([tabs[0]])
  tabStore.unselectAll()
  tabStore.select(tabs[2])
  reportOpenTabs!(tabs)
  await close

  expect([...tabStore.selection.keys()]).toEqual([tabs[2].id])
})

it('retains the selection of still-open targets, then clears the warning on retry', async () => {
  const { tabs, tabStore, windowStore, shortcutStore } = setup()
  tabStore.selectAll([tabs[0], tabs[1], tabs[3]])
  remove.mockRejectedValue(new Error())
  query.mockResolvedValue(tabs.slice(1))
  await tabStore.closeTabs(tabs.slice(0, 3))

  expect(remove.mock.calls).toEqual([[1], [2], [3]])
  expect(windowStore.loadAllWindows).toHaveBeenCalledTimes(1)
  expect([...tabStore.selection.keys()].sort()).toEqual([2, 4])
  expect(shortcutStore.showMoveHint).toHaveBeenCalledWith(
    '2 tabs could not be closed.',
  )

  remove.mockResolvedValue(undefined)
  await tabStore.closeTabs([tabs[1], tabs[2]])
  expect(remove.mock.calls).toEqual([[1], [2], [3], [2], [3]])
  expect([...tabStore.selection.keys()].sort()).toEqual([2, 4])
  expect(shortcutStore.clearCombo).toHaveBeenCalledTimes(1)
  expect(shortcutStore.closeToast).toHaveBeenCalledTimes(1)
})
