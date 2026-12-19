import { canMoveTabs, isSafari } from 'libs/browserCapabilities'
import { getTabMoveDestinationHint, mixedDropHint } from 'libs/tabMovePlan'
import { action, computed, observable, makeObservable } from 'mobx'
import Tab from './Tab'
import { browser, reloadTabs } from 'libs'
import Store from 'stores'
import log from 'libs/log'
import Focusable from './Focusable'
import type { WindowRow } from './TabGroupStore'
import TabGroupRow from './TabGroupRow'
import type { FocusRequestOptions } from './Focusable'
import { insertTabAtNativeIndex } from './insertTabAtNativeIndex'

export default class Window extends Focusable {
  store: Store

  groupRowMap = new Map<number, TabGroupRow>()

  readonly tabMap = observable.map<number, Tab>(undefined, { deep: false })

  constructor(win, store: Store) {
    super(store)

    makeObservable(this, {
      tabs: observable.shallow,
      setActiveTab: action,
      showTabs: observable,
      type: observable,
      incognito: observable,
      activate: action,
      hide: computed,
      replaceTabs: action,
      tabsByGroupId: computed,
      visibleLength: computed,
      rows: computed,
      focusableRows: computed,
      lastFocused: computed,
      canDrop: computed,
      dropBlockedHint: computed,
      invisibleTabs: computed,
      disableSelectAll: computed,
      matchedTabs: computed,
      allTabSelected: computed,
      someTabSelected: computed,
      add: action,
      remove: action,
      removeTabs: action,
      reload: action,
      close: action,
      toggleSelectAll: action,
      onMoved: action,
      onDetached: action,
      onAttached: action,
      toggleHide: action,
      updateSnapshot: action,
      pruneGroupRows: action,
    })

    this.store = store
    const { tabs = [], ...windowInfo } = win
    Object.assign(this, windowInfo)
    this.replaceTabs(
      tabs
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((tab) => new Tab(tab, store, this)),
    )
    // TODO: Remove this when we add concurrent mode
    this.showTabs = !this.store.windowStore.initialLoading
  }

  tabs: Tab[] = []

  private activeTabId?: number

  setActiveTab = (id?: number) => {
    this.tabRevision++
    const previous = this.tabMap.get(this.activeTabId)
    if (previous && previous.id !== id) previous.active = false
    const next = this.tabMap.get(id)
    if (next) next.active = true
    this.activeTabId = next?.id
  }

  replaceTabs = (tabs: Tab[]) => {
    this.activeTabId = tabs.find((tab) => tab.active)?.id
    this.tabs = tabs
    this.tabMap.replace(tabs.map((tab) => [tab.id, tab]))
  }

  updateSnapshot = (
    win: chrome.windows.Window,
    existingTabs: Map<number, Tab>,
  ) => {
    const { tabs = [], ...windowInfo } = win
    Object.assign(this, windowInfo)
    const nextTabs = tabs
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((info) => {
        const tab = existingTabs.get(info.id)
        if (!tab) return new Tab(info, this.store, this)
        const previousUrl = tab.url
        const previousIcon = tab.favIconUrl
        Object.assign(tab, info)
        tab.win = this
        if (tab.url !== previousUrl || tab.favIconUrl !== previousIcon) {
          void tab.setUrlIcon()
        }
        return tab
      })
    if (
      nextTabs.length !== this.tabs.length ||
      nextTabs.some((tab, index) => tab !== this.tabs[index])
    ) {
      this.tabRevision++
      this.replaceTabs(nextTabs)
    } else {
      // A populated read can change the active tab without changing order.
      const activeId = nextTabs.find((tab) => tab.active)?.id
      if (activeId !== this.activeTabId) this.tabRevision++
      this.activeTabId = activeId
    }
    this.pruneGroupRows()
  }

  pruneGroupRows = () => {
    const liveGroups = new Set(this.tabs.map((tab) => tab.groupId))
    for (const groupId of this.groupRowMap.keys()) {
      if (!liveGroups.has(groupId)) this.groupRowMap.delete(groupId)
    }
  }

  // TODO: Remove this when we add concurrent mode
  showTabs = false

  type = ''

  incognito = false

  get label() {
    return this.store.windowStore?.getCustomWindowLabel?.(this.id) || ''
  }

  activate = (options: FocusRequestOptions = {}) => {
    browser.windows.update(this.id, { focused: true })
    this.store.focusStore.focus(this, options)
  }

  get hide() {
    return this.store.hiddenWindowStore.hiddenWindows[this.id]
  }

