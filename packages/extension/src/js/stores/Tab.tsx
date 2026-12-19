import { tabData } from 'stores/tabData'
import { isSafari } from 'libs/browserCapabilities'
import { action, computed, observable, makeObservable } from 'mobx'
import { getDomain, togglePinTabs, browser } from 'libs'
import bookmarks from 'img/chrome/bookmarks.png'
import chromeIcon from 'img/chrome/chrome.png'
import crashes from 'img/chrome/crashes.png'
import empty from 'img/chrome/empty.png'
import downloads from 'img/chrome/downloads.png'
import extensions from 'img/chrome/extensions.png'
import flags from 'img/chrome/flags.png'
import history from 'img/chrome/history.png'
import settings from 'img/chrome/settings.png'
import Store from 'stores'
import Window from './Window'
import Focusable from './Focusable'
import type { FocusRequestOptions } from './Focusable'

const FAV_ICONS = {
  bookmarks,
  chrome: chromeIcon,
  crashes,
  downloads,
  extensions,
  flags,
  history,
  settings,
}

const CHROME_PREFIX = 'chrome://'
const CHROME_EXTENSION_PREFIX = 'chrome-extension://'

// All duplicate commands use the same URL matching rules as their indicators.
export const getTabFingerprint = (
  url: string | undefined,
  ignoreHash: boolean,
  incognito = false,
) => {
  if (!url) return ''
  const fingerprint = (ignoreHash ? url.split('#')[0] : url).toLowerCase()
  return fingerprint && incognito ? `\0${fingerprint}` : fingerprint
}

export default class Tab extends Focusable {
  win: Window = null

  constructor(tab, store: Store, win: Window) {
    super(store)

    if (tabData && win) {
      tabData.bind(this, tab, win)
      this.setUrlIcon()
      return
    }

    makeObservable(this, {
      win: observable.ref,
      cookieStoreId: observable,
      groupId: observable,
      incognito: observable,
      iconUrl: observable,
      active: observable,
      pinned: observable,
      title: observable,
      ...(isSafari ? { titleUnavailable: observable } : {}),
      index: observable,
      url: observable,
      windowId: observable,
      removing: observable,
      activate: action,
      select: action,
      bulkSelect: action,
      toggleHide: action,
      toggleSelectAll: action,
      reload: action,
      focus: action,
      hover: action,
      unhover: action,
      closeDuplicatedTab: action,
      remove: action,
      groupTab: action,
      togglePin: action,
      setUrlIcon: action,
      isMatched: computed,
      isVisible: computed,
      domain: computed,
      groupTitle: computed,
      sameDomainTabs: computed,
      duplicatedTabCount: computed,
      isDuplicated: computed,
      isSelected: computed,
      query: computed,
      isHovered: observable,
      isHiddenByCollapsedGroup: computed,
      isHiddenByCollapsedTree: computed,
      treeInfo: computed,
      shouldHighlight: computed,
      fingerPrint: computed,
      closeOtherTabs: action,
      closeWindow: action,
      selectTabsInSameContainer: action,
      openSameContainerTabs: action,
      setHovered: action,
    })

    this.store = store
    Object.assign(this, tab)
    this.win = win
    this.setUrlIcon()
  }

  cookieStoreId = ''

  groupId = -1

  iconUrl = empty

  active = false

  incognito = false

  pinned = false

  title = ''

  titleUnavailable = false

  url = ''

  windowId: number = null

  removing = false

  favIconUrl = ''

  index = -1

  isHovered = false

  activate = (options: FocusRequestOptions = {}) => {
    this.store.tabStore.activate(this)
    this.focus(options)
  }

  select = (options: FocusRequestOptions = {}) => {
    this.store.tabStore.select(this)
    this.focus(options)
  }

  bulkSelect = (options: FocusRequestOptions = {}) => {
    this.store.tabStore.bulkSelct(this)
    this.focus(options)
  }

  toggleHide = () => this.win.toggleHide()

  toggleSelectAll = () => {
    if (
      this.store.tabGroupStore &&
      !this.store.tabGroupStore.isNoGroupId(this.groupId)
    ) {
      this.store.tabGroupStore.toggleSelectGroup(this.groupId)
      return
    }
    this.win.toggleSelectAll()
  }

  reload = () => browser.tabs.reload(this.id)

  focus = (options: FocusRequestOptions = {}) => {
    this.store.focusStore.focus(this, options)
  }

  hover = () => {
    this.store.hoverStore.hover(this.id)
  }

  unhover = () => this.store.hoverStore.unhover(this.id)

  setHovered = (hovered: boolean) => {
    this.isHovered = hovered
  }

  closeDuplicatedTab = () => this.store.windowStore.closeDuplicatedTab(this)

