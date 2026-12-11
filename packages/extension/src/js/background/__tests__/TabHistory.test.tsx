import TabHistory from '../TabHistory'
import {
  activateTab,
  browser,
  setLastFocusedWindowId,
  setSelfPopupActive,
} from 'libs'

const popupUrl =
  'chrome-extension://ehkonpddnilnaghlnblmghpdobeomohi/popup.html?not_popup=1'

jest.mock('libs', () => ({
  browser: {
    tabs: {
      onActivated: {
        addListener: jest.fn(),
      },
      onRemoved: {
        addListener: jest.fn(),
      },
      query: jest.fn(),
      get: jest.fn(),
    },
    windows: {
      onFocusChanged: {
        addListener: jest.fn(),
      },
      get: jest.fn(),
      getAll: jest.fn().mockResolvedValue([]),
    },
    storage: {
      local: {
        get: jest.fn(() => Promise.resolve({ tabHistory: [] })),
        set: jest.fn(() => Promise.resolve()),
        remove: jest.fn().mockResolvedValue(undefined),
      },
      session: {
        get: jest.fn().mockResolvedValue({}),
        set: jest.fn().mockResolvedValue(undefined),
        remove: jest.fn().mockResolvedValue(undefined),
      },
    },
  },
  activateTab: jest.fn(),
  forgetPrivateWindowFocus: jest.fn(),
  setLastFocusedWindowId: jest.fn(),
  setSelfPopupActive: jest.fn(),
  isSelfPopupTab: jest.fn(
    (tab) => tab.url === popupUrl || tab.pendingUrl === popupUrl,
  ),
  isSelfPopup: jest.fn(({ type, tabs = [] }) => {
    if (type !== 'popup' || tabs.length !== 1) {
      return false
    }
    const [tab] = tabs
    return tab.url === popupUrl || tab.pendingUrl === popupUrl
  }),
}))