  get tabsByGroupId() {
    return this.tabs.reduce((groupedTabs, tab) => {
      const groupTabs = groupedTabs.get(tab.groupId)
      if (groupTabs) {
        groupTabs.push(tab)
      } else {
        groupedTabs.set(tab.groupId, [tab])
      }
      return groupedTabs
    }, new Map<number, Tab[]>())
  }

  get visibleLength() {
    if (this.hide) {
      return 2
    }
    const { length } = this.rows
    return length ? length + 2 : length
  }

  get rows(): WindowRow[] {
    if (this.store.tabGroupStore?.hasTabGroupsApi?.()) {
      return this.store.tabGroupStore.getRowsForWindow(this)
    }
    return this.tabs
      .filter((x) => x.isVisible)
      .map((tab) => ({
        kind: 'tab' as const,
        tabId: tab.id,
        windowId: tab.windowId,
        groupId: tab.groupId,
        hiddenByCollapse: false,
      }))
  }

  get focusableRows(): Focusable[] {
    return this.rows
      .map((row) => {
        if (row.kind === 'group') {
          return this.getGroupRow(row.groupId)
        }
        return this.getTabById(row.tabId)
      })
      .filter((item): item is Focusable => !!item)
  }

  get lastFocused() {
    return this.id === this.store.windowStore.lastFocusedWindowId
  }

  get canDrop() {
    return canMoveTabs && !['popup', 'devtools'].includes(this.type)
  }

  get dropBlockedHint() {
    const { dragStore, tabStore } = this.store
    if (!dragStore.dragging) return
    if (dragStore.mixedSelection) return mixedDropHint
    const hint = getTabMoveDestinationHint(this, tabStore.selection.values())
    if (!hint || !this.canDrop) return hint
    return this.incognito ? 'Use a regular window' : 'Use a private window'
  }

  get invisibleTabs() {
    if (this.hide) {
      return this.tabs
    }
    return this.tabs.filter((x) => !x.isVisible)
  }

  get disableSelectAll() {
    if (this.hide) {
      return true
    }
    return this.matchedTabs.length === 0
  }

  get matchedTabs() {
    if (this.hide) {
      return []
    }
    return this.tabs.filter((x) => x.isMatched && x.isVisible)
  }

  get allTabSelected() {
    return (
      !this.disableSelectAll &&
      this.matchedTabs.every(this.store.tabStore.isTabSelected)
    )
  }

  get someTabSelected() {
    return (
      !this.allTabSelected && this.tabs.some(this.store.tabStore.isTabSelected)
    )
  }

  getTab = (index: number) => {
    if (index < 0 || index >= this.tabs.length) {
      return null
    }
    return this.tabs[index]
  }

  getTabById = (tabId: number) => {
    return this.tabMap.get(tabId) || null
  }

  getTabsForGroup = (groupId: number) => {
    return this.tabsByGroupId.get(groupId) || []
  }

  getGroupRow = (groupId: number) => {
    let groupRow = this.groupRowMap.get(groupId)
    if (!groupRow) {
      groupRow = new TabGroupRow(
        {
          groupId,
          windowId: this.id,
        },
        this.store,
      )
      this.groupRowMap.set(groupId, groupRow)
    } else {
      groupRow.updateWindow(this.id)
    }
    return groupRow
  }

  getVisibleGroupRow = (groupId: number) => {
    const visibleGroupRow = this.rows.find(
      (row) => row.kind === 'group' && row.groupId === groupId,
    )
    if (!visibleGroupRow) {
      return null
    }
    return this.getGroupRow(groupId)
  }

  add = (tab: Tab) => {
    const { index } = tab
    if (index < 0 || (!isSafari && index > this.tabs.length + 1)) {
      throw new Error(`[Window-Store.add] get invalid index: "${index}"!`)
    }
    this.tabRevision++
    this.insertTab(tab)
  }

  private insertTab(tab: Tab) {
    this.tabMap.set(tab.id, tab)
    if (tab.active) this.setActiveTab(tab.id)
    if (isSafari) {
      insertTabAtNativeIndex(this.tabs, tab)
      return
    }
    const position = Math.max(0, Math.min(tab.index, this.tabs.length))
    this.tabs.splice(position, 0, tab)
    this.reindexTabs(position)
  }

  private reindexTabs(start: number, end = this.tabs.length) {
    for (let index = start; index < end; index++) {
      this.tabs[index].index = index
    }
  }

