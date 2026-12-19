import { getTabLabel } from 'libs/windowLabel'
import { MutableRefObject } from 'react'
import { computed, makeAutoObservable, observable } from 'mobx'
import {
  browser,
  getManagerSearchContext,
  type ManagerSearchContext,
} from 'libs'
import { isPopupMode } from 'libs/popupMode'
import Store from 'stores'
import log from 'libs/log'
import debounce from 'lodash.debounce'
import {
  getSearchMatchMode,
  matchItemsInMode,
  normalizeSearchQuery,
  normalizeSearchText,
  type SearchMatchMode,
} from 'libs/searchMatching'
import Tab from './Tab'

export { matchesSearchText } from 'libs/searchMatching'

const hasCommandPrefix = (value: string) => value.startsWith('>')

const DAY_IN_MILLISECONDS = 1000 * 60 * 60 * 24

export const getTabSearchKeys = ({
  showUrl,
  hasTabGroupsApi,
}: {
  showUrl: boolean
  hasTabGroupsApi: boolean
}) => {
  const keys = ['title']
  if (showUrl) {
    keys.push('url')
  }
  if (hasTabGroupsApi) {
    keys.push('groupTitle')
  }
  return keys
}

export type HistoryItem = {
  id: string
  lastVisitTime?: number
  title?: string
  typedCount?: number
  url?: string
  visitCount?: number
}

type TabSearchDocument = {
  tab: Tab
  title: string
  url: string
  groupTitle: string
}

export default class SearchStore {
  store: Store

  constructor(store: Store) {
    makeAutoObservable(this, {
      updateQuery: false,
      updateTabQuery: false,
      activeHistorySearch: false,
      refreshHistoryAfterCommand: false,
      searchEl: observable.ref,
      resultFocusController: false,
    })

    this.store = store
  }

  init = async () => {
    this.searchContext = await getManagerSearchContext()
    const pendingSearch = { ...this.pendingSearch }
    this.pendingSearch = {}
    if (this.searchContext !== 'regular') return

    if (!this.store.userStore.preserveSearch) delete pendingSearch.query
    if (Object.keys(pendingSearch).length)
      void browser.storage.local.set(pendingSearch)
    if (
      this.store.userStore.preserveSearch &&
      !this.hasEditedSearch &&
      !this.query
    ) {
      const { query } = await browser.storage.local.get({ query: this.query })
      if (!this.hasEditedSearch) this.search(query)
    }
  }

  searchContext: ManagerSearchContext | null = null
  // The first keystrokes can arrive while the background identifies this view.
  private pendingSearch: { query?: string; lastCommand?: string } = {}
  private hasEditedSearch = false

  private persistSearch = (entry: typeof this.pendingSearch) => {
    if (this.searchContext === null) {
      Object.assign(this.pendingSearch, entry)
    } else if (this.searchContext === 'regular') {
      void browser.storage.local.set(entry)
    }
  }

  searchEl: MutableRefObject<HTMLElement | null> | null = null

  // The mounted result list owns its DOM/virtualization, not workspace rows.
  resultFocusController: {
    hasFocus: () => boolean
    focusTab: (id?: number) => boolean
  } | null = null

  query = ''

  _query = ''

  // The _tabQuery is used only on tab content highlight
  _tabQuery = ''

  historyTabs: HistoryItem[] = []

  historySearchVersion = 0

  activeHistorySearch: { query: string; version: number } | null = null

  refreshHistoryAfterCommand = false

  typing = false

  get isCommand() {
    return hasCommandPrefix(this.query)
  }

  get effectiveInputQuery() {
    return normalizeSearchQuery(this.query)
  }

  get effectiveQuery() {
    return normalizeSearchQuery(this._query)
  }

  get effectiveTabQuery() {
    return normalizeSearchQuery(this._tabQuery)
  }

  get inputMatchesWorkspaceQuery() {
    return this.effectiveInputQuery === this.effectiveQuery
  }

  get inputQueryActive() {
    return !!this.effectiveInputQuery
  }

  get queryActive() {
    return !!this.effectiveQuery
  }