describe('TabHistory.onFocusChanged', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(browser.windows.getAll).mockReset().mockResolvedValue([])
    ;(browser.storage.local.get as jest.Mock).mockResolvedValue({
      tabHistory: [],
    })
  })

  it('records the window but excludes a full-tab manager from recent-tab history', async () => {
    ;(browser.tabs.query as jest.Mock).mockResolvedValue([
      {
        id: 7,
        active: true,
        windowId: 42,
        url: popupUrl,
      },
    ])
    ;(browser.windows.get as jest.Mock).mockResolvedValue({
      id: 42,
      type: 'normal',
      tabs: [
        {
          id: 7,
          active: true,
          windowId: 42,
          url: popupUrl,
        },
      ],
    })

    const tabHistory = new TabHistory()

    await tabHistory.onFocusChanged(42)

    expect(setSelfPopupActive).not.toHaveBeenCalledWith(true)
    expect(setLastFocusedWindowId).toHaveBeenCalledWith(42, {
      42: expect.any(Number),
    })
    expect(tabHistory.tabHistory).toEqual([])
  })

  it('records background window focus in event order and drops closed windows', async () => {
    let windowLastFocusedAt: Record<string, number> = { 2: 100, 99: 150 }
    const savedAt = jest.spyOn(Date, 'now').mockReturnValue(200)
    jest
      .mocked(browser.windows.getAll)
      .mockResolvedValue([{ id: 1 }, { id: 2 }])
    jest.mocked(browser.windows.get).mockImplementation(async (id) => ({
      id,
      type: 'normal',
      tabs: [{ id: id * 10, active: true, windowId: id }],
    }))
    jest
      .mocked(browser.storage.local.get)
      .mockImplementation(async (keys) =>
        keys && 'windowLastFocusedAt' in keys
          ? { windowLastFocusedAt }
          : { tabHistory: [] },
      )
    const save = jest.mocked(browser.storage.local.set)
    save.mockImplementationOnce(async (data) => {
      windowLastFocusedAt = data.windowLastFocusedAt
    })
    jest
      .mocked(setLastFocusedWindowId)
      .mockImplementation(async (_id, timestamps) => {
        windowLastFocusedAt = timestamps
      })

    try {
      const history = new TabHistory()
      await Promise.all([history.onFocusChanged(1), history.onFocusChanged(2)])

      expect(save).toHaveBeenCalledWith({ windowLastFocusedAt: { 2: 100 } })
      expect(setLastFocusedWindowId).toHaveBeenNthCalledWith(1, 1, {
        1: 200,
        2: 100,
      })
      expect(setLastFocusedWindowId).toHaveBeenNthCalledWith(2, 2, {
        1: 200,
        2: 201,
      })
    } finally {
      savedAt.mockRestore()
      jest.mocked(setLastFocusedWindowId).mockReset()
    }
  })

  it('keeps only navigation IDs when loading legacy history metadata', async () => {
    jest
      .mocked(browser.windows.getAll)
      .mockResolvedValue([{ id: 42, tabs: [{ id: 7, windowId: 42 }] }] as any)
    ;(browser.storage.local.get as jest.Mock).mockResolvedValue({
      tabHistory: [
        {
          tabId: 7,
          windowId: 42,
          title: 'Old title',
          favIconUrl: 'data:image/png;base64,large',
        },
        null,
      ],
    })
    const history = new TabHistory()
    await history.init()
    expect(history.tabHistory).toEqual([{ tabId: 7, windowId: 42 }])
  })

  it('moves legacy private navigation IDs out of local storage', async () => {
    const regular = { tabId: 7, windowId: 42 }
    const privateTab = { tabId: 8, windowId: 43 }
    jest.mocked(browser.storage.local.get).mockResolvedValue({
      tabHistory: [regular, privateTab],
    })
    jest.mocked(browser.windows.getAll).mockResolvedValue([
      { id: 42, tabs: [{ id: 7, windowId: 42 }] },
      {
        id: 43,
        incognito: true,
        tabs: [{ id: 8, windowId: 43, incognito: true }],
      },
    ] as any)

    const history = new TabHistory()
    await history.onFocusChanged(-1)

    expect(browser.storage.local.set).toHaveBeenCalledWith({
      tabHistory: [regular],
    })
    expect(browser.storage.session.set).toHaveBeenCalledWith({
      recentTabsWithPrivateActivity: [
        regular,
        { ...privateTab, incognito: true },
      ],
    })
  })

  it.each([true, false])(
    'removes persisted private window focus at startup (private window still open: %s)',
    async (privateWindowOpen) => {
      jest.mocked(browser.storage.local.get).mockResolvedValue({
        lastFocusedWindowId: 43,
        windowLastFocusedAt: { 42: 100, 43: 200 },
      })
      const windows = [{ id: 42, incognito: false }]
      if (privateWindowOpen) windows.push({ id: 43, incognito: true })
      jest
        .mocked(browser.windows.getAll)
        .mockResolvedValue(windows as chrome.windows.Window[])

      const history = new TabHistory()
      await history.init()

      expect(browser.storage.local.remove).toHaveBeenCalledWith(
        'lastFocusedWindowId',
      )
      expect(browser.storage.local.set).toHaveBeenCalledWith({
        windowLastFocusedAt: { 42: 100 },
      })
      expect(setLastFocusedWindowId).not.toHaveBeenCalled()
    },
  )

  it('preserves recency recorded after the startup snapshot', async () => {
    jest
      .mocked(browser.storage.local.get)
      .mockResolvedValueOnce({ windowLastUsedAt: { 1: 100, 3: 70, 4: 80 } })
      .mockResolvedValueOnce({
        windowLastUsedAt: { 1: 100, 2: 250, 3: 70, 4: 260 },
      })
    jest.mocked(browser.windows.getAll).mockResolvedValue([{ id: 1 }])

    const history = new TabHistory()
    await history.init()

    expect(browser.storage.local.set).toHaveBeenCalledWith({
      windowLastUsedAt: { 1: 100, 2: 250, 4: 260 },
    })
  })

  it('preserves newer activity through startup migration and stale view cleanup', async () => {
    let windowLastUsedAt = { 1: 100, 3: 70, 4: 80 }
    jest
      .mocked(browser.storage.local.get)
      .mockImplementation(async () => ({ windowLastUsedAt }))
    jest
      .mocked(browser.windows.getAll)
      .mockResolvedValueOnce([{ id: 1 }, { id: 4 }])
      .mockResolvedValueOnce([{ id: 1 }, { id: 2 }])
    const save = jest.mocked(browser.storage.local.set)
    const storeTimestamps = async (data) => {
      windowLastUsedAt = data.windowLastUsedAt
    }
    save
      .mockImplementationOnce(storeTimestamps)
      .mockImplementationOnce(storeTimestamps)
      .mockImplementationOnce(storeTimestamps)
    const history = new TabHistory()

    const latest = history.saveWindowLastUsed({ 1: 300, 2: 400 })
    const olderCleanup = history.saveWindowLastUsed({ 1: 100 }, false, true)
    await Promise.all([latest, olderCleanup])

    expect(save).toHaveBeenNthCalledWith(1, {
      windowLastUsedAt: { 1: 100, 4: 80 },
    })
    expect(save).toHaveBeenNthCalledWith(2, {
      windowLastUsedAt: { 1: 300, 2: 400, 4: 80 },
    })
    expect(save).toHaveBeenNthCalledWith(3, {
      windowLastUsedAt: { 1: 300, 2: 400 },
    })
  })

  it('preserves saved history and queued observations across failed startup reads', async () => {
    const saved = [
      { tabId: 7, windowId: 42 },
      { tabId: 8, windowId: 43 },
    ]
    jest
      .mocked(browser.storage.local.get)
      .mockResolvedValue({ tabHistory: saved })
    jest
      .mocked(browser.windows.getAll)
      .mockRejectedValueOnce(new Error('Window list unavailable at startup'))
      .mockRejectedValueOnce(new Error('Window list still unavailable'))
      .mockResolvedValue([
        { id: 42, tabs: [7, 9, 10].map((id) => ({ id, windowId: 42 })) },
        { id: 43, incognito: true, tabs: [{ id: 8, windowId: 43 }] },
      ] as chrome.windows.Window[])
    jest
      .mocked(browser.tabs.get)
      .mockImplementation(
        async (id) =>
          ({ id, windowId: 42, incognito: false }) as chrome.tabs.Tab,
      )

    const history = new TabHistory()
    await history.init()
    await history.onActivated({ tabId: 9, windowId: 42 })
    expect(browser.storage.local.set).not.toHaveBeenCalled()

    await history.onActivated({ tabId: 10, windowId: 42 })
    await history.save()
    expect(browser.storage.local.set).toHaveBeenLastCalledWith({
      tabHistory: [
        saved[0],
        { tabId: 9, windowId: 42 },
        { tabId: 10, windowId: 42 },
      ],
    })
    expect(browser.storage.session.set).toHaveBeenLastCalledWith({
      recentTabsWithPrivateActivity: [
        saved[0],
        { ...saved[1], incognito: true },
        { tabId: 9, windowId: 42 },
        { tabId: 10, windowId: 42 },
      ],
    })
  })

  it('does not create an invalid entry when cycling an empty history', async () => {
    const history = new TabHistory()
    await history.init()
    await history.activateTab()
    expect(activateTab).not.toHaveBeenCalled()
    expect(history.tabHistory).toEqual([])
    history.add({ tabId: 7, windowId: 42 })
    expect(history.tabHistory).toEqual([{ tabId: 7, windowId: 42 }])
  })
})
