import { isSafari } from 'libs/browserCapabilities'
import { action, observable, computed, makeObservable } from 'mobx'
import { browser } from 'libs'
import {
  DEFAULT_ACTION_TAB_COUNT_MODE,
  normalizeActionTabCountMode,
  type ActionTabCountMode,
} from 'libs/actionTabCount'
import {
  DEFAULT_WINDOW_ORDER,
  normalizeWindowOrder,
  type WindowOrder,
} from 'libs/windowOrder'
import {
  DEFAULT_TAB_TOOLTIP_TITLE_LINES,
  DEFAULT_TAB_TOOLTIP_URL_LINES,
  normalizeTabTooltipTitleLines,
  normalizeTabTooltipUrlLines,
  type TabTooltipTitleLines,
  type TabTooltipUrlLines,
} from 'libs/tabTooltip'
import Store from 'stores'
import debounce from 'lodash.debounce'
import log from 'libs/log'
import {
  DEFAULT_LANGUAGE_PREFERENCE,
  normalizeLanguagePreference,
  type LanguagePreference,
} from 'libs/language'
import { loadLanguage } from 'libs/translation'
import {
  captureDialogFocusTarget,
  restoreDialogFocusTarget,
} from 'libs/dialogFocus'

export const UI_PRESETS = ['modern', 'classic'] as const
export type UiPreset = (typeof UI_PRESETS)[number]

const DEFAULT_SETTINGS = {
  showAppWindow: false,
  showShortcutHint: true,
  showUnmatchedTab: true,
  autoFitColumns: false,
  litePopupMode: false,
  toolbarAutoHide: false,
  highlightDuplicatedTab: true,
  highlightActiveTabsInAllWindows: false,
  increaseContrast: false,
  showTabTooltip: true,
  tabTooltipTitleLines: DEFAULT_TAB_TOOLTIP_TITLE_LINES,
  tabTooltipUrlLines: DEFAULT_TAB_TOOLTIP_URL_LINES,
  preserveSearch: true,
  searchHistory: !isSafari,
  showSearchResultMenu: true,
  showUrl: true,
  autoFocusSearch: false,
  ignoreHash: false,
  useSystemTheme: true,
  darkTheme: false,
  uiPreset: 'modern' as UiPreset,
  language: DEFAULT_LANGUAGE_PREFERENCE as LanguagePreference,
  tabWidth: 20,
  showTabIcon: true,
  fontSize: 14,
  actionTabCountMode: DEFAULT_ACTION_TAB_COUNT_MODE as ActionTabCountMode,
  windowOrder: DEFAULT_WINDOW_ORDER as WindowOrder,
}

const LEGACY_SETTINGS = ['groupByDomain', 'loadWebsiteIcons'] as const
const SETTINGS_KEYS = [
  ...Object.keys(DEFAULT_SETTINGS),
  ...LEGACY_SETTINGS,
  ...(process.env.TARGET_BROWSER === 'firefox' ? ['useTreeStyleTab'] : []),
]

export const stripLegacySettings = (settings: { [key: string]: unknown }) => {
  const nextSettings = {
    ...DEFAULT_SETTINGS,
    ...settings,
  }
  if (
    typeof nextSettings.uiPreset !== 'string' ||
    !UI_PRESETS.includes(nextSettings.uiPreset as UiPreset)
  ) {
    nextSettings.uiPreset = DEFAULT_SETTINGS.uiPreset
  }
  nextSettings.actionTabCountMode = normalizeActionTabCountMode(
    nextSettings.actionTabCountMode,
  )
  nextSettings.language = normalizeLanguagePreference(nextSettings.language)
  nextSettings.windowOrder = normalizeWindowOrder(nextSettings.windowOrder)
  nextSettings.tabTooltipTitleLines = normalizeTabTooltipTitleLines(
    nextSettings.tabTooltipTitleLines,
  )
  nextSettings.tabTooltipUrlLines = normalizeTabTooltipUrlLines(
    nextSettings.tabTooltipUrlLines,
  )
  if (isSafari) {
    nextSettings.searchHistory = false
    nextSettings.showAppWindow = false
  }
  const legacyKeys: string[] = []

  LEGACY_SETTINGS.forEach((key) => {
    if (key in nextSettings) {
      legacyKeys.push(key)
      delete nextSettings[key]
    }
  })

  return {
    settings: nextSettings,
    legacyKeys,
  }
}

