import { observable, makeAutoObservable } from 'mobx'
import { activateTab, browser } from 'libs'
import { isSafari } from 'libs/browserCapabilities'
import { plural } from 'libs/translation'
import Store from 'stores'
import log from 'libs/log'
import Tab from './Tab'

export default class TabStore {
  store: Store

  // A foreground refresh can expose an optimistically removed tab before its
  // native request settles. A second command should skip that pending ID.
  closingTabIds = new Set<number>()
  closeFailureHint: string | null = null

  constructor(store: Store) {
    makeAutoObservable(this, { closingTabIds: false, closeFailureHint: false })

    this.store = store
  }

  selection = observable.map()

  closeTabs = async (tabs: Tab[]) => {
    if (!tabs.length) return
    // Safari validates the entire selection's profile access and advances
    // focus only after the browser confirms removal.
    if (isSafari) return browser.tabs.remove(tabs.map((tab) => tab.id))

    const targets = tabs.filter((tab) => !this.closingTabIds.has(tab.id))
    if (!targets.length) return
    const ids = targets.map((tab) => tab.id)
    const { shortcutStore } = this.store
    if (
      this.closeFailureHint &&
      shortcutStore.combo === this.closeFailureHint
    ) {
      shortcutStore.clearCombo()
      shortcutStore.closeToast()
    }
    this.closeFailureHint = null
    ids.forEach((id) => this.closingTabIds.add(id))
    try {
      // Firefox can resolve tabs.remove even when the user chooses Stay.
      // Keep the focused row available for retry until onRemoved advances focus.
      const immediate = targets.filter(
        (tab) => tab.id !== this.store.focusStore.focusedTabId,
      )
      this.removeClosedRows(immediate)
      const failed = await Promise.all(
        targets.map(async (tab) => {
          try {
            await browser.tabs.remove(tab.id)
            return null
          } catch {
            return tab
          }
        }),
      )
      const rejected = failed.filter((tab): tab is Tab => tab !== null)
      if (rejected.length) await this.recoverFailedCloses(rejected)
    } finally {
      ids.forEach((id) => this.closingTabIds.delete(id))
    }
  }

  private removeClosedRows(tabs: Tab[]) {
    if (!tabs.length) return
    const nextFocus = this.store.prepareFocusForRemovedTabs(tabs)
    this.store.windowStore.removeTabs(tabs.map((tab) => tab.id))
    this.store.restoreDomFocusAfterRemoval(nextFocus)
  }

  recoverFailedCloses = async (rejected: Tab[]) => {
    let hint: string
    try {
      const open: { id?: number }[] = await browser.tabs.query({})
      const openIds = new Set(open.map((tab) => tab.id))
      const survivors = rejected.filter((tab) => openIds.has(tab.id))
      const closed = rejected.filter((tab) => !openIds.has(tab.id))
      this.unselectAll(closed)
      // A stale focused row will never receive another native removal event.
      this.removeClosedRows(closed)
      if (!survivors.length) return

      await this.store.windowStore.loadAllWindows({ repackPolicy: 'never' })
      hint = plural(survivors.length, {
        one: '{count} tab could not be closed.',
        other: '{count} tabs could not be closed.',
      })
    } catch (error) {
      log.warn('Could not refresh tabs after a close failed', error)
      hint = 'Couldn’t refresh your tabs. Please try again.'
    }
    this.closeFailureHint = hint
    this.store.shortcutStore.showMoveHint(hint)
  }

  get tabDescription() {
    const { size } = this.selection
    if (size === 0) {
      return 'focused tab'
    }
    if (size === 1) {
      return 'selected tab'
    }
    return 'selected tabs'
  }

  select = (tab: Tab) => {
    const { id } = tab
    if (this.selection.has(id)) {
      this.selection.delete(id)
    } else {
      this.selection.set(id, tab)
    }
  }

  selectTabsInSameContainer =
    process.env.TARGET_BROWSER === 'firefox'
      ? (tab: Tab) => {
          const tabs = this.store.windowStore.tabs.filter(
            (x) => x.cookieStoreId === tab.cookieStoreId,
          )
          if (tab.isSelected) {
            tabs.forEach((x) => this.selection.delete(x.id))
          } else {
            tabs.forEach((x) => this.selection.set(x.id, x))
          }
        }
      : () => {}

  selectAll = (tabs: Tab[]) => {
    tabs.forEach((tab) => {
      this.selection.set(tab.id, tab)
    })
  }

  invertSelect = (tabs: Tab[]) => {
    tabs.forEach(this.select)
  }

  unselectAll = (tabs?: Pick<Tab, 'id'>[]) => {
    if (!tabs) {
      return this.selection.clear()
    }
    tabs.forEach(({ id }) => this.selection.delete(id))
  }

  bulkSelct = (tab: Tab) => {
    log.debug('blukSelect:', tab)
    const { windowStore, treeStyleTabStore } = this.store
    const tabs = treeStyleTabStore?.active
      ? windowStore.windowsByColumn.flat().flatMap((win) =>
          win.hide
            ? []
            : win.rows.flatMap((row) => {
                if (row.kind !== 'tab') return []
                const visibleTab = win.getTabById(row.tabId)
                return visibleTab ? [visibleTab] : []
              }),
        )
      : windowStore.tabs
    let fromIndex = -1
    let toIndex = -1
    let index = -1
    for (let i = 0; i < tabs.length; i++) {
      const currentTab = tabs[i]
      if (currentTab.id === tab.id) {
        index = i
        continue
      }
      if (!currentTab.isSelected) {
        continue
      }
      if (index === -1) {
        fromIndex = i
      } else {
        toIndex = toIndex === -1 ? i : toIndex
      }
    }
    log.debug({ fromIndex, index, toIndex })
    if (index === -1) {
      return
    }
    if (fromIndex !== -1) {
      return this.selectAll(tabs.slice(fromIndex + 1, index + 1))
    }
    if (toIndex !== -1) {
      return this.selectAll(tabs.slice(index, toIndex))
    }
    this.select(tab)
  }

  get sources() {
    return Array.from(this.selection.values()).sort((a, b) => {
      if (a.windowId === b.windowId) {
        return a.index - b.index
      }
      return a.windowId - b.windowId
    })
  }

  // TODO: this abstraction may be useless
  activate = (tab: Tab) => {
    activateTab(tab.id)
  }

  isTabSelected = ({ id }: { id: number }) => this.selection.has(id)
}
