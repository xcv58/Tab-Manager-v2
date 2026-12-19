import { autorun } from 'mobx'
import FocusStore from 'stores/FocusStore'
import SearchStore from 'stores/SearchStore'
import WindowStore from 'stores/WindowStore'
import Window from 'stores/Window'
import WindowSnapshotChanges from 'stores/WindowSnapshotChanges'
import * as browserCapabilities from 'libs/browserCapabilities'
import { browser, getLastFocusedWindowId, isSelfPopup } from 'libs'
import actions from 'libs/actions'
import { getTabMoveDestinationHint } from 'libs/tabMovePlan'
import { loadLanguage } from 'libs/translation'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

jest.mock('libs', () => ({
  browser: {
    windows: {
      onCreated: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onFocusChanged: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      getAll: jest.fn(() => Promise.resolve([])),
      get: jest.fn(() => Promise.resolve({ id: 1, tabs: [] })),
      getCurrent: jest.fn(() => Promise.resolve(null)),
      update: jest.fn(),
    },
    tabs: {
      get: jest.fn(),
      query: jest.fn(),
      onActivated: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onAttached: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onCreated: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onDetached: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onMoved: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onRemoved: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onUpdated: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
      onReplaced: {
        addListener: jest.fn(),
        removeListener: jest.fn(),
      },
    },
    runtime: {
      sendMessage: jest.fn().mockResolvedValue(undefined),
    },
    storage: {
      local: {
        get: jest.fn(() =>
          Promise.resolve({
            windowLastUsedAt: {},
            tabHistory: [],
          }),
        ),
        set: jest.fn(() => Promise.resolve()),
      },
    },
  },
  moveTabs: jest.fn(() => Promise.resolve()),
  getLastFocusedWindowId: jest.fn(() => Promise.resolve(null)),
  notSelfPopup: jest.fn(() => true),
  windowComparator: jest.fn(() => 0),
  isSelfPopup: jest.fn(() => false),
  isSelfPopupTab: jest.fn(() => false),
}))

const setVisibleLengths = (store: WindowStore, lengths: number[]) => {
  store.windows = lengths.map((length, idx) => ({
    id: idx + 1,
    visibleLength: length,
    tabs: [{ id: idx + 1 }],
    hide: false,
  })) as any
}

const createWindowStore = () => {
  ;(browser.windows.getAll as jest.Mock).mockImplementation(
    () => new Promise(() => {}),
  )
  const mockStore: any = {
    userStore: {
      fontSize: 14,
      tabWidth: 20,
      showAppWindow: true,
      showUnmatchedTab: true,
      windowOrder: 'default',
    },
    tabStore: {
      selection: new Map(),
      closingTabIds: new Set(),
    },
    shortcutStore: { showMoveHint: jest.fn() },
    hiddenWindowStore: {
      showWindow: jest.fn(),
      hiddenWindows: {},
    },
    focusStore: {
      containerRef: { current: null },
      defocus: jest.fn(),
      setDefaultFocusedTab: jest.fn(),
      setDefaultFocusedTabWithOptions: jest.fn(() => false),
      revealItem: jest.fn(),
      focusedItem: null,
      reconcileFocusedItem: jest.fn(),
    },
    searchStore: {
      matchedSet: new Set(),
      _query: '',
      queryActive: false,
      focus: jest.fn(),
    },
    tabGroupStore: {
      hasTabGroupsApi: () => false,
      isNoGroupId: (groupId: number) => groupId === -1,
    },
  }
  const windowStore = new WindowStore(mockStore)
  mockStore.windowStore = windowStore
  return windowStore
}