const SYSTEM = 'system'
const DARK = 'dark'
const LIGHT = 'light'
export const THEMES = [SYSTEM, DARK, LIGHT]

export default class UserStore {
  store: Store

  constructor(store: Store) {
    // makeAutoObservable(this)
    makeObservable<this, 'onTreeStyleTabPreferenceChanged'>(this, {
      loaded: observable,
      showAppWindow: observable,
      showShortcutHint: observable,
      showUnmatchedTab: observable,
      autoFitColumns: observable,
      litePopupMode: observable,
      toolbarAutoHide: observable,
      highlightDuplicatedTab: observable,
      highlightActiveTabsInAllWindows: observable,
      increaseContrast: observable,
      showTabTooltip: observable,
      tabTooltipTitleLines: observable,
      tabTooltipUrlLines: observable,
      preserveSearch: observable,
      searchHistory: observable,
      showSearchResultMenu: observable,
      showUrl: observable,
      autoFocusSearch: observable,
      dialogOpen: observable,
      toolbarVisible: observable,
      darkTheme: observable,
      uiPreset: observable,
      language: observable,
      useSystemTheme: observable,
      tabWidth: observable,
      showTabIcon: observable,
      ignoreHash: observable,
      fontSize: observable,
      actionTabCountMode: observable,
      windowOrder: observable,
      useTreeStyleTab: observable,
      toggleUseTreeStyleTab: action,
      onTreeStyleTabPreferenceChanged: action,
      theme: computed,
      selectTheme: action,
      selectUiPreset: action,
      selectLanguage: action,
      selectActionTabCountMode: action,
      selectWindowOrder: action,
      selectTabTooltipTitleLines: action,
      selectTabTooltipUrlLines: action,
      selectNextTheme: action,
      openDialog: action,
      closeDialog: action,
      toggleDialog: action,
      toggleHighlightDuplicatedTab: action,
      toggleHighlightActiveTabsInAllWindows: action,
      toggleIncreaseContrast: action,
      toggleShowShortcutHint: action,
      toggleShowTabTooltip: action,
      togglePreserveSearch: action,
      toggleSearchHistory: action,
      toggleShowSearchResultMenu: action,
      toggleShowUnmatchedTab: action,
      toggleAutoFitColumns: action,
      toggleAutoFocusSearch: action,
      toggleShowUrl: action,
      updateTabWidth: action,
      updateFontSize: action,
      toggleShowTabIcon: action,
      toggleAutoHide: action,
      toggleDarkTheme: action,
      toggleUseSystemTheme: action,
      lazyHideToolbar: action,
      showToolbar: action,
      hideToolbar: action,
    })

    this.store = store
    if (process.env.TARGET_BROWSER === 'firefox') {
      browser.storage.onChanged?.addListener(
        this.onTreeStyleTabPreferenceChanged,
      )
    }
    this.initPromise = this.init()
  }

  readSettings = async (): Promise<{ [key: string]: unknown }> => {
    try {
      const storedSettings = await browser.storage.sync.get(SETTINGS_KEYS)
      return this.normalizeStoredSettings(storedSettings, 'sync')
    } catch (error) {
      log.warn('UserStore.readSettings fallback to storage.local', { error })
      try {
        const storedSettings = await browser.storage.local.get(SETTINGS_KEYS)
        return this.normalizeStoredSettings(storedSettings, 'local')
      } catch (localError) {
        log.error('UserStore.readSettings fallback failed', { localError })
        return DEFAULT_SETTINGS
      }
    }
  }

