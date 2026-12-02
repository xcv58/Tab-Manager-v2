import { isSafari } from 'libs/browserCapabilities'
import { makeAutoObservable } from 'mobx'
import { reloadTabs, togglePinTabs, writeToClipboard } from 'libs'
import { plural, t } from 'libs/translation'
import {
  createTabExportRecords,
  downloadTabExport,
  formatTabExport,
  TabCopyFormat,
  TabFileFormat,
} from 'libs/tabExport'
import log from 'libs/log'
import WindowStore from 'stores/WindowStore'
import SearchStore from 'stores/SearchStore'
import TabStore from 'stores/TabStore'
import ArrangeStore from 'stores/ArrangeStore'
import DragStore from 'stores/DragStore'
import ShortcutStore from 'stores/ShortcutStore'
import ActionStore from 'stores/ActionStore'
import UserStore from 'stores/UserStore'
import HoverStore from 'stores/HoverStore'
import HiddenWindowStore from 'stores/HiddenWindowStore'
import FocusStore from 'stores/FocusStore'
import TabGroupStore from './TabGroupStore'
import ContainerStore from './ContainerStore'
import TreeStyleTabStore from './TreeStyleTabStore'

import Tab from './Tab'
import TabGroupRow from './TabGroupRow'
import Window from './Window'
import Focusable from './Focusable'

function canRestoreRowFocus(previousRow: HTMLElement | null) {
  if (typeof document === 'undefined') return false
  const doc = previousRow?.ownerDocument ?? document
  const active = doc.activeElement
  return (
    !active ||
    active === doc.body ||
    active === doc.documentElement ||
    !!previousRow?.contains(active)
  )
}

export default class Store {
  windowStore: WindowStore

  tabStore: TabStore

  arrangeStore: ArrangeStore

  dragStore: DragStore

  actionStore: ActionStore

  shortcutStore: ShortcutStore

  userStore: UserStore

  hoverStore: HoverStore

  searchStore: SearchStore

  hiddenWindowStore: HiddenWindowStore

  focusStore: FocusStore

  tabGroupStore

  containerStore

  treeStyleTabStore: TreeStyleTabStore | undefined

  constructor() {
    makeAutoObservable(this)

    this.windowStore = new WindowStore(this)
    this.tabStore = new TabStore(this)
    this.arrangeStore = new ArrangeStore(this)
    this.dragStore = new DragStore(this)
    this.actionStore = new ActionStore(this)
    this.shortcutStore = new ShortcutStore(this)
    this.userStore = new UserStore(this)
    this.hoverStore = new HoverStore(this)
    this.searchStore = new SearchStore(this)
    this.hiddenWindowStore = new HiddenWindowStore(this)
    this.focusStore = new FocusStore(this)
    if (
      process.env.TARGET_BROWSER === 'firefox' ||
      process.env.TARGET_BROWSER === 'chrome' ||
      process.env.TARGET_BROWSER === 'safari'
    ) {
      this.tabGroupStore = new TabGroupStore(this)
    }
    if (process.env.TARGET_BROWSER === 'firefox') {
      this.containerStore = new ContainerStore(this)
      this.treeStyleTabStore = new TreeStyleTabStore(this)
    }
  }

  remove = () => {
    return this.tabStore.closeTabs(this._getFocusedOrSelectedTab())
  }