  get searchResultMenuEnabled() {
    return isPopupMode() || this.store.userStore.showSearchResultMenu
  }

  get tabSearchKeys() {
    return getTabSearchKeys({
      showUrl: this.store.userStore.showUrl,
      hasTabGroupsApi: !!this.store.tabGroupStore?.hasTabGroupsApi?.(),
    })
  }

  get tabSearchDocuments(): TabSearchDocument[] {
    const includeUrl = this.store.userStore.showUrl
    const { tabGroupStore } = this.store
    const includeGroupTitle = tabGroupStore?.hasTabGroupsApi?.()

    // Each tab still tracks its membership. Share one computed title per
    // referenced group so replacing its color or collapse state skips matching.
    const titles = new Map<number, string>()
    const groupTitle = (tab: Tab) => {
      if (!includeGroupTitle) return ''
      const id = tab.groupId
      if (id == null) return tab.groupTitle || ''
      if (tabGroupStore.isNoGroupId(id)) return ''
      const known = titles.get(id)
      if (known !== undefined) return known
      const title = computed(
        () => tabGroupStore.getTabGroup(id)?.title || '',
      ).get()
      titles.set(id, title)
      return title
    }

    return this.store.windowStore.tabs.map((tab) => ({
      tab,
      title: getTabLabel(tab) || '',
      url: includeUrl ? tab.url || '' : '',
      groupTitle: groupTitle(tab),
    }))
  }

  get searchableHistory() {
    return this.store.userStore.searchHistory && this.searchResultMenuEnabled
      ? this.historyTabs
      : []
  }

  get searchMatchDocuments(): Array<TabSearchDocument | HistoryItem> {
    return [...this.tabSearchDocuments, ...this.searchableHistory]
  }

  // The document already omits hidden fields. Narrow the live input by the
  // same accent-insensitive substring rule as match-sorter's CONTAINS rank.
  get inputCandidates() {
    const query = normalizeSearchText(this.effectiveInputQuery)
    return this.tabSearchDocuments.filter(
      ({ title, url, groupTitle }) =>
        normalizeSearchText(title).includes(query) ||
        normalizeSearchText(url).includes(query) ||
        normalizeSearchText(groupTitle).includes(query),
    )
  }

  get inputMatchMode(): SearchMatchMode {
    if (!this.inputQueryActive) return 'none'
    if (this.inputCandidates.length) return 'contiguous'
    // A literal history result also suppresses fuzzy tab matches.
    return getSearchMatchMode(
      this.searchableHistory,
      this.effectiveInputQuery,
      {
        keys: this.tabSearchKeys,
      },
    )
  }

  getMatchModeForQuery = (query: string) => {
    const normalizedQuery = normalizeSearchQuery(query)
    if (!normalizedQuery) return 'none'
    if (normalizedQuery === this.effectiveInputQuery) return this.inputMatchMode
    if (normalizedQuery === this.effectiveQuery) return this.matchMode
    return getSearchMatchMode(this.searchMatchDocuments, normalizedQuery, {
      keys: this.tabSearchKeys,
    })
  }

  private matchTabs(
    query: string,
    mode: SearchMatchMode,
    documents = this.tabSearchDocuments,
  ): Tab[] {
    return matchItemsInMode(documents, query, mode, {
      keys: this.tabSearchKeys,
    }).map((document) => document.tab)
  }

  get inputMatchedTabs(): Tab[] {
    if (!this.inputQueryActive) return this.store.windowStore.tabs
    const mode = this.inputMatchMode
    return this.matchTabs(
      this.effectiveInputQuery,
      mode,
      mode === 'contiguous' ? this.inputCandidates : this.tabSearchDocuments,
    )
  }

  get rawMatchedTabs(): Tab[] {
    // The unfiltered workspace must not depend on the live input. Otherwise
    // its first keystroke invalidates every row before the debounce fires.
    if (!this.queryActive) return this.store.windowStore.tabs
    if (this.inputMatchesWorkspaceQuery) return this.inputMatchedTabs
    return this.matchTabs(this.effectiveQuery, this.matchMode)
  }