  normalizeStoredSettings = (
    settings: { [key: string]: unknown },
    area: 'sync' | 'local',
  ) => {
    const { settings: normalizedSettings, legacyKeys } =
      stripLegacySettings(settings)
    if (legacyKeys.length > 0) {
      void this.clearLegacySettings(legacyKeys, area)
    }
    return normalizedSettings
  }

  clearLegacySettings = async (
    keys: string[],
    area: 'sync' | 'local',
  ): Promise<void> => {
    try {
      await browser.storage[area].remove?.(keys)
      log.info('UserStore removed legacy settings', { area, keys })
    } catch (error) {
      log.warn('UserStore failed to remove legacy settings', {
        area,
        keys,
        error,
      })
    }
  }

  writeSettings = async (settings: { [key: string]: unknown }) => {
    try {
      await browser.storage.sync.set(settings)
    } catch (error) {
      log.warn('UserStore.writeSettings fallback to storage.local', { error })
      try {
        await browser.storage.local.set(settings)
      } catch (localError) {
        log.error('UserStore.writeSettings fallback failed', { localError })
      }
    }
  }

  private treeStyleTabPreferenceVersion = 0

  private onTreeStyleTabPreferenceChanged = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ) => {
    const change = changes.useTreeStyleTab
    if (!change || (area !== 'sync' && area !== 'local')) return
    this.treeStyleTabPreferenceVersion++
    this.useTreeStyleTab = change.newValue === true
  }

  initPromise: Promise<void>

  init = async () => {
    const previousFontSize = this.fontSize
    const previousTabWidth = this.tabWidth
    const previousAutoFitColumns = this.autoFitColumns
    const previousWindowOrder = this.windowOrder
    try {
      const version = this.treeStyleTabPreferenceVersion
      const { useTreeStyleTab, ...settings } = await this.readSettings()
      Object.assign(this, settings)
      if (
        process.env.TARGET_BROWSER === 'firefox' &&
        version === this.treeStyleTabPreferenceVersion
      ) {
        this.useTreeStyleTab = useTreeStyleTab === true
      }
      void this.applyLanguage()
      if (
        this.store.windowStore &&
        (this.fontSize !== previousFontSize ||
          this.tabWidth !== previousTabWidth ||
          this.autoFitColumns !== previousAutoFitColumns)
      ) {
        this.store.windowStore.repackLayout('settings-change')
      }
      if (this.store.windowStore && this.windowOrder !== previousWindowOrder) {
        await this.store.windowStore.loadAllWindows({
          repackPolicy: 'always',
          reason: 'settings-change',
          preserveWindowOrder: false,
        })
      }
    } catch (error) {
      log.error('UserStore.init failed to load settings', { error })
    } finally {
      this.toolbarVisible = !this.toolbarAutoHide
      this.store.searchStore?.init?.()
      this.loaded = true
    }
  }

  loaded = false

  showAppWindow = false
  showShortcutHint = true
  showUnmatchedTab = true
  autoFitColumns = false
  litePopupMode = false
  toolbarAutoHide = false
  highlightDuplicatedTab = true
  highlightActiveTabsInAllWindows = false
  increaseContrast = false
  showTabTooltip = true
  tabTooltipTitleLines: TabTooltipTitleLines = DEFAULT_TAB_TOOLTIP_TITLE_LINES
  tabTooltipUrlLines: TabTooltipUrlLines = DEFAULT_TAB_TOOLTIP_URL_LINES
  preserveSearch = true
  searchHistory = true
  showSearchResultMenu = true
  showUrl = true
  autoFocusSearch = false
  useSystemTheme = true
  darkTheme = false
  uiPreset: UiPreset = 'modern'
  language: LanguagePreference = DEFAULT_LANGUAGE_PREFERENCE
  tabWidth = 20
  fontSize = 14
  showTabIcon = true
  actionTabCountMode: ActionTabCountMode = DEFAULT_ACTION_TAB_COUNT_MODE
  windowOrder: WindowOrder = DEFAULT_WINDOW_ORDER
  useTreeStyleTab = false
  dialogOpen = false
  dialogFocusTarget: HTMLElement | null = null
  toolbarVisible = true
  ignoreHash = false

  get theme() {
    if (this.useSystemTheme) {
      return SYSTEM
    }
    if (this.darkTheme) {
      return DARK
    }
    return LIGHT
  }

  selectTheme = (theme: string) => {
    if (theme === SYSTEM) {
      this.useSystemTheme = true
    } else {
      this.useSystemTheme = false
      this.darkTheme = theme === DARK
    }
    this.writeSettings({
      useSystemTheme: this.useSystemTheme,
      darkTheme: this.darkTheme,
    })
  }

  selectUiPreset = (uiPreset: UiPreset) => {
    this.uiPreset = uiPreset
    this.save()
  }

  get browserLocale() {
    return browser.i18n?.getUILanguage?.() || navigator.language
  }

  applyLanguage = (options = { retry: false }) =>
    loadLanguage(this.language, this.browserLocale, options)

  selectLanguage = (language: LanguagePreference) => {
    this.language = language
    void this.applyLanguage({ retry: true })
    this.save()
  }

  selectActionTabCountMode = (actionTabCountMode: ActionTabCountMode) => {
    this.actionTabCountMode = actionTabCountMode
    this.save()
  }

  selectWindowOrder = (windowOrder: WindowOrder) => {
    if (this.windowOrder === windowOrder) {
      return
    }
    this.windowOrder = windowOrder
    this.save()
    this.store.windowStore?.loadAllWindows?.({
      repackPolicy: 'always',
      reason: 'settings-change',
      preserveWindowOrder: false,
    })
  }

  selectNextTheme = () => {
    const index = THEMES.findIndex((t) => t === this.theme)
    const nextIndex = (index + 1) % THEMES.length
    this.selectTheme(THEMES[nextIndex])
  }

  openDialog = () => {
    this.dialogFocusTarget = captureDialogFocusTarget()
    this.dialogOpen = true
  }

  closeDialog = () => {
    this.dialogOpen = false
    restoreDialogFocusTarget(
      this.dialogFocusTarget,
      () => this.store.searchStore?.getSearchInputEl?.() || null,
    )
    this.dialogFocusTarget = null
  }

  toggleDialog = () => {
    if (this.dialogOpen) {
      this.closeDialog()
      return
    }
    this.openDialog()
  }

  save = () => {
    this.writeSettings(
      Object.assign(
        {},
        ...Object.keys(DEFAULT_SETTINGS).map((key) => ({ [key]: this[key] })),
      ),
    )
  }

  toggleHighlightDuplicatedTab = () => {
    this.highlightDuplicatedTab = !this.highlightDuplicatedTab
    this.save()
  }

  toggleHighlightActiveTabsInAllWindows = () => {
    this.highlightActiveTabsInAllWindows = !this.highlightActiveTabsInAllWindows
    this.save()
  }

  toggleIncreaseContrast = () => {
    this.increaseContrast = !this.increaseContrast
    this.save()
  }

  toggleShowAppWindow = () => {
    this.showAppWindow = !this.showAppWindow
    this.save()
    this.store.windowStore.loadAllWindows({
      repackPolicy: 'always',
      reason: 'settings-change',
    })
  }

  toggleShowShortcutHint = () => {
    this.showShortcutHint = !this.showShortcutHint
    this.save()
  }

  toggleShowTabTooltip = () => {
    this.showTabTooltip = !this.showTabTooltip
    this.save()
  }

  selectTabTooltipTitleLines = (value: unknown) => {
    this.tabTooltipTitleLines = normalizeTabTooltipTitleLines(value)
    this.writeSettings({ tabTooltipTitleLines: this.tabTooltipTitleLines })
  }

  selectTabTooltipUrlLines = (value: unknown) => {
    this.tabTooltipUrlLines = normalizeTabTooltipUrlLines(value)
    this.writeSettings({ tabTooltipUrlLines: this.tabTooltipUrlLines })
  }

  toggleIgnoreHash = () => {
    this.ignoreHash = !this.ignoreHash
    this.save()
  }

  togglePreserveSearch = () => {
    this.preserveSearch = !this.preserveSearch
    this.save()
  }

  toggleSearchHistory = () => {
    const searchHistory = !this.searchHistory
    if (!searchHistory) {
      this.store.searchStore?.disableHistorySearch?.()
      this.searchHistory = false
    } else {
      this.searchHistory = true
      void this.store.searchStore?.enableHistorySearch?.()
    }
    this.save()
  }

  toggleShowSearchResultMenu = () => {
    const visibleRowCountsBefore =
      this.store.windowStore?.getVisibleRowCountSnapshot?.()
    this.showSearchResultMenu = !this.showSearchResultMenu
    const shouldRepackLayout =
      visibleRowCountsBefore == null ||
      this.store.windowStore?.haveVisibleRowCountsChanged?.(
        visibleRowCountsBefore,
      ) !== false
    if (shouldRepackLayout) {
      this.store.windowStore?.repackLayout?.('search-change')
    }
    this.store.searchStore?.clearFilteredFocusedTab?.()
    this.save()
  }

  toggleShowUnmatchedTab = () => {
    this.showUnmatchedTab = !this.showUnmatchedTab
    this.store.windowStore?.repackLayout?.('filter-change')
    this.save()
  }

  toggleAutoFitColumns = () => {
    this.autoFitColumns = !this.autoFitColumns
    this.store.windowStore?.repackLayout?.('settings-change')
    this.save()
  }

  toggleLitePopupMode = () => {
    this.litePopupMode = !this.litePopupMode
    this.save()
  }

  toggleAutoFocusSearch = () => {
    this.autoFocusSearch = !this.autoFocusSearch
    this.save()
  }

  toggleShowUrl = () => {
    this.showUrl = !this.showUrl
    this.save()
  }

  updateTabWidth = (tabWidth: number) => {
    this.tabWidth = tabWidth
    this.store.windowStore?.repackLayout?.('settings-change')
    this.save()
  }

  updateFontSize = (fontSize: number) => {
    this.fontSize = fontSize
    this.store.windowStore?.repackLayout?.('settings-change')
    this.save()
  }

  // Connection and tree refresh are driven by TreeStyleTabStore's reaction.
  toggleUseTreeStyleTab = () => {
    this.useTreeStyleTab = !this.useTreeStyleTab
    void this.writeSettings({ useTreeStyleTab: this.useTreeStyleTab })
  }

  toggleShowTabIcon = () => {
    this.showTabIcon = !this.showTabIcon
    this.save()
  }

  toggleAutoHide = () => {
    this._hideToolbar.cancel()
    this.writeSettings({ toolbarAutoHide: !this.toolbarAutoHide })
    this.init()
  }

  toggleDarkTheme = (currentTheme: boolean) => {
    this.writeSettings({
      useSystemTheme: false,
      darkTheme: !currentTheme,
    })
    this.init()
  }

  toggleUseSystemTheme = () => {
    this.writeSettings({ useSystemTheme: !this.useSystemTheme })
    this.init()
  }

  lazyHideToolbar = () => {
    if (!this.toolbarAutoHide) {
      return
    }
    this._hideToolbar()
  }

  showToolbar = () => {
    if (!this.toolbarAutoHide) {
      return
    }
    this._hideToolbar.cancel()
    this.toolbarVisible = true
  }

  hideToolbar = () => {
    this.toolbarVisible = false
  }

  _hideToolbar = debounce(this.hideToolbar, 500)
}