  prepareFocusForRemovedTabs = (tabsToRemove: Tab[]) => {
    const initialFocusedItem = this.focusStore.focusedItem
    if (!this._isItemAffectedByTabs(initialFocusedItem, tabsToRemove)) {
      return null
    }

    // Search results restore against their actual filtered order after React
    // removes the row. Lite popups do not mount any workspace nodeRefs.
    if (
      this.focusStore.focusedSurface === 'search' &&
      this.searchStore.resultFocusController?.hasFocus()
    )
      return null

    const {
      grid,
      columnIndex,
      targetColumn: columnItems = [],
    } = this.focusStore.getGridState(initialFocusedItem)
    const focusedIndex = columnItems.findIndex(
      (item) => item === initialFocusedItem,
    )
    if (focusedIndex === -1) {
      this.focusStore.defocus()
      return null
    }

    const nextFocusedItem =
      columnItems
        .slice(focusedIndex + 1)
        .find((item) => !this._isItemAffectedByTabs(item, tabsToRemove)) ||
      columnItems
        .slice(0, focusedIndex)
        .reverse()
        .find((item) => !this._isItemAffectedByTabs(item, tabsToRemove)) ||
      this._findNextFocusableItemInOtherColumns(
        grid,
        columnIndex,
        initialFocusedItem,
        tabsToRemove,
      ) ||
      null

    if (!nextFocusedItem) {
      this.focusStore.defocus()
      return null
    }

    // The workspace remembers a row while a dialog or toolbar owns DOM focus.
    const previousRow = initialFocusedItem.nodeRef?.current ?? null
    const restoreFocus = canRestoreRowFocus(previousRow)
    this.focusStore.focus(nextFocusedItem, {
      origin: 'keyboard',
      reveal: restoreFocus,
      moveDomFocus: false,
    })
    return restoreFocus ? { item: nextFocusedItem, previousRow } : null
  }

  _findNextFocusableItemInOtherColumns = (
    grid: Focusable[][],
    currentColumnIndex: number,
    focusedItem: Focusable,
    tabsToRemove: Tab[],
  ) => {
    const baseTop = this.windowStore.getItemLayout(focusedItem)?.top ?? 0
    const getBestItemForColumn = (column: Focusable[]) => {
      let bestItem: Focusable | null = null
      let bestDistance = Number.POSITIVE_INFINITY

      for (const item of column) {
        if (this._isItemAffectedByTabs(item, tabsToRemove)) {
          continue
        }
        const top = this.windowStore.getItemLayout(item)?.top ?? baseTop
        const distance = Math.abs(top - baseTop)
        if (distance < bestDistance) {
          bestItem = item
          bestDistance = distance
        }
      }

      return bestItem
    }

    for (let offset = 1; offset < grid.length; offset += 1) {
      const rightColumn = grid[currentColumnIndex + offset]
      const rightItem =
        rightColumn && rightColumn.length
          ? getBestItemForColumn(rightColumn)
          : null
      if (rightItem) {
        return rightItem
      }

      const leftColumn = grid[currentColumnIndex - offset]
      const leftItem =
        leftColumn && leftColumn.length
          ? getBestItemForColumn(leftColumn)
          : null
      if (leftItem) {
        return leftItem
      }
    }

    return null
  }

  restoreDomFocusAfterRemoval = (
    target: { item: Focusable; previousRow: HTMLElement | null } | null,
  ) => {
    if (!target || typeof window === 'undefined') {
      return
    }
    const { item, previousRow } = target
    const restoreWhenReady = (attempt = 0) => {
      if (this.searchStore.typing || !canRestoreRowFocus(previousRow)) return
      if (this.focusStore.focusedItem === item) {
        if (!item.nodeRef?.current) {
          if (attempt < 10) {
            window.requestAnimationFrame(() => restoreWhenReady(attempt + 1))
          }
          return
        }
        this.focusStore.focus(item, {
          origin: 'keyboard',
          moveDomFocus: true,
          reveal: true,
        })
      }
    }
    window.requestAnimationFrame(() => restoreWhenReady())
  }

  reload = () => {
    const { selection, unselectAll } = this.tabStore
    let tabsToReload: Tab[] = []
    if (selection.size > 0) {
      tabsToReload = this.tabStore.sources
    } else {
      tabsToReload = this._getFocusedOrSelectedTab()
    }
    if (isSafari) return reloadTabs(tabsToReload).then(() => unselectAll())
    unselectAll()
    tabsToReload.forEach((x) => x.reload())
  }

  togglePin = async () => {
    const { focusedItem } = this.focusStore
    const { selection, unselectAll } = this.tabStore
    if (selection.size === 0 && focusedItem) {
      log.debug('togglePin for focusedItem:', { focusedItem })
      const tabs = this._getFocusedOrSelectedTab()
      if (tabs.length) {
        await togglePinTabs(tabs)
      }
    } else {
      await togglePinTabs([...selection.values()])
      unselectAll()
    }
  }

