import UserStore, { stripLegacySettings } from 'stores/UserStore'
import {
  getTranslation,
  isLanguageLoading,
  loadLanguage,
} from 'libs/translation'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('UserStore', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('should always set loaded even when settings read fails', async () => {
    const initSearch = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: initSearch,
      },
    } as any)
    await flush()

    userStore.loaded = false
    initSearch.mockClear()
    jest
      .spyOn(userStore, 'readSettings')
      .mockRejectedValueOnce(new Error('settings read failed'))

    await expect(userStore.init()).resolves.toBeUndefined()

    expect(userStore.loaded).toBe(true)
    expect(initSearch).toHaveBeenCalledTimes(1)
  })

  it('initializes search while the catalog loads and ignores it after switching to English', async () => {
    const initSearch = jest.fn()
    const userStore = new UserStore({
      searchStore: { init: initSearch },
    } as any)
    await userStore.initPromise
    initSearch.mockClear()
    userStore.loaded = false
    jest
      .spyOn(userStore, 'readSettings')
      .mockResolvedValueOnce({ language: 'es' })

    const originalFetch = globalThis.fetch
    let respond: (response: Response) => void
    const response = new Promise<Response>((resolve) => {
      respond = resolve
    })
    const catalog = { ok: true, json: async () => ({}) } as Response
    const fetchCatalog = jest.fn(() => response)
    globalThis.fetch = fetchCatalog
    try {
      const settings = userStore.init()
      await flush()
      expect(userStore.loaded).toBe(true)
      expect(initSearch).toHaveBeenCalledTimes(1)
      expect(isLanguageLoading()).toBe(true)
      expect(getTranslation().language).toBe('en')

      const loading = userStore.applyLanguage()
      expect(fetchCatalog).toHaveBeenCalledTimes(1)
      loadLanguage('en', 'en-US')
      expect(isLanguageLoading()).toBe(false)
      respond!(catalog)
      await loading
      await settings
      expect(getTranslation().language).toBe('en')
    } finally {
      loadLanguage('en', 'en-US')
      respond!(catalog)
      globalThis.fetch = originalFetch
    }
  })

  it('should repack layout when tab width or font size changes', async () => {
    const repackLayout = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
      windowStore: {
        repackLayout,
      },
    } as any)
    await flush()

    repackLayout.mockClear()

    userStore.updateTabWidth(24)
    userStore.updateFontSize(16)

    expect(repackLayout).toHaveBeenCalledTimes(2)
    expect(repackLayout).toHaveBeenNthCalledWith(1, 'settings-change')
    expect(repackLayout).toHaveBeenNthCalledWith(2, 'settings-change')
  })

  it('clears and invalidates history before disabling history search', async () => {
    const disableHistorySearch = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
        disableHistorySearch,
      },
    } as any)
    await flush()

    userStore.searchHistory = true
    disableHistorySearch.mockClear()
    disableHistorySearch.mockImplementation(() => {
      expect(userStore.searchHistory).toBe(true)
    })
    userStore.toggleSearchHistory()

    expect(disableHistorySearch).toHaveBeenCalledTimes(1)
    expect(userStore.searchHistory).toBe(false)
  })

  it('enables history before refreshing the current search', async () => {
    const enableHistorySearch = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
        enableHistorySearch,
      },
    } as any)
    await flush()

    userStore.searchHistory = false
    enableHistorySearch.mockClear()
    enableHistorySearch.mockImplementation(() => {
      expect(userStore.searchHistory).toBe(true)
    })
    userStore.toggleSearchHistory()

    expect(enableHistorySearch).toHaveBeenCalledTimes(1)
    expect(userStore.searchHistory).toBe(true)
  })

  it('reconciles layout and focus when result-menu visibility changes', async () => {
    const visibleRowCounts = [{ windowId: 1, visibleLength: 2 }]
    const repackLayout = jest.fn()
    const clearFilteredFocusedTab = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
        clearFilteredFocusedTab,
      },
      windowStore: {
        getVisibleRowCountSnapshot: jest.fn(() => visibleRowCounts),
        haveVisibleRowCountsChanged: jest.fn(() => true),
        repackLayout,
      },
    } as any)
    await flush()

    repackLayout.mockClear()
    clearFilteredFocusedTab.mockClear()
    userStore.showSearchResultMenu = true

    userStore.toggleShowSearchResultMenu()

    expect(userStore.showSearchResultMenu).toBe(false)
    expect(repackLayout).toHaveBeenCalledWith('search-change')
    expect(clearFilteredFocusedTab).toHaveBeenCalledTimes(1)
  })

  it('should repack layout after loading stored font size or tab width', async () => {
    const repackLayout = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
      windowStore: {
        repackLayout,
      },
    } as any)
    await flush()

    repackLayout.mockClear()
    jest.spyOn(userStore, 'readSettings').mockResolvedValueOnce({
      fontSize: 10,
      tabWidth: 24,
    })

    await userStore.init()

    expect(repackLayout).toHaveBeenCalledTimes(1)
    expect(repackLayout).toHaveBeenCalledWith('settings-change')
  })

  it('should repack layout after loading stored auto-fit columns setting', async () => {
    const repackLayout = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
      windowStore: {
        repackLayout,
      },
    } as any)
    await flush()

    repackLayout.mockClear()
    jest.spyOn(userStore, 'readSettings').mockResolvedValueOnce({
      autoFitColumns: true,
    })

    await userStore.init()

    expect(userStore.autoFitColumns).toBe(true)
    expect(repackLayout).toHaveBeenCalledTimes(1)
    expect(repackLayout).toHaveBeenCalledWith('settings-change')
  })

  it('should reload windows after loading stored window order during initial window load', async () => {
    let resolveWindowLoad: () => void
    const windowLoadPromise = new Promise<void>((resolve) => {
      resolveWindowLoad = resolve
    })
    const initSearch = jest.fn()
    const loadAllWindows = jest.fn(() => windowLoadPromise)
    const userStore = new UserStore({
      searchStore: {
        init: initSearch,
      },
      windowStore: {
        initialLoading: true,
        loadAllWindows,
      },
    } as any)
    await flush()

    loadAllWindows.mockClear()
    initSearch.mockClear()
    userStore.loaded = false
    jest.spyOn(userStore, 'readSettings').mockResolvedValueOnce({
      windowOrder: 'lastUsed',
    })

    const initPromise = userStore.init()
    await flush()

    expect(userStore.windowOrder).toBe('lastUsed')
    expect(loadAllWindows).toHaveBeenCalledWith({
      repackPolicy: 'always',
      reason: 'settings-change',
      preserveWindowOrder: false,
    })
    expect(userStore.loaded).toBe(false)
    expect(initSearch).not.toHaveBeenCalled()

    resolveWindowLoad!()
    await initPromise

    expect(userStore.loaded).toBe(true)
    expect(initSearch).toHaveBeenCalledTimes(1)
  })

  it('should repack layout when toggling unmatched tabs visibility', async () => {
    const repackLayout = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
      windowStore: {
        repackLayout,
      },
    } as any)
    await flush()

    repackLayout.mockClear()

    userStore.toggleShowUnmatchedTab()

    expect(repackLayout).toHaveBeenCalledTimes(1)
    expect(repackLayout).toHaveBeenCalledWith('filter-change')
  })

  it('should repack layout and persist when toggling auto-fit columns', async () => {
    const repackLayout = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
      windowStore: {
        repackLayout,
      },
    } as any)
    await flush()
    const save = jest.spyOn(userStore, 'save').mockImplementation(() => {})

    repackLayout.mockClear()

    userStore.toggleAutoFitColumns()

    expect(userStore.autoFitColumns).toBe(true)
    expect(repackLayout).toHaveBeenCalledTimes(1)
    expect(repackLayout).toHaveBeenCalledWith('settings-change')
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('should persist active-tab and contrast display toggles', async () => {
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
    } as any)
    await flush()
    const save = jest.spyOn(userStore, 'save').mockImplementation(() => {})

    userStore.toggleHighlightActiveTabsInAllWindows()
    userStore.toggleIncreaseContrast()

    expect(userStore.highlightActiveTabsInAllWindows).toBe(true)
    expect(userStore.increaseContrast).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('should strip the legacy groupByDomain setting', () => {
    const { settings, legacyKeys } = stripLegacySettings({
      groupByDomain: true,
      showUrl: false,
    })

    expect(settings.autoFitColumns).toBe(false)
    expect(settings.showSearchResultMenu).toBe(true)
    expect(settings.showUrl).toBe(false)
    expect(settings.uiPreset).toBe('modern')
    expect(settings).not.toHaveProperty('groupByDomain')
    expect(legacyKeys).toEqual(['groupByDomain'])
  })

  it('should normalize invalid uiPreset values back to modern', () => {
    const { settings } = stripLegacySettings({
      uiPreset: 'retro',
    })

    expect(settings.uiPreset).toBe('modern')
  })

  it('should normalize invalid actionTabCountMode values back to off', () => {
    const { settings } = stripLegacySettings({
      actionTabCountMode: 'current-workspace',
    })

    expect(settings.actionTabCountMode).toBe('off')
  })

  it('should normalize invalid windowOrder values back to default', () => {
    const { settings } = stripLegacySettings({
      windowOrder: 'createdAt',
    })

    expect(settings.windowOrder).toBe('default')
  })

  it('defaults missing or invalid URL limits to three lines and retains Full URL', () => {
    expect(stripLegacySettings({}).settings.tabTooltipUrlLines).toBe(3)
    expect(
      stripLegacySettings({ tabTooltipUrlLines: 99 }).settings
        .tabTooltipUrlLines,
    ).toBe(3)
    expect(
      stripLegacySettings({ tabTooltipUrlLines: 'full' }).settings
        .tabTooltipUrlLines,
    ).toBe('full')
  })

  it('persists the URL length preference and restores it when loading settings', async () => {
    const userStore = new UserStore({ searchStore: { init: jest.fn() } } as any)
    await flush()
    const writeSettings = jest
      .spyOn(userStore, 'writeSettings')
      .mockResolvedValue()
    userStore.selectTabTooltipUrlLines('full')
    expect(writeSettings).toHaveBeenCalledWith({ tabTooltipUrlLines: 'full' })

    userStore.selectTabTooltipUrlLines(1)
    expect(writeSettings).toHaveBeenLastCalledWith({ tabTooltipUrlLines: 1 })
    jest
      .spyOn(userStore, 'readSettings')
      .mockResolvedValue(
        stripLegacySettings({ tabTooltipUrlLines: 'full' }).settings,
      )
    await userStore.init()
    expect(userStore.tabTooltipUrlLines).toBe('full')
  })

  it('defaults missing and invalid title limits while retaining valid limits', () => {
    for (const value of [undefined, 99, '5', null]) {
      expect(
        stripLegacySettings({ tabTooltipTitleLines: value }).settings
          .tabTooltipTitleLines,
      ).toBe(3)
    }
    for (const value of [1, 3, 5, 'full']) {
      expect(
        stripLegacySettings({ tabTooltipTitleLines: value }).settings
          .tabTooltipTitleLines,
      ).toBe(value)
    }
  })

  it('persists and restores the title limit independently of the URL limit', async () => {
    const userStore = new UserStore({ searchStore: { init: jest.fn() } } as any)
    await flush()
    const writeSettings = jest
      .spyOn(userStore, 'writeSettings')
      .mockResolvedValue()
    userStore.selectTabTooltipTitleLines('full')
    expect(writeSettings).toHaveBeenCalledWith({ tabTooltipTitleLines: 'full' })
    userStore.selectTabTooltipTitleLines(1)
    expect(writeSettings).toHaveBeenLastCalledWith({ tabTooltipTitleLines: 1 })
    jest.spyOn(userStore, 'readSettings').mockResolvedValue(
      stripLegacySettings({
        tabTooltipTitleLines: 5,
        tabTooltipUrlLines: 'full',
      }).settings,
    )
    await userStore.init()
    expect(userStore.tabTooltipTitleLines).toBe(5)
    expect(userStore.tabTooltipUrlLines).toBe('full')
  })

  it('should remove legacy settings after normalization', async () => {
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
    } as any)
    await flush()
    const clearLegacySettings = jest
      .spyOn(userStore, 'clearLegacySettings')
      .mockResolvedValueOnce()

    const settings = userStore.normalizeStoredSettings(
      {
        groupByDomain: true,
        showUrl: false,
      },
      'sync',
    )

    expect(settings.showUrl).toBe(false)
    expect(clearLegacySettings).toHaveBeenCalledWith(['groupByDomain'], 'sync')
  })

  it('should blur focused content when opening the dialog and restore it on close', async () => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 0
    })
    document.body.innerHTML = '<button id="trigger">Open</button>'
    const trigger = document.getElementById('trigger') as HTMLButtonElement
    trigger.focus()

    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
    } as any)
    await flush()

    userStore.openDialog()
    expect(userStore.dialogOpen).toBe(true)
    expect(document.activeElement).toBe(document.body)

    userStore.closeDialog()
    expect(userStore.dialogOpen).toBe(false)
    expect(document.activeElement).toBe(trigger)
  })

  it('should persist interface style selection', async () => {
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
    } as any)
    await flush()
    const save = jest.spyOn(userStore, 'save').mockImplementation(() => {})

    userStore.selectUiPreset('classic')

    expect(userStore.uiPreset).toBe('classic')
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('should persist action tab count mode selection', async () => {
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
    } as any)
    await flush()
    const save = jest.spyOn(userStore, 'save').mockImplementation(() => {})

    userStore.selectActionTabCountMode('allWindows')

    expect(userStore.actionTabCountMode).toBe('allWindows')
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('should persist window order selection and reload windows without preserving previous order', async () => {
    const loadAllWindows = jest.fn()
    const userStore = new UserStore({
      searchStore: {
        init: jest.fn(),
      },
      windowStore: {
        loadAllWindows,
      },
    } as any)
    await flush()
    const save = jest.spyOn(userStore, 'save').mockImplementation(() => {})

    userStore.selectWindowOrder('lastUsed')

    expect(userStore.windowOrder).toBe('lastUsed')
    expect(save).toHaveBeenCalledTimes(1)
    expect(loadAllWindows).toHaveBeenCalledWith({
      repackPolicy: 'always',
      reason: 'settings-change',
      preserveWindowOrder: false,
    })
  })
})