  remove = ({ preserveFocus = true }: { preserveFocus?: boolean } = {}) => {
    if (isSafari) return browser.tabs.remove(this.id)
    if (preserveFocus && this.store.focusStore.focusedTabId === this.id) {
      return this.store.tabStore.closeTabs([this])
    }
    const nextFocusedItem = preserveFocus
      ? this.store.prepareFocusForRemovedTabs([this])
      : null
    this.removing = true
    if (preserveFocus) {
      this.store.restoreDomFocusAfterRemoval(nextFocusedItem)
    }
    this.store.windowStore.removeTabs([this.id])
    browser.tabs.remove(this.id)
  }

  groupTab = () => {
    this.store.arrangeStore.groupTab(this)
  }

  togglePin = () => {
    togglePinTabs([this])
  }

  get isMatched() {
    return this.store.searchStore.matchedSet.has(this.id)
  }

  get isVisible() {
    if (this.removing) {
      return false
    }
    if (this.isHiddenByCollapsedGroup || this.isHiddenByCollapsedTree) {
      return false
    }
    return this.isMatched || this.store.userStore.showUnmatchedTab
  }

  get domain() {
    return getDomain(this.url)
  }

  get groupTitle() {
    if (
      !this.store.tabGroupStore ||
      this.store.tabGroupStore.isNoGroupId(this.groupId)
    ) {
      return ''
    }
    const tabGroup = this.store.tabGroupStore.getTabGroup(this.groupId)
    return (tabGroup && tabGroup.title) || ''
  }

  get sameDomainTabs() {
    return this.store.arrangeStore.getTabsForDomain(this.domain, this.incognito)
  }

  get isDuplicated() {
    return this.store.windowStore.tabFingerprintMap[this.fingerPrint] > 1
  }

  get duplicatedTabCount() {
    return this.store.windowStore.tabFingerprintMap[this.fingerPrint] || 0
  }

  get isSelected() {
    return this.store.tabStore.selection.has(this.id)
  }

  get query() {
    return this.store.searchStore.tabHighlightQuery
  }

  get searchMatchMode() {
    return this.store.searchStore.tabHighlightMatchMode
  }

  get isHiddenByCollapsedGroup() {
    if (
      !this.store.tabGroupStore ||
      this.store.tabGroupStore.isNoGroupId(this.groupId)
    ) {
      return false
    }
    const tabGroup = this.store.tabGroupStore.getTabGroup(this.groupId)
    if (!tabGroup || !tabGroup.collapsed) {
      return false
    }
    if (this.store.searchStore.queryActive && this.isMatched) {
      return false
    }
    return true
  }

  get treeInfo() {
    return this.store.treeStyleTabStore?.getTreeInfo(this.id) || null
  }

  // Mirrors Tree Style Tab: descendants of a collapsed tab are hidden, except
  // search matches, which stay reachable like matches in collapsed groups.
  get isHiddenByCollapsedTree() {
    if (!this.store.treeStyleTabStore?.isHiddenByCollapsedTree(this.id)) {
      return false
    }
    if (this.store.searchStore.queryActive && this.isMatched) {
      return false
    }
    return true
  }

  toggleTreeCollapsed = () => {
    void this.store.treeStyleTabStore?.toggleTreeCollapsed(this.id)
  }

  get shouldHighlight() {
    if (this.isSelected || !this.isMatched) {
      return false
    }
    return (
      this.isFocused ||
      (this.active &&
        (this.win?.lastFocused ||
          this.store.userStore.highlightActiveTabsInAllWindows))
    )
  }

  get fingerPrint() {
    return getTabFingerprint(
      this.url,
      this.store.userStore.ignoreHash,
      this.incognito,
    )
  }

  setUrlIcon = async () => {
    const { url, favIconUrl } = this
    if (!url) {
      return
    }
    const { host } = new window.URL(url)
    if (url.startsWith(CHROME_PREFIX)) {
      this.iconUrl = FAV_ICONS[host] || this.iconUrl
    } else if (url.startsWith(CHROME_EXTENSION_PREFIX) && browser.management) {
      const { icons } = await browser.management.get(host)
      this.iconUrl = ([...(icons || [])].pop() || {}).url || this.iconUrl
    } else {
      this.iconUrl = favIconUrl || this.iconUrl
    }
  }

  closeOtherTabs = () => {
    const others = this.win.tabs.filter((tab) => tab.id !== this.id)
    return this.store.tabStore.closeTabs(others)
  }

  closeWindow = () => this.win.closeWindow()

  selectTabsInSameContainer =
    process.env.TARGET_BROWSER === 'firefox'
      ? () => {
          this.store.tabStore.selectTabsInSameContainer(this)
        }
      : () => {}

  openSameContainerTabs =
    process.env.TARGET_BROWSER === 'firefox'
      ? () => {
          this.store.containerStore.openSameContainerTabs(this)
        }
      : () => {}
}