describe('WindowStore layout policy', () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    ;(browser.windows.getAll as jest.Mock).mockReset()
    ;(browser.storage.local.get as jest.Mock).mockResolvedValue({
      windowLastUsedAt: {},
      tabHistory: [],
    })
    ;(browser.storage.local.set as jest.Mock).mockResolvedValue(undefined)
  })

  describe('incremental browser synchronization', () => {
    const snapshot = (id: number, ids: number[], incognito = false) => ({
      id,
      type: 'normal',
      incognito,
      tabs: ids.map((tabId, index) => ({
        id: tabId,
        index,
        windowId: id,
        incognito,
        active: index === 0,
        title: 'Tab ' + tabId,
        url: 'about:blank',
        groupId: -1,
      })),
    })
    const workspace = () => {
      const store = createWindowStore()
      store.windowLoadState = 'ready'
      store.windows = [
        snapshot(1, [11, 12]),
        snapshot(2, [21]),
        snapshot(3, [31], true),
      ].map((win) => new Window(win, store.store))
      return store
    }
    const get = browser.windows.get as jest.Mock
    const getAll = browser.windows.getAll as jest.Mock
    const repair = (store: WindowStore) =>
      store.onMoved(12, { windowId: 1, fromIndex: 8, toIndex: 0 })
    const drop = { reason: 'drag-drop', repackPolicy: 'never' } as const

    beforeEach(() => {
      get.mockReset().mockResolvedValue({ id: 1, tabs: [] })
    })

    it('clears closed selections when a suspended move fails after optimistic removal', async () => {
      const store = workspace()
      const selection = store.store.tabStore.selection
      const [source, destination] = store.windows
      selection.set(12, source.getTabById(12))
      selection.set(21, destination.getTabById(21))
      store.suspend([1, 2])
      store.removeTabs([12])
      store.onRemoved(12, { windowId: 1, isWindowClosing: false })
      get
        .mockResolvedValueOnce(snapshot(1, [11]))
        .mockResolvedValueOnce(snapshot(2, [21]))
      await store.resume(drop)
      expect(Array.from(selection.keys())).toEqual([21])
      expect(getAll).not.toHaveBeenCalled()
    })

    it('keeps a newer destination activation when a stale active attachment arrives', async () => {
      const store = workspace()
      const destination = snapshot(2, [21, 12])
      ;(browser.tabs.get as jest.Mock).mockResolvedValueOnce({
        ...destination.tabs[1],
        active: true,
      })
      get.mockResolvedValueOnce(destination)
      store.onDetached(12, { oldWindowId: 1, oldPosition: 1 })
      const attach = store.onAttached(12, { newWindowId: 2, newPosition: 1 })
      store.onActivated({ windowId: 2, tabId: 21 })
      await attach
      expect(store.windows[1].tabs.map((tab) => [tab.id, tab.active])).toEqual([
        [21, true],
        [12, false],
      ])
      expect(getAll).not.toHaveBeenCalled()
    })

    it('preserves keyboard focus during a transfer when another window finishes a repair', async () => {
      const store = workspace()
      const focus = new FocusStore(store.store)
      store.store.focusStore = focus
      focus.focus(store.windows[0].getTabById(12), {
        origin: 'keyboard',
        moveDomFocus: false,
      })
      get.mockResolvedValueOnce(snapshot(3, [31], true))
      const pending = store.onMoved(31, {
        windowId: 3,
        fromIndex: 8,
        toIndex: 0,
      })
      store.onDetached(12, { oldWindowId: 1, oldPosition: 1 })
      await pending
      ;(browser.tabs.get as jest.Mock).mockResolvedValueOnce(
        snapshot(2, [21, 12]).tabs[1],
      )
      await store.onAttached(12, { newWindowId: 2, newPosition: 1 })
      expect(focus.focusedTabId).toBe(12)
      expect(focus.focusedItem).toBe(store.windows[1].getTabById(12))
      expect(focus.focusedItem.focusOrigin).toBe('keyboard')
    })

    it('recovers a replacement covered by a failed foreground read', async () => {
      const store = workspace()
      store.store.tabStore.selection.set(12, store.windows[0].getTabById(12))
      getAll
        .mockRejectedValueOnce(new Error('temporary read failure'))
        .mockResolvedValueOnce([
          snapshot(1, [11, 13]),
          snapshot(2, [21]),
          snapshot(3, [31], true),
        ])
      const pending =
        store.refreshAndFlushLayoutForForeground('visibility-visible')
      store.onReplaced(13, 12)
      await pending
      expect(getAll).toHaveBeenCalledTimes(2)
      expect(store.windows[0].tabs.map((tab) => tab.id)).toEqual([11, 13])
      expect(store.store.tabStore.selection.has(12)).toBe(false)
      expect(store.windowLoadState).toBe('ready')
    })

    it('does not notify duplicate observers when an unrelated URL changes', () => {
      const store = workspace()
      const watched = store.windows[0].getTabById(11)
      const navigate = (url: string) =>
        store.onUpdated(21, { url }, {
          ...snapshot(2, [21]).tabs[0],
          url,
        } as any)
      navigate('https://first.example/')
      const render = jest.fn()
      const dispose = autorun(() =>
        render(watched.isDuplicated, watched.duplicatedTabCount),
      )
      try {
        expect(render).toHaveBeenLastCalledWith(true, 2)
        navigate('https://second.example/')
        expect(render).toHaveBeenCalledTimes(1)
        navigate('about:blank')
        expect(render).toHaveBeenLastCalledWith(true, 3)
      } finally {
        dispose()
      }
    })

    it('keeps keyboard Relayout in the foreground window after a background transfer needs repair', async () => {
      const store = workspace()
      store.store.focusStore = new FocusStore(store.store)
      store.windows.push(new Window(snapshot(4, [41]), store.store))
      await store.onFocusChanged(4)
      store.onDetached(11, { oldWindowId: 1, oldPosition: 0 })
      store.onActivated({ windowId: 1, tabId: 12 })

      // The tab has moved again by the time the attachment lookup resolves.
      const destination = snapshot(2, [21, 11])
      ;(browser.tabs.get as jest.Mock).mockResolvedValueOnce(
        destination.tabs[1],
      )
      get.mockResolvedValueOnce({ ...destination, focused: false })
      await store.onAttached(11, { newWindowId: 2, newPosition: 0 })
      store.repackLayoutAndRevealActiveTab('keyboard')

      expect(store.store.focusStore.focusedTabId).toBe(41)
      expect(store.windows[0].getTabById(12).active).toBe(true)
      expect(get).toHaveBeenCalledWith(2, { populate: true })
      expect(getAll).not.toHaveBeenCalled()
    })

    it('restores the actual focused window after a drop following background activation', async () => {
      const store = workspace()
      await store.onFocusChanged(1)
      store.onActivated({ windowId: 2, tabId: 21 })
      store.suspend([1, 2])
      get
        .mockResolvedValueOnce({ ...snapshot(1, [11]), focused: true })
        .mockResolvedValueOnce({ ...snapshot(2, [21, 12]), focused: false })
      await store.resume(drop)
      expect(store.lastFocusedWindowId).toBe(1)
      expect(getAll).not.toHaveBeenCalled()
    })

    it('restores focus outside both drop windows after a background activation', async () => {
      const store = workspace()
      const manager = { ...snapshot(4, [41]), focused: true }
      getAll.mockResolvedValueOnce([
        manager,
        snapshot(1, [11, 12]),
        snapshot(2, [21]),
      ])
      ;(browser.windows.getCurrent as jest.Mock).mockResolvedValueOnce(manager)
      await store.loadAllWindows()
      expect(store.lastFocusedWindowId).toBe(4)
      store.onActivated({ windowId: 2, tabId: 21 })
      store.suspend([1, 2])
      get
        .mockResolvedValueOnce({ ...snapshot(1, [11]), focused: false })
        .mockResolvedValueOnce({ ...snapshot(2, [21, 12]), focused: false })
      await store.resume(drop)
      expect(store.lastFocusedWindowId).toBe(4)
      expect(getAll).toHaveBeenCalledTimes(1)
    })

    it('clears list focus when a replacement in another window hides a fuzzy match', async () => {
      const store = workspace()
      const focus = new FocusStore(store.store)
      const search = new SearchStore(store.store)
      store.store.focusStore = focus
      store.store.searchStore = search
      store.store.userStore.showUnmatchedTab = false
      const tab = store.getTargetWindow(1).getTabById(12)
      tab.title = 'q1a2z'
      search.query = search._query = 'qaz'
      expect(search.matchMode).toBe('fuzzy')
      focus.focus(tab, { origin: 'keyboard', moveDomFocus: false })
      expect(focus.focusedItem).toBe(tab)
      const replacement = snapshot(2, [22])
      replacement.tabs[0].title = 'qaz'
      get.mockResolvedValueOnce(replacement)
      await store.onReplaced(22, 21)
      expect(search.matchMode).toBe('contiguous')
      expect(tab.isVisible).toBe(false)
      expect(focus.focusedTabId).toBeNull()
      expect(tab.isFocused).toBe(false)
      store.onRemoved(22, { windowId: 2, isWindowClosing: true })
      expect(tab.isVisible).toBe(true)
      expect(focus.focusedItem).toBeNull()
    })

    it.each([false, true])(
      'preserves newer window focus during Sync (background tab activation: %s)',
      async (activateBackground) => {
        const store = workspace()
        store.store.focusStore = new FocusStore(store.store)
        const earlier = { ...snapshot(1, [11, 12]), focused: true }
        getAll.mockResolvedValueOnce([earlier, snapshot(2, [21])])
        ;(browser.windows.getCurrent as jest.Mock).mockResolvedValueOnce(
          earlier,
        )
        const sync = store.syncAllWindows({ revealActiveTab: true })
        await store.onFocusChanged(2)
        if (activateBackground) store.onActivated({ windowId: 1, tabId: 12 })
        await sync

        expect(store.lastFocusedWindowId).toBe(2)
        expect(store.store.focusStore.focusedTabId).toBe(21)
        expect(store.windows[0].getTabById(12).active).toBe(activateBackground)
        expect(get).not.toHaveBeenCalled()
        expect(getAll).toHaveBeenCalledTimes(1)
      },
    )

    it('falls back to tab activation after the last focused window closes', async () => {
      const store = workspace()
      await store.onFocusChanged(2)
      store.onRemoved(21, { windowId: 2, isWindowClosing: true })
      store.onActivated({ windowId: 1, tabId: 12 })
      expect(store.lastFocusedWindowId).toBe(1)
    })

    it.each(['stored', 'current'])(
      'recovers keyboard Relayout when the %s focus window closes during Sync',
      async (source) => {
        const store = workspace()
        store.store.focusStore = new FocusStore(store.store)
        await store.onFocusChanged(2)
        const closing = { ...snapshot(2, [21]), focused: source === 'current' }
        const survivors = [snapshot(1, [11, 12]), snapshot(3, [31], true)]
        getAll
          .mockResolvedValueOnce([...survivors, closing])
          .mockResolvedValueOnce(survivors)
        ;(getLastFocusedWindowId as jest.Mock).mockResolvedValueOnce(
          source === 'stored' ? 2 : null,
        )
        ;(browser.windows.getCurrent as jest.Mock).mockResolvedValueOnce(
          source === 'current' ? closing : null,
        )

        const sync = store.syncAllWindows({ revealActiveTab: true })
        store.onRemoved(21, { windowId: 2, isWindowClosing: true })
        await sync

        expect(getAll).toHaveBeenCalledTimes(2)
        expect(store.lastFocusedWindowId).toBeNull()
        store.onActivated({ windowId: 1, tabId: 12 })
        store.repackLayoutAndRevealActiveTab('keyboard')
        expect(store.lastFocusedWindowId).toBe(1)
        expect(store.store.focusStore.focusedTabId).toBe(12)
        expect(store.store.searchStore.focus).not.toHaveBeenCalled()
      },
    )

    it('preserves a pending eligible lookup when the manager popup gains focus', async () => {
      const store = workspace()
      await store.onFocusChanged(1)
      let release: () => void
      const wait = new Promise<void>((resolve) => {
        release = resolve
      })
      get
        .mockReturnValueOnce(
          wait.then(() => ({ ...snapshot(4, [41]), type: 'popup' })),
        )
        .mockResolvedValueOnce({ ...snapshot(5, [51]), type: 'popup' })
      ;(isSelfPopup as jest.Mock).mockImplementationOnce((win) => win.id === 5)
      const pending = store.onFocusChanged(4)
      await store.onFocusChanged(5)
      expect(store.lastFocusedWindowId).toBe(1)
      release()
      await pending
      expect(store.lastFocusedWindowId).toBe(4)
    })

    it('keeps the last eligible popup focus when no window gains focus during lookup', async () => {
      const store = workspace()
      await store.onFocusChanged(1)
      get.mockResolvedValueOnce({ ...snapshot(4, [41]), type: 'popup' })
      const pending = store.onFocusChanged(4)
      await store.onFocusChanged(-1)
      await pending
      expect(store.lastFocusedWindowId).toBe(4)
    })

    it('does not overwrite a newer focus event with a delayed drop snapshot', async () => {
      const store = workspace()
      store.suspend([1, 2])
      get
        .mockResolvedValueOnce({ ...snapshot(1, [11]), focused: true })
        .mockResolvedValueOnce({ ...snapshot(2, [21, 12]), focused: false })
      const pending = store.resume(drop)
      await store.onFocusChanged(2)
      await pending
      expect(store.lastFocusedWindowId).toBe(2)
    })

    it('ignores a late popup reply after another real window gains focus', async () => {
      const store = workspace()
      get.mockResolvedValueOnce({ ...snapshot(4, [41]), type: 'popup' })
      const pending = store.onFocusChanged(4)
      await store.onFocusChanged(2)
      await pending
      expect(store.lastFocusedWindowId).toBe(2)
    })

    it('stops after one failed recovery read and reports the stale snapshot', async () => {
      const store = workspace()
      getAll.mockRejectedValue(new Error('offline'))
      const pending = store.loadAllWindows()
      store.onReplaced(13, 12)
      await expect(pending).rejects.toThrow('offline')
      expect(store.hasStaleWindowSnapshot).toBe(true)
      expect(getAll).toHaveBeenCalledTimes(2)
    })

    it('uses the ID map for activation and keeps it current after a refresh', async () => {
      const store = workspace()
      const win = store.windows[0]
      const first = win.getTabById(11)
      const second = win.getTabById(12)
      const lookup = jest.spyOn(win.tabMap, 'get')
      await store.onFocusChanged(1)
      store.onActivated({ tabId: 12, windowId: 1 })
      expect(get).not.toHaveBeenCalled()
      expect(getAll).not.toHaveBeenCalled()
      expect(lookup).toHaveBeenCalledWith(11)
      expect(lookup).toHaveBeenCalledWith(12)
      expect([first.active, second.active]).toEqual([false, true])
      lookup.mockRestore()
      win.updateSnapshot(
        snapshot(1, [11, 12]) as chrome.windows.Window,
        win.tabMap,
      )
      store.onActivated({ tabId: 12, windowId: 1 })
      expect([first.active, second.active]).toEqual([false, true])
    })

    it('repairs a stale move in its own window and keeps selection and unrelated models', async () => {
      const store = workspace()
      const win = store.windows[0]
      const selected = win.tabs[1]
      const other = store.windows[1].tabs
      store.store.tabStore.selection.set(12, selected)
      get.mockResolvedValueOnce(snapshot(1, [12, 11]))
      await repair(store)
      expect(get).toHaveBeenCalledWith(1, { populate: true })
      expect(get).toHaveBeenCalledTimes(1)
      expect(getAll).not.toHaveBeenCalled()
      expect(win.tabs[0]).toBe(selected)
      expect(selected.index).toBe(0)
      expect(store.store.tabStore.selection.get(12)).toBe(selected)
      expect(store.windows[1].tabs).toBe(other)
    })

    it('retires a replaced ID without dropping the other selections', async () => {
      const store = workspace()
      const win = store.windows[0]
      const selection = store.store.tabStore.selection
      for (const tab of win.tabs) selection.set(tab.id, tab)
      const survivor = win.getTabById(12)
      get.mockResolvedValueOnce(snapshot(1, [13, 12]))
      await store.onReplaced(13, 11)
      expect(getAll).not.toHaveBeenCalled()
      expect(win.getTabById(11)).toBeNull()
      expect(win.getTabById(13)?.active).toBe(true)
      expect(selection.has(11)).toBe(false)
      expect(selection.get(12)).toBe(survivor)
    })

    it('shares a racing read and does not overwrite a newer title or activation', async () => {
      const store = workspace()
      const fresh = snapshot(1, [12, 11])
      fresh.tabs[0].title = 'New'
      get
        .mockResolvedValueOnce(snapshot(1, [11, 12]))
        .mockResolvedValueOnce(fresh)
      const first = repair(store)
      const second = repair(store)
      store.onUpdated(12, { title: 'New' }, fresh.tabs[0] as any)
      store.onActivated({ windowId: 1, tabId: 12 })
      await Promise.all([first, second])
      expect(get).toHaveBeenCalledTimes(2)
      expect(getAll).not.toHaveBeenCalled()
      expect(store.windows[0].tabs[0]).toMatchObject({
        id: 12,
        title: 'New',
        active: true,
      })
    })

    it('bounds retries if new events keep racing the scoped read', async () => {
      const store = workspace()
      const stale = snapshot(1, [11, 12])
      const current = snapshot(1, [12, 11])
      const readDuringActivation = async () => {
        store.onActivated({ windowId: 1, tabId: 12 })
        return stale
      }
      get
        .mockImplementationOnce(readDuringActivation)
        .mockImplementationOnce(readDuringActivation)
      getAll.mockResolvedValueOnce([current])
      await repair(store)
      expect(get).toHaveBeenCalledTimes(2)
      expect(getAll).toHaveBeenCalledTimes(1)
      expect(store.windows[0].tabs[0]).toMatchObject({ id: 12, active: true })
    })

    it('recovers when the source window closes during a drop', async () => {
      const store = workspace()
      const selected = store.windows[0].getTabById(12)
      store.store.tabStore.selection.set(12, selected)
      store.suspend([1, 2])
      const destination = snapshot(2, [21, 11, 12])
      get
        .mockRejectedValueOnce(new Error('Window closed'))
        .mockResolvedValueOnce(destination)
      getAll.mockResolvedValueOnce([destination])
      await store.resume(drop)
      expect(getAll).toHaveBeenCalledTimes(1)
      expect(store.windows.map((win) => win.id)).toEqual([2])
      expect(store.windows[0].getTabById(12)).toBe(selected)
      expect(selected.win).toBe(store.windows[0])
      expect(store.suspendTabEvents).toBe(false)
    })

    it('allows a newer full Sync to supersede a pending repair', async () => {
      const store = workspace()
      let finish: (win: ReturnType<typeof snapshot>) => void
      get.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      )
      const pending = repair(store)
      getAll.mockResolvedValueOnce([snapshot(1, [11, 12, 13])])
      await store.loadAllWindows()
      finish!(snapshot(1, [12, 11]))
      await pending
      expect(store.windows[0].tabs.map((tab) => tab.id)).toEqual([11, 12, 13])
      expect(getAll).toHaveBeenCalledTimes(1)
    })

    it('reconciles both sides of a drop together without touching a private window', async () => {
      const store = workspace()
      const moved = store.windows[0].getTabById(12)
      const untouched = store.windows[2].tabs
      store.store.tabStore.selection.set(12, moved)
      store.suspend([2, 1, 1])
      store.onDetached(12, { oldWindowId: 1, oldPosition: 1 })
      await store.onAttached(12, { newWindowId: 2, newPosition: 0 })
      get
        .mockResolvedValueOnce(snapshot(2, [12, 21]))
        .mockResolvedValueOnce(snapshot(1, [11]))
      await store.resume(drop)
      expect(get.mock.calls.map(([id]) => id)).toEqual([2, 1])
      expect(getAll).not.toHaveBeenCalled()
      expect(store.windows[0].getTabById(12)).toBeNull()
      expect(store.windows[1].tabs[0]).toBe(moved)
      expect(moved.win).toBe(store.windows[1])
      expect(store.store.tabStore.selection.get(12)).toBe(moved)
      expect(store.windows[2].tabs).toBe(untouched)
      expect(store.suspendTabEvents).toBe(false)
    })

    it.each([
      ['a closed window', snapshot(1, [])],
      ['a missing member', snapshot(1, [11])],
      ['another owner', snapshot(1, [11, 12, 21])],
      ['a changed privacy boundary', snapshot(1, [11, 12], true)],
      ['a duplicate ID', snapshot(1, [11, 12, 12])],
    ] as const)(
      'falls back before publishing a partial result for %s',
      async (_, invalid) => {
        const store = workspace()
        store.suspend([2, 1])
        get
          .mockResolvedValueOnce(snapshot(2, [21, 22]))
          .mockResolvedValueOnce(invalid)
        getAll.mockImplementationOnce(async () => {
          expect(store.windows[1].tabs.map((tab) => tab.id)).toEqual([21])
          return [snapshot(1, [11, 12]), snapshot(2, [21])]
        })
        await store.resume(drop)
        expect(getAll).toHaveBeenCalledTimes(1)
        expect(store.windows[0].getTabById(12).incognito).toBe(false)
      },
    )

    it('recovers globally when an unrelated window changes while handlers are suspended', async () => {
      const store = workspace()
      store.suspend([1])
      store.onActivated({ windowId: 2, tabId: 21 })
      getAll.mockResolvedValueOnce([snapshot(1, [11, 12]), snapshot(2, [21])])
      await store.resume(drop)
      expect(get).not.toHaveBeenCalled()
      expect(getAll).toHaveBeenCalledTimes(1)
    })
  })

  it.each([false, true])(
    'preserves incognito=%s when tab creation wins an in-flight window lookup',
    async (incognito) => {
      const windowStore = createWindowStore()
      let resolveWindow: (win: any) => void
      ;(browser.windows.get as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveWindow = resolve
          }),
      )
      const tab = {
        id: 70,
        windowId: 7,
        index: 0,
        groupId: -1,
        incognito,
        title: 'New window tab',
        url: 'https://example.com/new-window',
      }

      const pendingCreation = windowStore.onWindowsCreated({ id: 7 } as any)
      windowStore.onCreated(tab as any)
      const created = windowStore.getTargetWindow(7)

      expect(created.incognito).toBe(incognito)
      expect(created.tabs[0].incognito).toBe(incognito)
      expect(
        getTabMoveDestinationHint(created, [{ incognito }]),
      ).toBeUndefined()
      expect(
        getTabMoveDestinationHint(created, [{ incognito: !incognito }]),
      ).toBe('Cannot move tabs between regular and private windows')

      resolveWindow({ id: 7, incognito, type: 'normal', tabs: [tab] })
      await pendingCreation

      expect(windowStore.windows).toHaveLength(1)
      expect(windowStore.getTargetWindow(7)).toBe(created)
      expect(created.type).toBe('normal')
      expect(created.incognito).toBe(incognito)
    },
  )

  it('markLayoutDirtyIfNeeded marks only when computed layout differs', () => {
    const windowStore = createWindowStore()
    windowStore.height = 600
    setVisibleLengths(windowStore, [10, 10])
    windowStore.repackLayout('manual')

    setVisibleLengths(windowStore, [9, 9])
    expect(windowStore.markLayoutDirtyIfNeeded('group-toggle', 1)).toBe(false)
    expect(windowStore.layoutDirty).toBe(false)

    setVisibleLengths(windowStore, [3, 3])
    expect(windowStore.markLayoutDirtyIfNeeded('group-toggle', 1)).toBe(true)
    expect(windowStore.layoutDirty).toBe(true)
  })

  it('keeps rendered columns stable after dirty mark until manual repack', () => {
    const windowStore = createWindowStore()
    windowStore.height = 600
    setVisibleLengths(windowStore, [10, 10])
    windowStore.repackLayout('manual')

    setVisibleLengths(windowStore, [3, 3])
    windowStore.markLayoutDirtyIfNeeded('group-toggle', 1)

    expect(windowStore.layoutDirty).toBe(true)
    expect(windowStore.columnCount).toBe(2)
    expect(windowStore.visibleColumn).toBe(2)
    expect(windowStore.columnLayout).toEqual([[1], [2]])
    expect(windowStore.rawVisibleColumn).toBe(1)
  })

  it('repackLayout runs immediately on resize and clears dirty state', () => {
    const windowStore = createWindowStore()
    windowStore.height = 600
    setVisibleLengths(windowStore, [10, 10])
    windowStore.repackLayout('manual')

    windowStore.markLayoutDirtyIfNeeded('window-toggle', 1)
    windowStore.lastViewportHeight = 1
    windowStore.updateHeight(900)

    expect(windowStore.layoutDirty).toBe(false)
    expect(windowStore.columnCount).toBe(1)
    expect(windowStore.columnLayout).toEqual([[1, 2]])
  })

  it('uses a minimum row height when font size is very small', () => {
    const windowStore = createWindowStore()
    windowStore.height = 100
    windowStore.store.userStore.fontSize = 8
    setVisibleLengths(windowStore, [2, 2])

    windowStore.repackLayout('manual')

    expect(windowStore.columnCount).toBe(2)
    expect(windowStore.columnLayout).toEqual([[1], [2]])
  })

  it('auto-fit mode chooses columns from width and minimum tab width', () => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    windowStore.width = 960
    windowStore.store.userStore.autoFitColumns = true
    setVisibleLengths(windowStore, [4, 4, 4, 4])

    windowStore.repackLayout('manual')

    expect(windowStore.columnCount).toBe(3)
    expect(windowStore.totalContentWidth).toBeLessThanOrEqual(windowStore.width)
  })

  it('derives minimum column width from the saved font size', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.tabWidth = 28
    windowStore.store.userStore.fontSize = 28
    document.documentElement.style.fontSize = '14px'

    expect(windowStore.minColumnWidthPx).toBe(784)

    document.documentElement.style.fontSize = ''
  })

  it('auto-fit mode reduces columns when minimum tab width increases', () => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    windowStore.width = 960
    windowStore.store.userStore.autoFitColumns = true
    setVisibleLengths(windowStore, [4, 4, 4, 4])

    windowStore.repackLayout('manual')
    expect(windowStore.columnCount).toBe(3)

    windowStore.store.userStore.tabWidth = 24
    windowStore.repackLayout('manual')

    expect(windowStore.columnCount).toBe(2)
    expect(windowStore.totalContentWidth).toBeLessThanOrEqual(windowStore.width)
  })

  it('auto-fit mode repacks on width-only resize', () => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    windowStore.width = 960
    windowStore.store.userStore.autoFitColumns = true
    setVisibleLengths(windowStore, [4, 4, 4, 4])

    windowStore.repackLayout('manual')
    expect(windowStore.columnCount).toBe(3)

    windowStore.updateViewport(1000, 640)

    expect(windowStore.columnCount).toBe(2)
  })

  it('auto-fit mode keeps total content width within the viewport when widths round unevenly', () => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    windowStore.width = 1001
    windowStore.store.userStore.autoFitColumns = true
    setVisibleLengths(windowStore, [4, 4, 4, 4])

    windowStore.repackLayout('manual')

    expect(windowStore.columnCount).toBe(3)
    expect(windowStore.totalContentWidth).toBeLessThanOrEqual(1001)
  })

  it('reflows saved last-used columns when auto-fit column count changes', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.store.userStore.autoFitColumns = true
    windowStore.height = 1000
    windowStore.width = 1400
    setVisibleLengths(windowStore, [1, 1, 1, 1, 1, 1])
    windowStore.windowLastUsedColumnLayout = [
      [1, 2, 3],
      [4, 5, 6],
    ]

    const { layout, columnCount } = windowStore.computeColumnLayout(
      windowStore.visibleWindows,
    )

    expect(columnCount).toBe(5)
    expect(layout).toEqual([[1], [2], [3], [4], [5, 6]])
  })

  it('optimally balances ordered auto-fit columns with unequal heights', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.autoFitColumns = true
    windowStore.width = 1120
    setVisibleLengths(windowStore, [7, 2, 4, 5, 9, 5])

    const { layout, columnCount } =
      windowStore.computeOrderedAutoFitColumnLayout(windowStore.visibleWindows)

    expect(columnCount).toBe(4)
    expect(layout).toEqual([[1, 2], [3, 4], [5], [6]])
  })

  it('uses stable split positions when ordered auto-fit partitions tie', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.autoFitColumns = true
    windowStore.width = 1400
    setVisibleLengths(windowStore, [1, 1, 1, 1, 1, 1])

    const { layout, columnCount } =
      windowStore.computeOrderedAutoFitColumnLayout(windowStore.visibleWindows)

    expect(columnCount).toBe(5)
    expect(layout).toEqual([[1], [2], [3], [4], [5, 6]])
  })

  it('keeps last-used window order disabled by default', () => {
    const windowStore = createWindowStore()
    windowStore.height = 260
    setVisibleLengths(windowStore, [3, 3, 3])

    windowStore.repackLayout('manual')
    windowStore.windowLastUsedAt = {
      3: 10,
    }

    expect(windowStore.applyWindowLastUsedLayout('manual')).toBe(false)
    expect(windowStore.columnLayout).toEqual([[1, 2], [3]])
  })

  it('promotes last-used order through the base column packer', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.height = 260
    setVisibleLengths(windowStore, [3, 3, 3, 3, 3])
    windowStore.columnLayout = [
      [1, 2],
      [3, 4],
    ]
    windowStore.windowLastUsedAt = {
      5: 10,
    }

    const { layout } = windowStore.getLastUsedPromotedColumnLayout(
      windowStore.visibleWindows,
    )

    expect(layout).toEqual([[5, 1], [2, 3], [4]])
  })

  it('reconstructs the complete last-used window order from timestamps', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.height = 1000
    setVisibleLengths(windowStore, [1, 1, 1, 1])
    windowStore.columnLayout = [[1, 2, 3, 4]]
    windowStore.windowLastUsedAt = {
      2: 20,
      4: 10,
    }

    const { layout } = windowStore.getLastUsedPromotedColumnLayout(
      windowStore.visibleWindows,
    )

    expect(layout).toEqual([[2, 4, 1, 3]])
  })

  it('keeps the complete last-used order across auto-fit column resizing', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.store.userStore.autoFitColumns = true
    windowStore.height = 1000
    windowStore.width = 560
    setVisibleLengths(windowStore, [1, 1, 1, 1, 1, 1])
    windowStore.windowLastUsedAt = {
      6: 20,
      5: 10,
    }

    windowStore.repackLayout('settings-change')
    expect(windowStore.columnLayout).toEqual([
      [6, 5, 1],
      [2, 3, 4],
    ])

    windowStore.updateViewport(1000, 840)

    expect(windowStore.columnLayout).toEqual([
      [6, 5],
      [1, 2],
      [3, 4],
    ])
    expect(windowStore.windowLastUsedColumnLayout).toEqual([
      [6, 5],
      [1, 2],
      [3, 4],
    ])
  })

  it('restores untimestamped windows in fallback order after filtering', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.height = 1000
    setVisibleLengths(windowStore, [1, 1, 1, 1])
    windowStore.windowLastUsedAt = {
      2: 20,
      4: 10,
    }

    windowStore.repackLayout('filter-change')
    expect(windowStore.columnLayout).toEqual([[2, 4, 1, 3]])
    ;(windowStore.windows[0] as any).visibleLength = 0
    windowStore.repackLayout('filter-change')
    expect(windowStore.columnLayout).toEqual([[2, 4, 3]])
    ;(windowStore.windows[0] as any).visibleLength = 1
    windowStore.repackLayout('filter-change')
    expect(windowStore.columnLayout).toEqual([[2, 4, 1, 3]])
  })

  it('clears dirty state when applying last-used order keeps the same layout', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.height = 1000
    setVisibleLengths(windowStore, [1, 1])
    windowStore.columnLayout = [[1, 2]]
    windowStore.windowLastUsedColumnLayout = [[1, 2]]
    windowStore.windowLastUsedAt = {
      1: 20,
    }
    windowStore.layoutDirty = true
    windowStore.dirtyWindowIds.add(2)
    windowStore.windowLastUsedLayoutDirty = true

    expect(windowStore.applyWindowLastUsedLayout('manual')).toBe(true)

    expect(windowStore.layoutDirty).toBe(false)
    expect(windowStore.dirtyWindowIds.size).toBe(0)
    expect(windowStore.windowLastUsedLayoutDirty).toBe(false)
    expect(windowStore.columnLayout).toEqual([[1, 2]])
  })

  it('flushes pending last-used relayout when the UI goes to the background', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.height = 1000
    setVisibleLengths(windowStore, [1, 1, 1])
    windowStore.columnLayout = [[1, 2, 3]]
    windowStore.windowLastUsedColumnLayout = [[1, 2, 3]]
    windowStore.windowLastUsedAt = {
      3: 20,
    }
    windowStore.windowLastUsedLayoutDirty = true

    expect(windowStore.flushLayoutIfDirty('window-blur')).toBe(true)

    expect(windowStore.layoutDirty).toBe(false)
    expect(windowStore.windowLastUsedLayoutDirty).toBe(false)
    expect(windowStore.columnLayout).toEqual([[3, 1, 2]])
  })

  it('keeps last-used order when a normal dirty layout flushes in the background', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.height = 1000
    setVisibleLengths(windowStore, [1, 1, 1])
    windowStore.columnLayout = [[1, 2, 3]]
    windowStore.windowLastUsedColumnLayout = [[1, 2, 3]]
    windowStore.windowLastUsedAt = {
      3: 20,
    }
    windowStore.layoutDirty = true

    expect(windowStore.flushLayoutIfDirty('visibility-hidden')).toBe(true)

    expect(windowStore.layoutDirty).toBe(false)
    expect(windowStore.windowLastUsedLayoutDirty).toBe(false)
    expect(windowStore.columnLayout).toEqual([[3, 1, 2]])
  })

  it('clears stale last-used dirty state when there is no relayout candidate', () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    windowStore.height = 1000
    setVisibleLengths(windowStore, [1, 1])
    windowStore.columnLayout = [[1, 2]]
    windowStore.windowLastUsedLayoutDirty = true

    expect(windowStore.flushLayoutIfDirty('visibility-hidden')).toBe(false)

    expect(windowStore.layoutDirty).toBe(false)
    expect(windowStore.windowLastUsedLayoutDirty).toBe(false)
    expect(windowStore.columnLayout).toEqual([[1, 2]])
  })

  it('does not start a duplicate initial load when settings reload starts before mount', async () => {
    const windowStore = createWindowStore()
    let resolveGetAll: (windows: any[]) => void
    const getAllPromise = new Promise<any[]>((resolve) => {
      resolveGetAll = resolve
    })
    ;(browser.windows.getAll as jest.Mock).mockReturnValueOnce(getAllPromise)

    const loadPromise = windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'settings-change',
      preserveWindowOrder: false,
    })

    expect(windowStore.initialWindowLoadStarted).toBe(true)
    windowStore.didMount()
    expect(browser.windows.getAll).toHaveBeenCalledTimes(1)

    resolveGetAll!([
      {
        id: 1,
        tabs: [
          { id: 11, index: 0, windowId: 1, title: '1', url: 'about:blank' },
        ],
      },
    ])
    await loadPromise
    windowStore.willUnmount()
  })

  it('keeps selected models current through refreshes and cross-window moves, and removes closed selections', async () => {
    const windowStore = createWindowStore()
    const info = {
      id: 11,
      index: 0,
      windowId: 1,
      groupId: -1,
      title: 'Original',
      url: 'about:blank',
    }
    const first = new Window(
      { id: 1, type: 'normal', tabs: [info] },
      windowStore.store,
    )
    windowStore.windows = [first]
    const selected = first.tabs[0]
    windowStore.store.tabStore.selection.set(11, selected)
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 1, type: 'normal', tabs: [{ ...info, title: 'Updated' }] },
    ])
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(windowStore.windows[0]).toBe(first)
    expect(first.tabs[0]).toBe(selected)
    expect(selected.title).toBe('Updated')
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 2, type: 'normal', tabs: [{ ...info, windowId: 2 }] },
    ])
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(windowStore.windows[0].tabs[0]).toBe(selected)
    expect(selected.win).toBe(windowStore.windows[0])
    expect(selected.windowId).toBe(2)
    expect(windowStore.store.tabStore.selection.get(11)).toBe(selected)
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([])
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(windowStore.store.tabStore.selection.size).toBe(0)
  })

  it('preserves selected app-window tabs while the window is filtered and restores their updated models', async () => {
    const windowStore = createWindowStore()
    const info = {
      id: 11,
      index: 0,
      windowId: 1,
      groupId: -1,
      title: 'Original',
      url: 'about:blank',
    }
    const win = new Window(
      { id: 1, type: 'app', tabs: [info] },
      windowStore.store,
    )
    windowStore.windows = [win]
    const selected = win.tabs[0]
    windowStore.store.tabStore.selection.set(11, selected)
    windowStore.store.userStore.showAppWindow = false
    ;(browser.windows.getAll as jest.Mock).mockResolvedValue([
      {
        id: 1,
        type: 'app',
        tabs: [{ ...info, title: 'Updated while hidden' }],
      },
    ])
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(windowStore.windows).toHaveLength(0)
    expect(windowStore.store.tabStore.selection.get(11)).toBe(selected)
    expect(selected.title).toBe('Updated while hidden')
    windowStore.store.userStore.showAppWindow = true
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(windowStore.windows[0]).toBe(win)
    expect(win.tabs[0]).toBe(selected)
  })

  it('rebinds a stale selected model to the displayed model during a snapshot refresh', async () => {
    const windowStore = createWindowStore()
    const info = {
      id: 11,
      index: 0,
      windowId: 1,
      title: 'Tab',
      url: 'about:blank',
    }
    const previous = new Window({ id: 1, tabs: [info] }, windowStore.store)
    const current = new Window({ id: 1, tabs: [info] }, windowStore.store)
    windowStore.windows = [current]
    windowStore.store.tabStore.selection.set(11, previous.tabs[0])
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 1, tabs: [info] },
    ])
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(windowStore.store.tabStore.selection.get(11)).toBe(current.tabs[0])
  })

  it('prefers the displayed tab model over a stale selected owner from another window', async () => {
    const windowStore = createWindowStore()
    const first = {
      id: 11,
      index: 0,
      windowId: 1,
      title: 'Current',
      url: 'about:blank',
    }
    const second = { ...first, id: 12, index: 1 }
    const current = new Window(
      { id: 1, tabs: [first, second] },
      windowStore.store,
    )
    const stale = new Window(
      { id: 2, tabs: [{ ...first, windowId: 2 }] },
      windowStore.store,
    )
    const displayed = current.tabs[0]
    windowStore.windows = [current]
    // Insert the current owner first to exercise both owner-map orders.
    windowStore.store.tabStore.selection.set(12, current.tabs[1])
    windowStore.store.tabStore.selection.set(11, stale.tabs[0])
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 1, tabs: [first, second] },
    ])
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(current.tabs[0]).toBe(displayed)
    expect(windowStore.store.tabStore.selection.get(11)).toBe(displayed)
  })

  it('rebinds a selected tab after native detach/attach events without waiting for a full refresh', async () => {
    const windowStore = createWindowStore()
    const info = {
      id: 11,
      index: 0,
      windowId: 1,
      groupId: -1,
      title: 'Tab',
      url: 'about:blank',
    }
    const source = new Window({ id: 1, tabs: [info] }, windowStore.store)
    const destination = new Window(
      { id: 2, tabs: [{ ...info, id: 12, windowId: 2 }] },
      windowStore.store,
    )
    windowStore.windows = [source, destination]
    windowStore.store.tabStore.selection.set(11, source.tabs[0])
    ;(browser.tabs.get as jest.Mock).mockResolvedValueOnce({
      ...info,
      windowId: 2,
      index: 1,
    })
    windowStore.onDetached(11, { oldWindowId: 1, oldPosition: 0 })
    await windowStore.onAttached(11, { newWindowId: 2, newPosition: 1 })
    const attached = windowStore.windows
      .find((win) => win.id === 2)
      .getTabById(11)
    expect(windowStore.store.tabStore.selection.get(11)).toBe(attached)
    expect(attached.win.id).toBe(2)
    expect(windowStore.store.focusStore.reconcileFocusedItem).toHaveBeenCalled()
  })

  it('updates tab indexes on middle insertion, detach and attach without a snapshot refresh', async () => {
    const windowStore = createWindowStore()
    const makeWindow = (windowId: number, ids: number[]) =>
      new Window(
        {
          id: windowId,
          tabs: ids.map((id, index) => ({ id, index, windowId })),
        },
        windowStore.store,
      )
    const positions = (win: Window) =>
      win.tabs.map(({ id, index }) => [id, index])
    const source = makeWindow(1, [11, 13])
    const destination = makeWindow(2, [21, 22])
    windowStore.windows = [source, destination]

    windowStore.onCreated({ id: 12, windowId: 1, index: 1 } as any)
    expect(positions(source)).toEqual([
      [11, 0],
      [12, 1],
      [13, 2],
    ])

    windowStore.onDetached(12, { oldWindowId: 1, oldPosition: 1 })
    expect(positions(source)).toEqual([
      [11, 0],
      [13, 1],
    ])
    ;(browser.tabs.get as jest.Mock).mockResolvedValueOnce({
      id: 12,
      windowId: 2,
      index: 1,
    })
    await windowStore.onAttached(12, { newWindowId: 2, newPosition: 1 })
    expect(positions(destination)).toEqual([
      [21, 0],
      [12, 1],
      [22, 2],
    ])

    const moved = destination.tabs[1]
    const updateTitle = (windowId: number, title: string) =>
      windowStore.onUpdated(12, { title }, {
        id: 12,
        windowId,
        index: 1,
        title,
      } as any)
    updateTitle(2, 'Current title')
    updateTitle(1, 'Late update from the old window')
    expect(source.getTabById(12)).toBeNull()
    expect(destination.getTabById(12)).toBe(moved)
    expect(moved.title).toBe('Current title')
  })

  it('preserves omitted Safari tab positions during live and pending Sync creates', async () => {
    jest.replaceProperty(browserCapabilities, 'isSafari', true)
    const store = createWindowStore()
    const tab = (id: number, index: number) =>
      ({ id, index, windowId: 1 }) as chrome.tabs.Tab
    const snapshot = {
      id: 1,
      tabs: [tab(11, 1), tab(12, 2)],
    } as chrome.windows.Window
    const win = new Window(snapshot, store.store)
    store.windows = [win]
    const changes = new WindowSnapshotChanges()
    const positions = (tabs: { id?: number; index: number }[]) =>
      tabs.map(({ id, index }) => [id, index])

    for (const created of [tab(13, 1), tab(14, 7), tab(15, 1)]) {
      store.onCreated(created)
      changes.recordCreated(created)
    }

    const expected = [
      [15, 1],
      [13, 2],
      [11, 3],
      [12, 4],
      [14, 8],
    ]
    expect(positions(win.tabs)).toEqual(expected)
    for (let read = 0; read < 2; read++) {
      expect(positions(changes.apply([snapshot])[0].tabs)).toEqual(expected)
    }
    expect(positions(snapshot.tabs)).toEqual([
      [11, 1],
      [12, 2],
    ])

    win.onDetached(15, { oldPosition: 1 })
    const incoming = tab(16, 1)
    ;(browser.tabs.get as jest.Mock).mockResolvedValueOnce(incoming)
    expect(await win.onAttached(incoming.id, { newPosition: 1 })).toBe(true)
    expect(positions(win.tabs)).toEqual([[16, 1], ...expected.slice(1)])
  })

  it('keeps native order when a new tab arrives while an incoming tab is being read', async () => {
    const store = createWindowStore()
    const info = (id: number, index: number) => ({ id, index, windowId: 2 })
    const destination = new Window(
      { id: 2, tabs: [info(21, 0), info(22, 1)] },
      store.store,
    )
    store.windows = [destination]
    const finalTabs = [21, 11, 23, 22].map(info)
    let resolveAttach: (tab: ReturnType<typeof info>) => void
    ;(browser.tabs.get as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAttach = resolve
        }),
    )
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 2, tabs: finalTabs },
    ])

    const attached = store.onAttached(11, { newWindowId: 2, newPosition: 1 })
    store.onCreated(info(23, 2) as any)
    // The incoming tab's own index still matches its original event.
    resolveAttach(info(11, 1))
    await attached

    expect(destination.tabs.map(({ id, index }) => [id, index])).toEqual(
      finalTabs.map(({ id, index }) => [id, index]),
    )
  })

  it('does not restore an incoming tab that closed during its metadata read', async () => {
    const store = createWindowStore()
    const existing = { id: 21, index: 0, windowId: 2 }
    const incoming = { ...existing, id: 11, index: 1 }
    const snapshot = { id: 2, tabs: [existing] }
    const destination = new Window(snapshot, store.store)
    store.windows = [destination]
    ;(browser.tabs.get as jest.Mock).mockResolvedValueOnce(incoming)
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([snapshot])

    const attached = store.onAttached(11, { newWindowId: 2, newPosition: 1 })
    store.onRemoved(11, { windowId: 2, isWindowClosing: false })
    await attached

    expect(destination.tabs.map((tab) => tab.id)).toEqual([21])
  })

  it('restores native order when same-position transfers finish reading in reverse', async () => {
    const store = createWindowStore()
    const info = (id: number, index: number) => ({ id, index, windowId: 2 })
    const destination = new Window(
      { id: 2, tabs: [info(21, 0), info(22, 1)] },
      store.store,
    )
    store.windows = [destination]
    let resolveFirst: (tab: ReturnType<typeof info>) => void
    ;(browser.tabs.get as jest.Mock)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve
          }),
      )
      .mockResolvedValueOnce(info(12, 1))
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 2, tabs: [info(21, 0), info(12, 1), info(11, 2), info(22, 3)] },
    ])

    const first = store.onAttached(11, { newWindowId: 2, newPosition: 1 })
    await store.onAttached(12, { newWindowId: 2, newPosition: 1 })
    // Even an older native response matching its original event is now stale.
    resolveFirst(info(11, 1))
    await first

    expect(destination.tabs.map(({ id, index }) => [id, index])).toEqual([
      [21, 0],
      [12, 1],
      [11, 2],
      [22, 3],
    ])
  })

  it('shares an in-flight window load across arrivals in an unknown destination', async () => {
    const store = createWindowStore()
    store.windowLoadState = 'ready'
    const getAll = browser.windows.getAll as jest.Mock
    let resolveSnapshot: (windows: chrome.windows.Window[]) => void
    const tabs = [11, 12, 13].map((id, index) => ({ id, index, windowId: 2 }))
    getAll
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSnapshot = resolve
          }),
      )
      .mockResolvedValueOnce([{ id: 2, tabs }])

    const load = store.loadAllWindows({ repackPolicy: 'never' })
    await store.onAttached(tabs[0].id, { newWindowId: 2, newPosition: 0 })
    // The windows.onCreated lookup can publish the first tab before the rest arrive.
    ;(browser.windows.get as jest.Mock).mockResolvedValueOnce({
      id: 2,
      tabs: [tabs[0]],
    })
    await store.onWindowsCreated({ id: 2 } as Window)
    const getTab = browser.tabs.get as jest.Mock
    getTab.mockClear()
    for (const tab of tabs.slice(1)) {
      await store.onAttached(tab.id, { newWindowId: 2, newPosition: tab.index })
    }
    expect(getTab).not.toHaveBeenCalled()
    expect(getAll).toHaveBeenCalledTimes(1)
    resolveSnapshot([])
    await load

    expect(getAll).toHaveBeenCalledTimes(2)
    expect(store.getTargetWindow(2).tabs.map(({ id }) => id)).toEqual([
      11, 12, 13,
    ])
    expect(store.columnLayout.flat()).toContain(2)
  })

  it('leaves a newer snapshot in place when an older attach event arrives', async () => {
    const store = createWindowStore()
    const tabs = [21, 12, 11, 22].map((id, index) => ({
      id,
      index,
      windowId: 2,
    }))
    const destination = new Window({ id: 2, tabs }, store.store)
    store.windows = [destination]
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 2, tabs },
    ])

    await store.onAttached(11, { newWindowId: 2, newPosition: 1 })

    expect(destination.tabs.map((tab) => tab.id)).toEqual([21, 12, 11, 22])
  })

  it('releases cached group rows when a refreshed window no longer contains the group', async () => {
    const windowStore = createWindowStore()
    const info = {
      id: 11,
      index: 0,
      windowId: 1,
      groupId: 101,
      title: 'Tab',
      url: 'about:blank',
    }
    const win = new Window({ id: 1, tabs: [info] }, windowStore.store)
    windowStore.windows = [win]
    win.groupRowMap.set(101, {
      nodeRef: { current: document.createElement('div') },
    } as any)
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      { id: 1, tabs: [{ ...info, groupId: -1 }] },
    ])
    await windowStore.loadAllWindows({ repackPolicy: 'never' })
    expect(win.groupRowMap.size).toBe(0)
  })

  it('waits for user settings before the initial mount load', async () => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    let resolveSettingsLoad: () => void
    const settingsLoadPromise = new Promise<void>((resolve) => {
      resolveSettingsLoad = resolve
    })
    const windows = [1, 2, 3].map((windowId) => ({
      id: windowId,
      tabs: [
        {
          id: windowId * 10,
          index: 0,
          windowId,
          title: String(windowId),
          url: 'about:blank',
        },
      ],
    }))
    windowStore.store.userStore.initPromise = settingsLoadPromise
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce(windows)
    ;(browser.storage.local.get as jest.Mock).mockResolvedValueOnce({
      windowLastUsedAt: {
        3: 20,
      },
      tabHistory: [],
    })

    try {
      windowStore.didMount()
      await flush()

      expect(browser.windows.getAll).not.toHaveBeenCalled()

      windowStore.store.userStore.windowOrder = 'lastUsed'
      resolveSettingsLoad!()
      await windowStore.initialWindowLoadPromise

      expect(browser.windows.getAll).toHaveBeenCalledTimes(1)
      expect(windowStore.columnLayout).toEqual([[3, 1, 2]])
    } finally {
      windowStore.willUnmount()
    }
  })

  it('ignores an older initial load that resolves after a settings reload', async () => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    const windows = [1, 2, 3].map((windowId) => ({
      id: windowId,
      tabs: [
        {
          id: windowId * 10,
          index: 0,
          windowId,
          title: String(windowId),
          url: 'about:blank',
        },
      ],
    }))
    let resolveInitialGetAll: (windows: any[]) => void
    let resolveSettingsGetAll: (windows: any[]) => void
    const initialGetAllPromise = new Promise<any[]>((resolve) => {
      resolveInitialGetAll = resolve
    })
    const settingsGetAllPromise = new Promise<any[]>((resolve) => {
      resolveSettingsGetAll = resolve
    })
    ;(browser.windows.getAll as jest.Mock)
      .mockReturnValueOnce(initialGetAllPromise)
      .mockReturnValueOnce(settingsGetAllPromise)
    ;(browser.storage.local.get as jest.Mock).mockResolvedValue({
      windowLastUsedAt: {
        3: 20,
      },
      tabHistory: [],
    })

    const initialLoadPromise = windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'initial-load',
    })
    windowStore.store.userStore.windowOrder = 'lastUsed'
    const settingsLoadPromise = windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'settings-change',
      preserveWindowOrder: false,
    })

    resolveSettingsGetAll!(windows)
    await settingsLoadPromise
    expect(windowStore.columnLayout).toEqual([[3, 1, 2]])

    resolveInitialGetAll!(windows)
    await initialLoadPromise
    expect(windowStore.columnLayout).toEqual([[3, 1, 2]])
  })

  it.each([
    {
      scenario: 'empty saved timestamps',
      windowLastUsedAt: {},
      history: [1, 2],
      expectedOrder: [2, 1, 3],
      expectedTimestamps: undefined,
    },
    {
      scenario: 'saved timestamps for closed windows only',
      windowLastUsedAt: { 99: 20 },
      history: [3, 1, 2, 99],
      expectedOrder: [2, 1, 3],
      expectedTimestamps: {},
    },
    {
      scenario: 'a live saved timestamp that takes precedence over history',
      windowLastUsedAt: { 3: 20, 99: 30 },
      history: [3, 2, 1],
      expectedOrder: [3, 1, 2],
      expectedTimestamps: { 3: 20 },
    },
  ])(
    'applies last-used order on first load with $scenario',
    async ({
      windowLastUsedAt,
      history,
      expectedOrder,
      expectedTimestamps,
    }) => {
      const windowStore = createWindowStore()
      windowStore.height = 1000
      windowStore.store.userStore.windowOrder = 'lastUsed'
      const windows = [1, 2, 3].map((windowId) => ({
        id: windowId,
        tabs: [{ id: windowId * 10, index: 0, windowId, url: 'about:blank' }],
      }))
      jest.mocked(browser.windows.getAll).mockResolvedValueOnce(windows)
      jest.mocked(browser.storage.local.get).mockResolvedValueOnce({
        windowLastUsedAt,
        tabHistory: history.map((windowId) => ({
          tabId: windowId * 10,
          windowId,
        })),
      })
      const save = jest.mocked(browser.runtime.sendMessage).mockClear()

      await windowStore.loadAllWindows()

      expect(windowStore.columnLayout).toEqual([expectedOrder])
      expect(save.mock.calls).toEqual(
        expectedTimestamps === undefined
          ? []
          : [
              [
                {
                  action: actions.saveWindowLastUsed,
                  timestamps: expectedTimestamps,
                  incognito: false,
                  prune: true,
                },
              ],
            ],
      )
    },
  )

  it('reorders windows on Sync after delayed tab history is saved', async () => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    windowStore.store.userStore.windowOrder = 'lastUsed'
    const windows = [1, 2].map((windowId) => ({
      id: windowId,
      tabs: [{ id: windowId * 10, index: 0, windowId, url: 'about:blank' }],
    }))
    jest.mocked(browser.windows.getAll).mockResolvedValue(windows)
    const earlierUse = { tabId: 20, windowId: 2 }
    const latestUse = { tabId: 10, windowId: 1 }
    const readStorage = jest.mocked(browser.storage.local.get)
    readStorage.mockResolvedValueOnce({
      windowLastUsedAt: { 99: 20 },
      tabHistory: [earlierUse],
    })
    const save = jest.mocked(browser.runtime.sendMessage).mockClear()

    await windowStore.loadAllWindows()
    expect(windowStore.columnLayout).toEqual([[2, 1]])

    readStorage.mockResolvedValueOnce({
      windowLastUsedAt: {},
      tabHistory: [earlierUse, latestUse],
    })
    await windowStore.syncAllWindows()

    expect(windowStore.columnLayout).toEqual([[1, 2]])
    expect(save.mock.calls).toEqual([
      [
        {
          action: actions.saveWindowLastUsed,
          timestamps: {},
          incognito: false,
          prune: true,
        },
      ],
    ])
  })

  it.each([
    {
      name: 'shows a newer background focus on the first Sync',
      focusTimestampOffset: 1,
      expectedOrder: [1, 2],
    },
    {
      name: 'keeps a newer local activation on Sync before storage catches up',
      focusTimestampOffset: -1,
      expectedOrder: [2, 1],
    },
  ])('$name', async ({ focusTimestampOffset, expectedOrder }) => {
    const windowStore = createWindowStore()
    windowStore.height = 1000
    windowStore.store.userStore.windowOrder = 'lastUsed'
    const windows = [1, 2].map((windowId) => ({
      id: windowId,
      tabs: [{ id: windowId * 10, index: 0, windowId, url: 'about:blank' }],
    }))
    jest.mocked(browser.windows.getAll).mockResolvedValue(windows)
    const readStorage = jest.mocked(browser.storage.local.get)
    const savedUsage = { 2: 20 }
    readStorage.mockResolvedValueOnce({ windowLastUsedAt: savedUsage })
    await windowStore.loadAllWindows()
    expect(windowStore.columnLayout).toEqual([[2, 1]])

    windowStore.onActivated({ tabId: 20, windowId: 2 })
    const activationTimestamp = windowStore.windowLastUsedAt[2]
    expect(activationTimestamp).toBeGreaterThan(savedUsage[2])
    readStorage.mockResolvedValueOnce({
      windowLastUsedAt: savedUsage,
      windowLastFocusedAt: { 1: activationTimestamp + focusTimestampOffset },
    })

    await windowStore.syncAllWindows()

    expect(windowStore.columnLayout).toEqual([expectedOrder])
    expect(windowStore.windowLastUsedAt).toEqual({ 2: activationTimestamp })
  })

  it('keeps history order after reopening with one recorded window', async () => {
    const windows = [1, 2, 3].map((windowId) => ({
      id: windowId,
      tabs: [{ id: windowId * 10, index: 0, windowId, url: 'about:blank' }],
    }))
    const history = [
      { tabId: 10, windowId: 1 },
      { tabId: 30, windowId: 3 },
    ]
    const readStorage = jest.mocked(browser.storage.local.get)
    const save = jest.mocked(browser.runtime.sendMessage).mockClear()
    const firstPopup = createWindowStore()
    firstPopup.height = 1000
    firstPopup.store.userStore.windowOrder = 'lastUsed'
    jest.mocked(browser.windows.getAll).mockResolvedValueOnce(windows)
    readStorage.mockResolvedValueOnce({
      windowLastUsedAt: {},
      tabHistory: history,
    })

    await firstPopup.loadAllWindows()
    expect(firstPopup.columnLayout).toEqual([[3, 1, 2]])

    const activation = { tabId: 20, windowId: 2 }
    firstPopup.onActivated(activation)
    expect(save.mock.calls).toEqual([
      [
        {
          action: actions.saveWindowLastUsed,
          timestamps: { 2: expect.any(Number) },
          incognito: false,
          prune: false,
        },
      ],
    ])

    const reopenedPopup = createWindowStore()
    reopenedPopup.height = 1000
    reopenedPopup.store.userStore.windowOrder = 'lastUsed'
    jest.mocked(browser.windows.getAll).mockResolvedValue(windows)
    readStorage.mockResolvedValue({
      windowLastUsedAt: save.mock.lastCall?.[0].timestamps,
      tabHistory: [...history, activation],
    })

    await reopenedPopup.refreshAndFlushLayoutForForeground('window-focus')
    expect(reopenedPopup.columnLayout).toEqual([[2, 3, 1]])

    await reopenedPopup.syncAllWindows()
    expect(reopenedPopup.columnLayout).toEqual([[2, 3, 1]])
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('opens on the most recently focused window after a background window switch', async () => {
    const reopenedPopup = createWindowStore()
    reopenedPopup.height = 1000
    reopenedPopup.store.userStore.windowOrder = 'lastUsed'
    const windows = [1, 2, 3].map((windowId) => ({
      id: windowId,
      tabs: [{ id: windowId * 10, index: 0, windowId, url: 'about:blank' }],
    }))
    jest.mocked(browser.windows.getAll).mockResolvedValueOnce(windows)
    jest.mocked(browser.storage.local.get).mockResolvedValueOnce({
      windowLastUsedAt: { 2: 20 },
      windowLastFocusedAt: { 1: 30, 3: 25, 2: 10, 99: 40 },
      tabHistory: [1, 2, 3].map((windowId) => ({
        tabId: windowId * 10,
        windowId,
      })),
    })
    const save = jest.mocked(browser.runtime.sendMessage).mockClear()

    await reopenedPopup.refreshAndFlushLayoutForForeground('window-focus')

    expect(reopenedPopup.columnLayout).toEqual([[1, 3, 2]])
    expect(reopenedPopup.windowLastUsedAt).toEqual({ 2: 20 })
    expect(save).not.toHaveBeenCalled()
  })

  it('renders only nearby columns for the horizontal viewport', () => {
    const windowStore = createWindowStore()
    windowStore.height = 200
    windowStore.width = 320
    setVisibleLengths(windowStore, [4, 4, 4, 4])

    windowStore.repackLayout('manual')
    windowStore.updateScroll(0, 0)
    expect(
      windowStore.renderedColumnLayouts.map((column) => column.columnIndex),
    ).toEqual([0, 1, 2])

    windowStore.updateScroll(0, 640)
    expect(
      windowStore.renderedColumnLayouts.map((column) => column.columnIndex),
    ).toEqual([1, 2, 3])
  })

  it('keeps only the drag origin column pinned outside the horizontal viewport', () => {
    const windowStore = createWindowStore()
    windowStore.height = 200
    windowStore.width = 320
    setVisibleLengths(windowStore, [4, 4, 4, 4])
    windowStore.store.dragStore = {
      dragging: true,
      dragOriginWindowId: 1,
    }

    windowStore.repackLayout('manual')
    windowStore.updateScroll(0, 960)

    expect(
      windowStore.renderedColumnLayouts.map((column) => column.columnIndex),
    ).toEqual([0, 2, 3])
  })

  it('calculates visible row ranges for oversized windows', () => {
    const windowStore = createWindowStore()
    const win = new Window(
      {
        id: 1,
        tabs: Array.from({ length: 20 }, (_, index) => ({
          id: index + 1,
          index,
          windowId: 1,
          title: `Tab ${index + 1}`,
          url: `https://example.com/${index + 1}`,
          groupId: -1,
        })),
      },
      windowStore.store as any,
    )
    windowStore.height = 200
    windowStore.width = 320
    windowStore.scrollTop = 400
    windowStore.windows = [win]

    windowStore.repackLayout('manual')

    expect(windowStore.getVisibleRowRange(win)).toEqual({
      start: 4,
      end: 18,
    })
  })

  it('keeps the drag origin row range virtualized like the destination', () => {
    const windowStore = createWindowStore()
    const makeWindow = (windowId: number) =>
      new Window(
        {
          id: windowId,
          tabs: Array.from({ length: 20 }, (_, index) => ({
            id: windowId * 100 + index,
            index,
            windowId,
            title: `Tab ${windowId}-${index}`,
            url: `https://example.com/${windowId}/${index}`,
            groupId: -1,
          })),
        },
        windowStore.store as any,
      )
    const sourceWindow = makeWindow(1)
    const targetWindow = makeWindow(2)
    windowStore.height = 200
    windowStore.width = 320
    windowStore.scrollTop = 400
    windowStore.windows = [sourceWindow, targetWindow]
    windowStore.store.dragStore = {
      dragging: true,
      dragOriginWindowId: sourceWindow.id,
    }
    windowStore.repackLayout('manual')

    expect(windowStore.getVisibleRowRange(sourceWindow)).toEqual({
      start: 4,
      end: 18,
    })
    expect(windowStore.getVisibleRowRange(targetWindow)).toEqual({
      start: 4,
      end: 18,
    })
  })

  it('clearWindow keeps an empty sole-window column dirty until relayout', () => {
    const windowStore = createWindowStore()
    windowStore.height = 350
    setVisibleLengths(windowStore, [4, 4, 4])
    windowStore.repackLayout('manual')

    const removedWindow = windowStore.windows.find((win) => win.id === 3)!
    Object.defineProperty(removedWindow, 'visibleLength', {
      configurable: true,
      get: () => (removedWindow.tabs.length ? 4 : 0),
    })
    removedWindow.tabs = [] as any
    const result = windowStore.clearWindow()

    expect(result.repacked).toBe(false)
    expect(windowStore.layoutDirty).toBe(true)
    expect(windowStore.columnLayout).toEqual([[1, 2], [3]])
  })

  it('clearWindow only marks dirty when removed window shares a rendered column', () => {
    const windowStore = createWindowStore()
    windowStore.height = 350
    setVisibleLengths(windowStore, [4, 4, 4])
    windowStore.repackLayout('manual')

    windowStore.windows.find((win) => win.id === 2)!.tabs = [] as any
    const result = windowStore.clearWindow()

    expect(result.repacked).toBe(false)
    expect(windowStore.layoutDirty).toBe(true)
    expect(windowStore.columnLayout).toEqual([[1, 2], [3]])
  })

  it('loadAllWindows with repackPolicy never marks dirty but does not repack', async () => {
    const windowStore = createWindowStore()
    windowStore.height = 600
    windowStore.windows = [1, 2].map(
      (windowId) =>
        new Window(
          {
            id: windowId,
            tabs: Array.from({ length: 8 }, (_, index) => ({
              id: windowId * 10 + index + 1,
              index,
              windowId,
              title: String(windowId),
              url: 'about:blank',
            })),
          },
          windowStore.store,
        ),
    )
    windowStore.repackLayout('manual')
    const columnLayoutBefore = windowStore.columnLayout.map((column) =>
      column.slice(),
    )
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        tabs: [
          { id: 11, index: 0, windowId: 1, title: '1', url: 'about:blank' },
        ],
      },
      {
        id: 2,
        tabs: [
          { id: 21, index: 0, windowId: 2, title: '2', url: 'about:blank' },
        ],
      },
    ])

    await windowStore.loadAllWindows({
      repackPolicy: 'never',
      reason: 'window-focus',
    })

    expect(windowStore.columnLayout).toEqual(columnLayoutBefore)
    expect(windowStore.layoutDirty).toBe(true)
  })

  it('prefers the current normal window over stale persisted focus during foreground refresh', async () => {
    const windowStore = createWindowStore()
    ;(getLastFocusedWindowId as jest.Mock).mockResolvedValueOnce(1)
    ;(browser.windows.getCurrent as jest.Mock).mockResolvedValueOnce({
      id: 2,
      focused: true,
      type: 'normal',
      tabs: [
        {
          id: 21,
          active: true,
          index: 0,
          windowId: 2,
          title: 'Extension',
          url: 'chrome-extension://example/popup.html?not_popup=1',
        },
      ],
    })
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        type: 'normal',
        tabs: [
          { id: 11, index: 0, windowId: 1, title: '1', url: 'about:blank' },
        ],
      },
      {
        id: 2,
        type: 'normal',
        tabs: [
          {
            id: 21,
            active: true,
            index: 0,
            windowId: 2,
            title: 'Extension',
            url: 'chrome-extension://example/popup.html?not_popup=1',
          },
        ],
      },
    ])

    await windowStore.loadAllWindows({
      repackPolicy: 'never',
      reason: 'window-focus',
    })

    expect(windowStore.lastFocusedWindowId).toBe(2)
  })

  it('sync keeps existing window order when browser data has same windows', async () => {
    const windowStore = createWindowStore()
    windowStore.windowLoadState = 'ready'
    windowStore.windows = [3, 1, 2].map(
      (windowId) =>
        new Window(
          {
            id: windowId,
            tabs: [
              {
                id: windowId * 10 + 1,
                index: 0,
                windowId,
                title: String(windowId),
                url: 'about:blank',
              },
            ],
          },
          windowStore.store,
        ),
    )
    const windowsBefore = windowStore.windows.slice()
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        tabs: [
          { id: 11, index: 0, windowId: 1, title: '1', url: 'about:blank' },
        ],
      },
      {
        id: 2,
        tabs: [
          { id: 21, index: 0, windowId: 2, title: '2', url: 'about:blank' },
        ],
      },
      {
        id: 3,
        tabs: [
          { id: 31, index: 0, windowId: 3, title: '3', url: 'about:blank' },
        ],
      },
    ])

    await windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'sync',
    })

    expect(windowStore.windows.map((win) => win.id)).toEqual([3, 1, 2])
    windowStore.windows.forEach((win, index) => {
      expect(win).toBe(windowsBefore[index])
    })
  })

  it('queues focused-item reveal only on the initial load', async () => {
    const windowStore = createWindowStore()
    const setDefaultFocusedTabWithOptions = jest.fn(() => true)
    ;(windowStore.store as any).focusStore = {
      setDefaultFocusedTabWithOptions,
      revealItem: jest.fn(),
      focusedItem: { id: 11 },
      containerRef: { current: null },
    }
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        tabs: [
          { id: 11, index: 0, windowId: 1, title: '1', url: 'about:blank' },
        ],
      },
    ])

    await windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'initial-load',
    })

    expect(setDefaultFocusedTabWithOptions).toHaveBeenCalledWith({
      reveal: false,
      fallbackWhenActiveHidden: false,
    })
    expect(windowStore.pendingFocusedItemReveal).toBe(true)
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        tabs: [
          { id: 11, index: 0, windowId: 1, title: '1', url: 'about:blank' },
        ],
      },
    ])

    await windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'sync',
    })

    expect(setDefaultFocusedTabWithOptions).toHaveBeenCalledTimes(1)
  })

  it('flushes the pending focused-item reveal after the live container is ready', async () => {
    const windowStore = createWindowStore()
    const focusedItem = { id: 11 }
    const revealItem = jest.fn()
    ;(windowStore.store as any).focusStore = {
      setDefaultFocusedTabWithOptions: jest.fn(() => true),
      revealItem,
      focusedItem,
      containerRef: { current: null },
    }
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        tabs: [
          { id: 11, index: 0, windowId: 1, title: '1', url: 'about:blank' },
        ],
      },
    ])

    await windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'initial-load',
    })

    windowStore.getItemLayout = jest.fn(() => ({
      columnIndex: 0,
      left: 0,
      right: 320,
      top: 400,
      bottom: 440,
      windowId: 1,
    })) as any

    expect(windowStore.flushPendingFocusedItemReveal()).toBe(false)
    ;(windowStore.store as any).focusStore.containerRef.current =
      document.createElement('div')

    expect(windowStore.flushPendingFocusedItemReveal()).toBe(true)
    expect(revealItem).toHaveBeenCalledWith(focusedItem)
    expect(windowStore.pendingFocusedItemReveal).toBe(false)
  })

  it('keeps the workspace unavailable after a failed sync until a snapshot succeeds', async () => {
    const windowStore = createWindowStore()
    const getAll = browser.windows.getAll as jest.Mock
    getAll.mockResolvedValueOnce([])
    await windowStore.loadAllWindows()

    getAll.mockRejectedValueOnce(new Error('Window read failed'))
    const failedSync = windowStore.syncAllWindows()
    expect(windowStore.windowLoadState).toBe('loading')
    await expect(failedSync).rejects.toThrow('Window read failed')
    expect(windowStore.windowLoadState).toBe('failed')
    expect(windowStore.initialLoading).toBe(true)
    expect(windowStore.hasStaleWindowSnapshot).toBe(true)

    getAll.mockResolvedValueOnce([])
    const retry = windowStore.syncAllWindows()
    expect(windowStore.hasStaleWindowSnapshot).toBe(true)
    await retry
    expect(windowStore.windowLoadState).toBe('ready')
    expect(windowStore.initialLoading).toBe(false)
    expect(windowStore.hasStaleWindowSnapshot).toBe(false)
  })

  it('applies creates and updates during a single Sync read without repeating tabs already in the snapshot', async () => {
    const windowStore = createWindowStore()
    const getAll = browser.windows.getAll as jest.Mock
    const tab = (id: number, index: number) => ({
      id,
      index,
      windowId: 1,
      title: String(id),
      url: 'about:blank',
      active: id === 11,
    })
    const original = tab(11, 0)
    const last = tab(12, 1)
    getAll.mockResolvedValueOnce([{ id: 1, tabs: [original, last] }])
    await windowStore.loadAllWindows()
    getAll.mockClear()

    let finishRead: () => void
    const early = tab(13, 1)
    getAll.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = () =>
            resolve([{ id: 1, tabs: [original, early, { ...last, index: 2 }] }])
        }),
    )
    // Resume also consumes native events while regular handlers are suspended.
    windowStore.suspend()
    const sync = windowStore.resume()
    windowStore.onCreated(early as chrome.tabs.Tab)
    const late = tab(14, 1)
    windowStore.onCreated(late as chrome.tabs.Tab)
    windowStore.onCreated(late as chrome.tabs.Tab)
    const url = 'https://example.com/new'
    windowStore.onUpdated(late.id, { url }, { ...late, url } as any)
    windowStore.onUpdated(late.id, { title: 'new title' }, {
      ...late,
      url,
      title: 'new title',
    } as any)
    windowStore.onActivated({ tabId: late.id, windowId: 1 })
    finishRead!()
    await sync

    expect(getAll).toHaveBeenCalledTimes(1)
    // A delayed notification for a tab already in the snapshot must be idempotent.
    windowStore.onCreated(last as chrome.tabs.Tab)
    const tabs = windowStore.getTargetWindow(1).tabs
    expect(tabs.map((t) => [t.id, t.index, t.active])).toEqual([
      [11, 0, false],
      [14, 1, true],
      [13, 2, false],
      [12, 3, false],
    ])
    expect(tabs[1]).toMatchObject({ title: 'new title', url })
  })

  it('rereads native window metadata when a create belongs to a window outside the snapshot', async () => {
    const windowStore = createWindowStore()
    const getAll = browser.windows.getAll as jest.Mock
    getAll.mockResolvedValueOnce([])
    await windowStore.loadAllWindows()
    getAll.mockClear()
    let finishRead: () => void
    getAll.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = () => resolve([])
        }),
    )
    const created = { id: 31, index: 0, windowId: 3, url: 'about:blank' }
    getAll.mockResolvedValueOnce([{ id: 3, type: 'popup', tabs: [created] }])
    const sync = windowStore.syncAllWindows()
    windowStore.onCreated(created as chrome.tabs.Tab)
    finishRead!()
    await sync

    expect(getAll).toHaveBeenCalledTimes(2)
    expect(windowStore.getTargetWindow(3).type).toBe('popup')
    expect(windowStore.getTargetWindow(3).tabs.map((t) => t.id)).toEqual([31])
  })

  it.each([
    ['Invoice', false],
    ['Untitled tab', false],
    ['Untitled tab', true],
  ] as const)(
    'keeps the Safari title %s and its availability together during Sync (unavailable=%s)',
    async (title, titleUnavailable) => {
      jest.replaceProperty(browserCapabilities, 'isSafari', true)
      const windowStore = createWindowStore()
      const stale = {
        id: 11,
        index: 0,
        windowId: 1,
        url: 'about:blank',
        title: 'Untitled tab',
        titleUnavailable: !titleUnavailable,
      }
      const getAll = browser.windows.getAll as jest.Mock
      getAll.mockResolvedValue([{ id: 1, tabs: [stale] }])
      await windowStore.loadAllWindows()
      const sync = windowStore.syncAllWindows()
      // Safari reports the current title on the full tab even if the changed
      // fields only mention its URL.
      const url = 'https://example.com/invoice'
      windowStore.onUpdated(stale.id, { url }, {
        ...stale,
        url,
        title,
        titleUnavailable,
      } as any)
      await sync
      expect(windowStore.getTargetWindow(1).getTabById(stale.id)).toMatchObject(
        { url, title, titleUnavailable },
      )
    },
  )

  it('coalesces closes during Sync and discards a reread that overlaps another close', async () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    const tabs = [11, 12, 13, 14].map((id, index) => ({
      id,
      index,
      windowId: 1,
      url: 'about:blank',
      active: index === 0,
    }))
    const getAll = browser.windows.getAll as jest.Mock
    getAll.mockResolvedValue([{ id: 1, tabs }])
    await windowStore.loadAllWindows()
    getAll.mockClear()
    let finishHistoryRead: () => void
    ;(browser.storage.local.get as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        finishHistoryRead = () => resolve({})
      }),
    )
    const sync = windowStore.syncAllWindows()
    await flush()
    windowStore.onRemoved(11, { windowId: 1, isWindowClosing: false })
    windowStore.onRemoved(12, { windowId: 1, isWindowClosing: false })
    let finishReread: () => void
    getAll.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishReread = () => resolve([{ id: 1, tabs: tabs.slice(2) }])
        }),
    )
    finishHistoryRead!()
    await flush()
    expect(getAll).toHaveBeenCalledTimes(2)
    windowStore.onRemoved(13, { windowId: 1, isWindowClosing: false })
    getAll.mockResolvedValue([
      { id: 1, tabs: [{ ...tabs[3], active: true, index: 0 }] },
    ])
    finishReread!()
    await sync

    expect(getAll).toHaveBeenCalledTimes(3)
    expect(
      windowStore.tabs.map(({ id, index, active }) => ({ id, index, active })),
    ).toEqual([{ id: 14, index: 0, active: true }])
    expect(windowStore.windowLoadState).toBe('ready')
  })

  it('queues active-tab reveal after sync before the DOM target mounts', async () => {
    const windowStore = createWindowStore()
    windowStore.hasAppliedInitialDefaultFocus = true
    windowStore.windowLoadState = 'ready'
    const focus = jest.fn(() => false)
    ;(windowStore.store as any).focusStore.focus = focus
    ;(getLastFocusedWindowId as jest.Mock).mockResolvedValueOnce(1)
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        tabs: [
          {
            id: 11,
            active: true,
            index: 0,
            windowId: 1,
            title: '1',
            url: 'about:blank',
          },
        ],
      },
    ])

    await windowStore.syncAllWindows({
      revealActiveTab: true,
      origin: 'keyboard',
    })

    expect(focus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 11 }),
      expect.objectContaining({
        origin: 'keyboard',
        moveDomFocus: true,
        reveal: false,
      }),
    )
    expect(windowStore.pendingFocusedItemReveal).toBe(true)
  })

  it('keeps mouse relayout from revealing an offscreen active tab', () => {
    const windowStore = createWindowStore()
    const focus = jest.fn(() => true)
    ;(windowStore.store as any).focusStore.focus = focus
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 11,
            active: true,
            index: 0,
            windowId: 1,
            title: 'Window 1',
            url: 'https://example.com/1',
            groupId: -1,
          },
        ],
      },
      windowStore.store as any,
    )
    windowStore.windows = [win]
    windowStore.lastFocusedWindowId = 1

    const focused = windowStore.repackLayoutAndRevealActiveTab('mouse')

    expect(focused).toBe(false)
    expect(focus).not.toHaveBeenCalled()
    expect(windowStore.pendingManualRelayoutScrollLeft).toBe(0)
  })

  it('anchors a surviving window when mouse relayout removes an earlier empty column', () => {
    const windowStore = createWindowStore()
    setVisibleLengths(windowStore, [1, 1])
    windowStore.height = windowStore.rowHeight
    windowStore.width = 280
    windowStore.columnLayout = [[1], [], [2]]
    windowStore.columnCount = 3
    windowStore.layoutDirty = true
    windowStore.scrollLeft = 560

    windowStore.repackLayoutAndRevealActiveTab('mouse')

    expect(windowStore.columnLayout).toEqual([[1], [2]])
    expect(windowStore.pendingManualRelayoutScrollLeft).toBe(280)
    const container = document.createElement('div')
    Object.defineProperties(container, {
      clientWidth: { value: 280 },
      scrollWidth: { value: 560 },
    })
    windowStore.flushPendingManualRelayoutScroll(container)
    expect(container.scrollLeft).toBe(280)
    expect(windowStore.pendingManualRelayoutScrollLeft).toBeNull()
  })

  it('anchors the visible window when mouse relayout splits a vertically scrolled column', () => {
    const windowStore = createWindowStore()
    setVisibleLengths(windowStore, [3, 3, 3, 15])
    windowStore.height = 7 * windowStore.rowHeight
    windowStore.width = 280
    windowStore.columnLayout = [[1], [], [2, 3], [4]]
    windowStore.columnCount = 4
    windowStore.layoutDirty = true
    windowStore.scrollTop = 4 * windowStore.rowHeight
    windowStore.scrollLeft = 560

    windowStore.repackLayoutAndRevealActiveTab('mouse')

    expect(windowStore.columnLayout).toEqual([[1, 2], [3], [4]])
    expect(windowStore.pendingManualRelayoutScrollLeft).toBe(280)
  })

  it('repackLayoutAndRevealActiveTab returns keyboard focus to search when no active tab survives', () => {
    const windowStore = createWindowStore()
    const searchFocus = (windowStore.store as any).searchStore.focus

    const focused = windowStore.repackLayoutAndRevealActiveTab('keyboard')

    expect(focused).toBe(false)
    expect((windowStore.store as any).focusStore.defocus).toHaveBeenCalledTimes(
      1,
    )
    expect(searchFocus).toHaveBeenCalledTimes(1)
  })

  it('defers keyboard fallback while an active tab is waiting to mount', () => {
    const windowStore = createWindowStore()
    const focus = jest.fn((item) => {
      item.setFocusState({ focused: true, origin: 'keyboard' })
      return false
    })
    ;(windowStore.store as any).focusStore.focus = focus
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 11,
            active: true,
            index: 0,
            windowId: 1,
            title: 'Window 1',
            url: 'https://example.com/1',
            groupId: -1,
          },
        ],
      },
      windowStore.store as any,
    )
    windowStore.windows = [win]
    windowStore.lastFocusedWindowId = 1
    const searchFocus = (windowStore.store as any).searchStore.focus

    const focused = windowStore.repackLayoutAndRevealActiveTab('keyboard')

    expect(focused).toBe(true)
    expect(focus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 11 }),
      expect.objectContaining({
        origin: 'keyboard',
        reveal: true,
      }),
    )
    expect(windowStore.pendingKeyboardFocusVerification).toBe(win.tabs[0])
    expect(windowStore.flushPendingKeyboardFocusVerification()).toBe(false)
    expect((windowStore.store as any).focusStore.defocus).not.toHaveBeenCalled()
    expect(searchFocus).not.toHaveBeenCalled()

    expect(windowStore.fallbackPendingKeyboardFocusVerification()).toBe(true)
    expect((windowStore.store as any).focusStore.defocus).toHaveBeenCalledTimes(
      1,
    )
    expect(searchFocus).toHaveBeenCalledTimes(1)
  })

  it('accepts delayed keyboard focus after the active tab mounts', () => {
    const windowStore = createWindowStore()
    const focus = jest.fn((item) => {
      item.setFocusState({ focused: true, origin: 'keyboard' })
      return false
    })
    ;(windowStore.store as any).focusStore.focus = focus
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 11,
            active: true,
            index: 0,
            windowId: 1,
            title: 'Window 1',
            url: 'https://example.com/1',
            groupId: -1,
          },
        ],
      },
      windowStore.store as any,
    )
    windowStore.windows = [win]
    windowStore.lastFocusedWindowId = 1
    const tabNode = document.createElement('div')
    tabNode.tabIndex = -1
    document.body.appendChild(tabNode)

    expect(windowStore.repackLayoutAndRevealActiveTab('keyboard')).toBe(true)
    expect(windowStore.flushPendingKeyboardFocusVerification()).toBe(false)

    win.tabs[0].setNodeRef({ current: tabNode })
    tabNode.focus()

    expect(windowStore.flushPendingKeyboardFocusVerification()).toBe(true)
    expect(windowStore.pendingKeyboardFocusVerification).toBeNull()
    expect((windowStore.store as any).searchStore.focus).not.toHaveBeenCalled()
    tabNode.remove()
  })

  it('suppresses duplicate lifecycle triggers in the same family', () => {
    const windowStore = createWindowStore()
    expect(windowStore.shouldSuppressLifecycleTrigger('foreground')).toBe(false)
    expect(windowStore.shouldSuppressLifecycleTrigger('foreground')).toBe(true)
    expect(windowStore.shouldSuppressLifecycleTrigger('background')).toBe(false)
    expect(windowStore.shouldSuppressLifecycleTrigger('background')).toBe(true)
  })

  it('derives duplicate helpers from cached duplicate families', () => {
    const windowStore = createWindowStore()
    const alphaA = { id: 11, fingerPrint: 'alpha' }
    const alphaB = { id: 12, fingerPrint: 'alpha' }
    const betaA = { id: 21, fingerPrint: 'beta' }
    const betaB = { id: 22, fingerPrint: 'beta' }
    const betaC = { id: 23, fingerPrint: 'beta' }
    const gamma = { id: 31, fingerPrint: 'gamma' }

    windowStore.windows = [
      {
        id: 1,
        hide: false,
        tabs: [alphaA, alphaB, betaA, betaB, betaC, gamma],
        visibleLength: 8,
      },
    ] as any

    expect(windowStore.tabFingerprintMap).toEqual({
      alpha: 2,
      beta: 3,
      gamma: 1,
    })
    expect(windowStore.duplicatedTabs.map((tab) => tab.id)).toEqual([
      11, 12, 21, 22, 23,
    ])
    expect(windowStore.getDuplicateTabsToRemove().map((tab) => tab.id)).toEqual(
      [12, 22, 23],
    )
    expect(
      windowStore
        .getDuplicateTabsToRemove([betaB, betaC] as any)
        .map((tab) => tab.id),
    ).toEqual([23])
  })

  it('rechecks browser URLs and preserves the requested scope and keeper during duplicate cleanup', async () => {
    const windowStore = createWindowStore()
    const url = 'https://example.com/board#draft'
    const changedUrl = 'https://example.com/board#sent'
    const tabs = [11, 12, 13, 14, 15, 16].map((id, index) => ({
      id,
      index,
      groupId: 7,
      windowId: 1,
      url,
    }))
    const win = new Window({ id: 1, tabs }, windowStore.store)
    windowStore.windows = [win]
    const [navigated, firstCopy, secondCopy, outsideGroup] = win.tabs
    const query = browser.tabs.query as jest.Mock
    const current = [
      { ...tabs[0], url: changedUrl },
      tabs[1],
      tabs[2],
      { ...tabs[3], groupId: 8 },
      { ...tabs[4], pendingUrl: changedUrl },
      { ...tabs[5], url: '' },
    ]
    const closeTabs = jest.fn()
    windowStore.store.tabStore.closeTabs = closeTabs

    query.mockResolvedValueOnce(current)
    await windowStore.cleanDuplicatedTabs()
    expect(closeTabs).toHaveBeenCalledWith([secondCopy, outsideGroup])

    closeTabs.mockClear()
    query.mockResolvedValueOnce(current.filter((tab) => tab.groupId === 7))
    await windowStore.cleanDuplicateTabs(win.tabs, 7)
    expect(query).toHaveBeenLastCalledWith({ groupId: 7 })
    expect(closeTabs).toHaveBeenCalledWith([secondCopy])

    closeTabs.mockClear()
    query.mockResolvedValueOnce(current)
    await secondCopy.closeDuplicatedTab()
    expect(closeTabs).toHaveBeenCalledWith([firstCopy, outsideGroup])

    closeTabs.mockClear()
    query.mockResolvedValueOnce(current)
    await navigated.closeDuplicatedTab()
    expect(closeTabs).not.toHaveBeenCalled()

    query.mockRejectedValueOnce(new Error('Tab read failed'))
    await windowStore.cleanDuplicatedTabs()
    expect(closeTabs).not.toHaveBeenCalled()
    expect(windowStore.store.shortcutStore.showMoveHint).toHaveBeenCalledWith(
      'Couldn’t refresh your tabs. Please try again.',
    )
  })

  it('marks and closes copies only within the same browsing mode', async () => {
    const windowStore = createWindowStore()
    const url = 'https://example.com/private-example'
    const regular = { id: 11, windowId: 1, index: 0, url }
    const privateTabs = [21, 22].map((id, index) => ({
      id,
      windowId: 2,
      index,
      url,
      incognito: true,
    }))
    const normalWindow = new Window(
      { id: 1, tabs: [regular] },
      windowStore.store,
    )
    const privateWindow = new Window(
      { id: 2, incognito: true, tabs: privateTabs },
      windowStore.store,
    )
    windowStore.windows = [normalWindow, privateWindow]
    const closeTabs = jest.fn()
    windowStore.store.tabStore.closeTabs = closeTabs
    jest
      .mocked(browser.tabs.query)
      .mockResolvedValueOnce([regular, ...privateTabs])

    expect(normalWindow.tabs[0].isDuplicated).toBe(false)
    expect(privateWindow.tabs[0].duplicatedTabCount).toBe(2)
    await windowStore.cleanDuplicatedTabs()
    expect(closeTabs).toHaveBeenCalledWith([privateWindow.tabs[1]])
  })

  it('repackages columns when a tab group assignment changes visible rows', () => {
    const windowStore = createWindowStore()
    ;(windowStore.store as any).tabGroupStore = {
      hasTabGroupsApi: () => true,
      isNoGroupId: (groupId: number) => groupId === -1,
      getRowsForWindow: (win) => {
        const rows: any[] = []
        const seenGroupIds = new Set<number>()
        win.tabs.forEach((tab) => {
          if (tab.groupId === -1) {
            rows.push({ kind: 'tab', tabId: tab.id })
            return
          }
          if (!seenGroupIds.has(tab.groupId)) {
            seenGroupIds.add(tab.groupId)
            rows.push({ kind: 'group', groupId: tab.groupId })
          }
          rows.push({ kind: 'tab', tabId: tab.id })
        })
        return rows
      },
    }
    windowStore.height = 260
    windowStore.windows = [
      new Window(
        {
          id: 1,
          tabs: [
            {
              id: 11,
              index: 0,
              windowId: 1,
              title: 'Window 1',
              url: 'https://example.com/1',
              groupId: -1,
            },
          ],
        },
        windowStore.store as any,
      ),
      new Window(
        {
          id: 2,
          tabs: [
            {
              id: 21,
              index: 0,
              windowId: 2,
              title: 'Window 2',
              url: 'https://example.com/2',
              groupId: -1,
            },
          ],
        },
        windowStore.store as any,
      ),
    ]

    windowStore.repackLayout('manual')
    expect(windowStore.columnCount).toBe(1)

    windowStore.onUpdated(11, {}, {
      id: 11,
      index: 0,
      windowId: 1,
      title: 'Window 1',
      url: 'https://example.com/1',
      groupId: 100,
    } as any)

    expect(windowStore.columnCount).toBe(2)
    expect(windowStore.columnLayout).toEqual([[1], [2]])
  })

  it('skips a second layout update when the browser confirms an optimistic close', () => {
    const windowStore = createWindowStore()
    windowStore.windows = [
      new Window(
        {
          id: 1,
          tabs: [11, 12].map((id, index) => ({ id, index, windowId: 1 })),
        },
        windowStore.store,
      ),
    ]
    const clearWindow = jest.fn(windowStore.clearWindow)
    windowStore.clearWindow = clearWindow
    const { selection } = windowStore.store.tabStore
    windowStore.windows[0].tabs.forEach((tab) => selection.set(tab.id, tab))
    windowStore.removeTabs([11])
    windowStore.onRemoved(11, { windowId: 1, isWindowClosing: false })
    expect(clearWindow).toHaveBeenCalledTimes(1)
    expect(windowStore.windows[0].tabs.map((tab) => tab.id)).toEqual([12])
    expect([...selection.keys()]).toEqual([12])

    windowStore.removeTabs([12])
    expect(windowStore.windows).toHaveLength(0)
    windowStore.onRemoved(12, { windowId: 1, isWindowClosing: true })
    expect(selection.size).toBe(0)
  })

  it('preserves survivor indexes when a metadata update arrives before an optimistic close is confirmed', () => {
    const windowStore = createWindowStore()
    const tabs = [11, 12, 13].map((id, index) => ({
      id,
      index,
      windowId: 1,
      groupId: -1,
      title: 'Original',
      url: 'about:blank',
    }))
    const win = new Window({ id: 1, tabs }, windowStore.store)
    windowStore.windows = [win]
    windowStore.removeTabs([11])
    const title = 'Updated while closing'
    windowStore.onUpdated(12, { title }, { ...tabs[1], title } as any)
    expect(win.getTabById(12).title).toBe(title)
    expect(win.tabs.map((tab) => tab.index)).toEqual([0, 1])
    windowStore.onRemoved(11, { windowId: 1, isWindowClosing: false })
    expect(win.tabs.map((tab) => tab.index)).toEqual([0, 1])
  })

  it('retains URL updates in a collapsed window when an older Sync snapshot is ready to apply', async () => {
    const windowStore = createWindowStore()
    windowStore.store.userStore.windowOrder = 'lastUsed'
    const tabs = [11, 12].map((id, index) => ({
      id,
      index,
      windowId: 1,
      url: 'https://example.com/',
    }))
    const getAll = browser.windows.getAll as jest.Mock
    getAll.mockResolvedValue([{ id: 1, tabs }])
    await windowStore.loadAllWindows()
    windowStore.store.hiddenWindowStore.hiddenWindows[1] = true
    expect(windowStore.tabs).toHaveLength(0)
    let finishHistoryRead: () => void
    ;(browser.storage.local.get as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        finishHistoryRead = () => resolve({})
      }),
    )
    const sync = windowStore.syncAllWindows()
    await flush()
    const url = 'https://example.com/other'
    const navigated = { ...tabs[1], url }
    windowStore.onUpdated(12, { url }, navigated as any)
    expect(windowStore.getTargetWindow(1).getTabById(12).url).toBe(url)
    getAll.mockResolvedValue([{ id: 1, tabs: [tabs[0], navigated] }])
    finishHistoryRead!()
    await sync
    windowStore.store.hiddenWindowStore.hiddenWindows[1] = false
    expect(windowStore.getTargetWindow(1).getTabById(12).url).toBe(url)
    expect(windowStore.getDuplicateTabsToRemove()).toEqual([])
  })

  it('repackages layout when a tab title changes during active search', () => {
    const windowStore = createWindowStore()
    const repackLayout = jest.fn()
    const clearFilteredFocusedTab = jest.fn()
    windowStore.repackLayout = repackLayout as any
    const tab = {
      id: 21,
      index: 0,
      windowId: 2,
      title: 'Other tab',
      url: 'https://example.com/2',
      groupId: -1,
    }
    windowStore.windows = [
      new Window({ id: 2, tabs: [tab] }, windowStore.store),
    ]
    ;(windowStore.store as any).searchStore._query = 'match'
    ;(windowStore.store as any).searchStore.queryActive = true
    ;(windowStore.store as any).searchStore.clearFilteredFocusedTab =
      clearFilteredFocusedTab

    windowStore.onUpdated(21, {}, {
      ...tab,
      title: 'Match second tab',
    } as any)

    expect(repackLayout).toHaveBeenCalledWith('search-change')
    expect(clearFilteredFocusedTab).toHaveBeenCalledTimes(1)
  })

  it('clears filtered focus when Safari reveals a title that no longer matches', async () => {
    const windowStore = createWindowStore()
    const repackLayout = jest.fn()
    const defocus = jest.fn()
    windowStore.repackLayout = repackLayout as any
    const tab = {
      id: 21,
      index: 0,
      windowId: 2,
      title: 'Untitled tab',
      titleUnavailable: true,
      url: 'https://example.com/2',
      groupId: -1,
    }
    windowStore.windows = [
      new Window({ id: 2, tabs: [tab] }, windowStore.store),
    ]
    ;(windowStore.store as any).focusStore = {
      ...windowStore.store.focusStore,
      focusedTabId: 21,
      defocus,
    }
    ;(windowStore.store as any).searchStore = {
      _query: 'Pestaña sin título',
      queryActive: true,
      matchedSet: new Set(),
      clearFilteredFocusedTab() {
        const focusedTabId = windowStore.store.focusStore.focusedTabId
        if (focusedTabId != null && !this.matchedSet.has(focusedTabId)) {
          windowStore.store.focusStore.defocus()
        }
      },
    }

    const originalFetch = globalThis.fetch
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ 'Untitled tab': 'Pestaña sin título' }),
    })
    try {
      await loadLanguage('es', 'en-US')
      windowStore.onUpdated(21, {}, {
        ...tab,
        titleUnavailable: false,
      } as any)

      expect(repackLayout).toHaveBeenCalledWith('search-change')
      expect(defocus).toHaveBeenCalledTimes(1)
    } finally {
      await loadLanguage('en', 'en-US')
      globalThis.fetch = originalFetch
    }
  })
})