  get matchMode() {
    if (!this.queryActive) return 'none'
    if (this.inputMatchesWorkspaceQuery) return this.inputMatchMode
    return getSearchMatchMode(this.searchMatchDocuments, this.effectiveQuery, {
      keys: this.tabSearchKeys,
    })
  }

  get tabHighlightQuery() {
    return this.effectiveTabQuery === this.effectiveQuery
      ? this.effectiveTabQuery
      : ''
  }

  get tabHighlightMatchMode() {
    return this.getMatchModeForQuery(this.tabHighlightQuery)
  }

  get matchedTabs(): Tab[] {
    return this.rawMatchedTabs.filter((tab) => tab.isVisible)
  }

  get matchedSet() {
    return new Set(this.rawMatchedTabs.map((x) => x.id))
  }

  get allTabSelected() {
    return (
      this.matchedTabs.every(this.store.tabStore.isTabSelected) &&
      this.matchedTabs.length > 0
    )
  }

  get someTabSelected() {
    return (
      !this.allTabSelected &&
      this.matchedTabs.some(this.store.tabStore.isTabSelected)
    )
  }

  getSearchInputEl = () => {
    const current = this.searchEl?.current
    if (!current) {
      return null
    }

    if (current instanceof HTMLInputElement) {
      return current
    }

    return current.querySelector('input')
  }

  setSearchEl = (searchEl: MutableRefObject<HTMLElement | null>) => {
    this.searchEl = searchEl
  }

  focus = () => {
    if (this.store.dragStore?.dropFailure)
      this.store.dragStore.dismissDropFailure()
    this.getSearchInputEl()?.focus()
  }

  startCommandSearch = () => this.store.actionStore.openPalette()

  blur = () => {
    const inputEl = this.getSearchInputEl()
    if (inputEl) {
      inputEl.blur()
    }
  }

  startType = () => {
    this.typing = true
  }

  stopType = () => {
    this.typing = false
    if (this.isCommand) {
      const shouldRefreshHistory = this.refreshHistoryAfterCommand
      this.refreshHistoryAfterCommand = false
      this.query = this._query
      this._tabQuery = this._query
      if (shouldRefreshHistory) {
        void this.refreshHistorySearch()
      }
    }
  }

  search = (query: string) => {
    log.debug('SearchStore.search:', { query, 'this.query': this.query })
    if (this.query === query) {
      return
    }
    const enteringCommand = !this.isCommand && hasCommandPrefix(query)
    if (enteringCommand) {
      this.refreshHistoryAfterCommand =
        this.activeHistorySearch?.query === this.effectiveQuery
    }
    // Invalidate an active history request as soon as the public query
    // changes. Waiting for the debounced update would leave a window where
    // results for the previous query could still be committed.
    this.historySearchVersion += 1
    this.hasEditedSearch = true
    this.query = query
    if (!this.isCommand) {
      this.refreshHistoryAfterCommand = false
      this.updateQuery()
      this.updateTabQuery()
      if (this.store.userStore.preserveSearch) this.persistSearch({ query })
    } else {
      this.updateQuery.cancel()
      this.updateTabQuery.cancel()
      this.persistSearch({ lastCommand: query.slice(1) })
    }
  }

  _updateQuery = async () => {
    log.debug('_updateQuery:', { _query: this._query, query: this.query })
    const nextQuery = this.effectiveInputQuery
    const historySearchVersion = ++this.historySearchVersion
    const visibleRowCountsBefore =
      this.store.windowStore?.getVisibleRowCountSnapshot?.()
    this._query = nextQuery
    this.historyTabs = []
    const shouldRepackLayout =
      visibleRowCountsBefore == null ||
      this.store.windowStore?.haveVisibleRowCountsChanged?.(
        visibleRowCountsBefore,
      ) !== false
    if (shouldRepackLayout) {
      this.store.windowStore?.repackLayout?.('search-change')
    }
    this.clearFilteredFocusedTab()
    if (this.store.userStore.searchHistory && browser.history) {
      await this.loadHistoryTabs(nextQuery, historySearchVersion)
    }
  }