  remove = (tab: Tab) => {
    if (!this.removeTabs(new Set([tab.id]))) {
      throw new Error(
        `[Window-Store.remove] get invalid tab: ${JSON.stringify(tab)}!`,
      )
    }
  }

  removeTabs = (ids: Set<number>) => {
    if (!ids.size) return false
    // Invalidate pending attaches even if this tab hasn't been inserted yet.
    this.tabRevision++
    // Skip the scan when the browser confirms an optimistic close.
    if (ids.size === 1) {
      const [id] = ids
      if (!this.tabMap.has(id)) return false
    }
    const first = this.tabs.findIndex((tab) => ids.has(tab.id))
    if (first === -1) return false
    const remaining = this.tabs.slice(0, first)
    for (let index = first; index < this.tabs.length; index++) {
      const tab = this.tabs[index]
      if (ids.delete(tab.id)) {
        this.tabMap.delete(tab.id)
        if (tab.id === this.activeTabId) this.activeTabId = undefined
        continue
      }
      // Retain gaps in Safari snapshots that omit inaccessible tabs.
      const gap = isSafari ? Math.max(0, tab.index - index) : 0
      tab.index = remaining.length + gap
      remaining.push(tab)
    }
    this.tabs = remaining
    this.pruneGroupRows()
    return true
  }

  reload = () => {
    if (isSafari) return reloadTabs(this.tabs)
    this.tabs.forEach((tab) => tab.reload())
  }

  close = () => {
    browser.windows.remove(this.id)
  }

  closeWindow = this.close

  toggleSelectAll = () => {
    log.debug('toggleSelectAll')
    const { allTabSelected, matchedTabs } = this
    const { selectAll, unselectAll } = this.store.tabStore
    if (allTabSelected) {
      unselectAll(matchedTabs)
    } else {
      selectAll(matchedTabs)
    }
  }

  select = this.toggleSelectAll

  onMoved = (tabId: number, moveInfo) => {
    this.tabRevision++
    const { fromIndex, toIndex } = moveInfo
    const fromTab = this.getTab(fromIndex)
    if (!fromTab || fromTab.id !== tabId) {
      return false
    }
    if (fromIndex === toIndex) {
      return true
    }
    if (toIndex < 0 || toIndex >= this.tabs.length) {
      return false
    }
    const start = Math.min(fromIndex, toIndex)
    const end = Math.max(fromIndex, toIndex) + 1
    // A sparse Safari snapshot cannot map these native positions to array slots.
    if (
      isSafari &&
      this.tabs.slice(start, end).some((tab, i) => tab.index !== start + i)
    ) {
      return false
    }
    this.tabs.splice(fromIndex, 1)
    this.tabs.splice(toIndex, 0, fromTab)
    this.reindexTabs(start, end)
    return true
  }

  onDetached = (tabId: number, detachInfo) => {
    if (isSafari) {
      this.removeTabs(new Set([tabId]))
      return
    }
    this.tabRevision++
    const { oldPosition } = detachInfo
    const position =
      this.getTab(oldPosition)?.id === tabId
        ? oldPosition
        : this.tabs.findIndex((tab) => tab.id === tabId)
    if (position === -1) return
    this.tabs.splice(position, 1)
    this.tabMap.delete(tabId)
    if (tabId === this.activeTabId) this.activeTabId = undefined
    this.reindexTabs(position)
    this.pruneGroupRows()
  }

  private tabRevision = 0

  onAttached = async (
    tabId: number,
    { newPosition }: { newPosition: number },
  ) => {
    const revision = ++this.tabRevision
    const existing = this.getTabById(tabId)
    if (existing) return existing.index === newPosition

    const tabInfo = await browser.tabs.get(tabId).catch((): null => null)
    // A later move can invalidate the index, and a later activation can
    // invalidate the active flag even if the attached tab did not move.
    if (
      revision !== this.tabRevision ||
      !tabInfo ||
      tabInfo.windowId !== this.id ||
      tabInfo.index !== newPosition
    ) {
      return false
    }
    // A concurrent snapshot may already have applied the transfer.
    const refreshed = this.getTabById(tabId)
    if (refreshed) return refreshed.index === newPosition
    this.insertTab(new Tab(tabInfo, this.store, this))
    return true
  }

  toggleHide = (options: FocusRequestOptions = {}) => {
    if (this.hide) {
      this.store.hiddenWindowStore.showWindow(this.id)
    } else {
      this.store.hiddenWindowStore.hideWindow(this.id)
      this.store.focusStore.focus(this, options)
    }
    this.store.windowStore.markLayoutDirtyIfNeeded('window-toggle', this.id)
  }
}