  get hasFocusedOrSelectedTab() {
    return (
      this.tabStore.selection.size > 0 ||
      this._getFocusedOrSelectedTab().length > 0
    )
  }

  _getFocusedOrSelectedTab = () => {
    const { sources } = this.tabStore
    if (sources.length) {
      return sources
    }
    const { focusedItem } = this.focusStore
    if (!focusedItem) {
      return []
    }
    if (focusedItem instanceof Tab) {
      return [focusedItem]
    }
    if (focusedItem instanceof TabGroupRow) {
      return this.tabGroupStore?.getTabsForGroup?.(focusedItem.groupId) || []
    }
    if (focusedItem instanceof Window) {
      return focusedItem.tabs
    }
    return []
  }

  _isItemAffectedByTabs = (item: Focusable | null, tabs: Tab[]) => {
    if (!item || !tabs.length) {
      return false
    }
    const tabIds = new Set(tabs.map((tab) => tab.id))
    if (item instanceof Tab) {
      return tabIds.has(item.id)
    }
    if (item instanceof TabGroupRow) {
      const groupTabIds = new Set(
        this.tabGroupStore
          ?.getTabsForGroup?.(item.groupId)
          ?.map((tab) => tab.id) || [],
      )
      return (
        groupTabIds.size > 0 &&
        Array.from(groupTabIds).every((tabId) => tabIds.has(tabId))
      )
    }
    return false
  }

  _isFocusedItemAffectedByTabs = (tabs: Tab[]) => {
    return this._isItemAffectedByTabs(this.focusStore.focusedItem, tabs)
  }

  getTabExportRecords = (tabs: Tab[]) =>
    createTabExportRecords(
      tabs,
      this.windowStore.windows,
      this.tabGroupStore.tabGroupMap,
    )

  copyTabs = async (tabs: Tab[], format: TabCopyFormat) => {
    if (!tabs.length) return
    const text = formatTabExport(this.getTabExportRecords(tabs), format)
    await writeToClipboard(text)
    const scope = plural(tabs.length, {
      one: '{count} tab',
      other: '{count} tabs',
    })
    const oneTab = tabs.length === 1
    const message =
      format === 'url'
        ? t(oneTab ? 'Copied URL of {scope}' : 'Copied URLs of {scope}', {
            scope,
          })
        : format === 'title'
          ? t(oneTab ? 'Copied title of {scope}' : 'Copied titles of {scope}', {
              scope,
            })
          : format === 'title-url'
            ? t(
                oneTab
                  ? 'Copied title and URL of {scope}'
                  : 'Copied titles and URLs of {scope}',
                { scope },
              )
            : t('Copied {scope} as {format}', {
                scope,
                format:
                  format === 'markdown' ? 'Markdown' : format.toUpperCase(),
              })
    this.actionStore.showFeedback(message)
  }

  exportTabs = (tabs: Tab[], format: TabFileFormat) => {
    if (!tabs.length) return
    const text = formatTabExport(this.getTabExportRecords(tabs), format)
    downloadTabExport(text, format)
    this.actionStore.showFeedback(
      t('Exported {scope} as {format}', {
        scope: plural(tabs.length, {
          one: '{count} tab',
          other: '{count} tabs',
        }),
        format: format === 'markdown' ? 'Markdown' : format.toUpperCase(),
      }),
    )
  }

  copyTabsInfo = async ({ includeTitle = false, delimiter = '\n' } = {}) => {
    const tabs = this._getFocusedOrSelectedTab()
    if (!tabs.length) return
    if (delimiter === '\n')
      return this.copyTabs(tabs, includeTitle ? 'title-url' : 'url')
    await writeToClipboard(
      this.getTabExportRecords(tabs)
        .map((tab) => tab.url)
        .join(delimiter),
    )
    this.actionStore.showFeedback(
      t('Copied URLs of {scope}', {
        scope: plural(tabs.length, {
          one: '{count} tab',
          other: '{count} tabs',
        }),
      }),
    )
  }
}