  loadHistoryTabs = async (query: string, historySearchVersion: number) => {
    this.activeHistorySearch = { query, version: historySearchVersion }
    let historyTabs: HistoryItem[]
    try {
      historyTabs = await browser.history.search({
        text: query,
        startTime: Date.now() - DAY_IN_MILLISECONDS * 7,
      })
    } catch (error) {
      log.warn('SearchStore.loadHistoryTabs failed', { error })
      return
    } finally {
      if (this.activeHistorySearch?.version === historySearchVersion) {
        this.activeHistorySearch = null
      }
    }
    if (
      historySearchVersion !== this.historySearchVersion ||
      query !== this.effectiveInputQuery ||
      !this.store.userStore.searchHistory
    ) {
      return
    }
    const visibleRowCountsBeforeHistory =
      this.store.windowStore?.getVisibleRowCountSnapshot?.()
    this.historyTabs = historyTabs
    const shouldRepackAfterHistory =
      visibleRowCountsBeforeHistory == null ||
      this.store.windowStore?.haveVisibleRowCountsChanged?.(
        visibleRowCountsBeforeHistory,
      ) !== false
    if (shouldRepackAfterHistory) {
      this.store.windowStore?.repackLayout?.('search-change')
    }
    this.clearFilteredFocusedTab()
  }

  disableHistorySearch = () => {
    const visibleRowCountsBefore =
      this.store.windowStore?.getVisibleRowCountSnapshot?.()
    this.historySearchVersion += 1
    this.historyTabs = []
    const shouldRepackLayout =
      visibleRowCountsBefore == null ||
      this.store.windowStore?.haveVisibleRowCountsChanged?.(
        visibleRowCountsBefore,
      ) !== false
    if (shouldRepackLayout) {
      this.store.windowStore?.repackLayout?.('search-change')
    }
    this.clearFilteredFocusedTab()
  }

  refreshHistorySearch = async () => {
    const historySearchVersion = ++this.historySearchVersion
    if (
      browser.history &&
      !this.isCommand &&
      this.effectiveInputQuery === this.effectiveQuery &&
      this.store.userStore.searchHistory
    ) {
      await this.loadHistoryTabs(this.effectiveQuery, historySearchVersion)
    }
  }

  enableHistorySearch = () => this.refreshHistorySearch()

  _updateTabQuery = () => {
    log.debug('_updateTabQuery:', {
      _tabQuery: this._tabQuery,
      query: this.query,
    })
    this._tabQuery = this.effectiveInputQuery
  }

  updateQuery = debounce(this._updateQuery, 200)

  updateTabQuery = debounce(this._updateTabQuery, 500)

  clear = () => this.search('')

  clearFilteredFocusedTab = () => {
    const { focusedTabId, focusedGroupId } = this.store.focusStore
    const focusedTabFiltered =
      focusedTabId != null &&
      !(this.store.windowStore?.tabs || []).some(
        (tab) => tab.id === focusedTabId && tab.isVisible,
      )
    const focusedGroupFiltered =
      focusedGroupId != null &&
      !(this.store.windowStore?.windows || []).some((win) =>
        win.getVisibleGroupRow?.(focusedGroupId),
      )
    if (focusedTabFiltered || focusedGroupFiltered) {
      this.store.focusStore.defocus()
    }
  }

  fuzzySearch = () => {
    log.debug('SearchStore.fuzzySearch:', { _query: this._query })
    if (!this.queryActive) {
      return this.rawMatchedTabs
    }
    return this.rawMatchedTabs
  }

  selectAll = () => {
    this.store.tabStore.selectAll(this.matchedTabs)
  }

  invertSelect = () => {
    this.store.tabStore.invertSelect(this.matchedTabs)
  }

  unselectAll = () => {
    this.store.tabStore.unselectAll()
  }

  toggleSelectAll = () => {
    if (this.allTabSelected) {
      // This control owns the matching tabs, including when other selected
      // tabs are hidden by a filter. Clear selection is the global action.
      this.store.tabStore.unselectAll(this.matchedTabs)
    } else {
      this.selectAll()
    }
  }
}
