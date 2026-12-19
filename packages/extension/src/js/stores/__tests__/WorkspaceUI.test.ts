import { autorun, runInAction } from 'mobx'
import { createDemoWindow, createSampleTab } from 'demo/fixtures'
import Store from 'stores'
import Window from 'stores/Window'
import Tab from 'stores/Tab'

function setup() {
  const store = new Store()
  const items = [11, 12, 13, 14].map((id, index) =>
    createSampleTab(id, 1, index),
  )
  const source = new Window(createDemoWindow(1, items), store)
  const destination = new Window(
    createDemoWindow(2, [createSampleTab(21, 2, 0)]),
    store,
  )
  store.windowStore.windows = [source, destination]
  return { store, source, destination, items }
}

it('reuses unchanged fingerprints while keeping duplicate counts current', () => {
  const fingerprint = jest.spyOn(Tab.prototype, 'fingerPrint', 'get')
  const { store, source } = setup()
  const first = source.getTabById(11)
  const second = source.getTabById(12)
  const url = 'https://example.com/page'
  runInAction(() => {
    first.url = url
    second.url = url + '#overview'
  })
  const counts: number[] = []
  const stop = autorun(() => {
    counts.push(first.duplicatedTabCount)
  })
  try {
    fingerprint.mockClear()
    runInAction(() => {
      second.url = url
    })
    expect(fingerprint).toHaveBeenCalledTimes(1)
    expect(counts).toEqual([1, 2])

    runInAction(() => {
      second.url = url + '#details'
    })
    runInAction(() => {
      store.userStore.ignoreHash = true
    })
    runInAction(() => {
      second.incognito = true
    })
    expect(counts).toEqual([1, 2, 1, 2, 1])
  } finally {
    stop()
    fingerprint.mockRestore()
  }
})

it('retains the selected tab label between native detach and attach', () => {
  const { store, source, items } = setup()
  const selected = source.getTabById(12)
  store.tabStore.selection.set(12, selected)
  store.windowStore.onDetached(12, { oldWindowId: 1, oldPosition: 1 })
  expect(source.getTabById(12)).toBeNull()
  expect(store.tabStore.selection.get(12)).toMatchObject({
    title: items[1].title,
    url: items[1].url,
    incognito: false,
  })
})

it('keeps subscriptions current after Sync changes a selected tab’s owner', () => {
  const { store, source, destination, items } = setup()
  const selected = source.getTabById(12)
  store.tabStore.selection.set(12, selected)
  const observed: string[] = []
  const stop = autorun(() => {
    observed.push(
      [selected.windowId, selected.index, selected.title, selected.active].join(
        '/',
      ),
    )
  })
  try {
    const moved = { ...items[1], windowId: 2, index: 1 }
    const current = new Map(store.windowStore.tabs.map((tab) => [tab.id, tab]))
    runInAction(() => {
      source.updateSnapshot(
        createDemoWindow(1, [items[0]]) as unknown as chrome.windows.Window,
        current,
      )
      destination.updateSnapshot(
        createDemoWindow(2, [
          createSampleTab(21, 2, 0),
          moved,
        ]) as unknown as chrome.windows.Window,
        current,
      )
    })
    expect(destination.getTabById(12)).toBe(selected)
    store.windowStore.onUpdated(12, { title: 'Updated' }, {
      ...moved,
      title: 'Updated',
    } as unknown as Tab)
    store.windowStore.onActivated({ windowId: 2, tabId: 12 })
    expect(observed.slice(-2)).toEqual([
      '2/1/Updated/false',
      '2/1/Updated/true',
    ])
    expect(destination.getTabById(21).active).toBe(false)
  } finally {
    stop()
  }
})

it('preserves the remaining tabs after a bulk close, browser acknowledgements and a reorder', () => {
  const { store, source } = setup()
  const survivor = source.getTabById(14)
  store.windowStore.removeTabs([11, 13])
  for (const id of [11, 13])
    store.windowStore.onRemoved(id, { windowId: 1, isWindowClosing: false })
  expect(source.onMoved(14, { fromIndex: 1, toIndex: 0 })).toBe(true)
  expect(source.tabs.map((tab) => [tab.id, tab.index])).toEqual([
    [14, 0],
    [12, 1],
  ])
  expect(source.getTabById(14)).toBe(survivor)
})
