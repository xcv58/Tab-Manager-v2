import { makeAutoObservable } from 'mobx'
import { browser, getDomain, moveTabs, tabComparator } from 'libs'
import Store from 'stores'
import Tab from './Tab'

const domainKey = (domain: string, incognito?: boolean) =>
  incognito ? `\0${domain}` : domain

const sortSameDomainTabs = (tabs: Tab[]) =>
  [...tabs].sort((a, b) => tabComparator(a, b, true))

// A sort only needs the snapshot's ordering keys and the IDs for moveTabs.
// Compute the domain once, even when earlier groups require asynchronous moves.
const toSortTab = (tab: chrome.tabs.Tab) => {
  const url = tab.url ?? ''
  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    groupId: tab.groupId ?? -1,
    pinned: tab.pinned ?? false,
    title: tab.title ?? '',
    url,
    domain: getDomain(url),
  }
}

type SortTab = ReturnType<typeof toSortTab>

export default class ArrangeStore {
  store: Store

  constructor(store: Store) {
    makeAutoObservable(this)

    this.store = store
  }

  get noGroupId() {
    return this.store.tabGroupStore?.getNoGroupId?.() ?? -1
  }

  isNoGroupId = (groupId: number) => groupId === this.noGroupId

  get domainTabsMap() {
    return this.store.windowStore.tabs
      .filter((tab) => this.isNoGroupId(tab.groupId))
      .reduce((acc: { [key: string]: Tab[] }, tab) => {
        const key = domainKey(tab.domain, tab.incognito)
        acc[key] = acc[key] || []
        acc[key].push(tab)
        return acc
      }, {})
  }

  getTabsForDomain = (domain: string, incognito?: boolean) => {
    return this.domainTabsMap[domainKey(domain, incognito)] || []
  }

  getTabBlocks = (tabs: SortTab[]) => {
    const blocks: SortTab[][] = []
    for (const tab of tabs) {
      const block = blocks[blocks.length - 1]
      if (block && block[0].groupId === tab.groupId) block.push(tab)
      else blocks.push([tab])
    }
    return blocks
  }

  sortTabs = async (windowId?: number) => {
    const windows =
      windowId == null
        ? await browser.windows.getAll({ populate: true })
        : [await browser.windows.get(windowId, { populate: true })]
    await this.sortInWindow(windows)
    this.store.windowStore.markLayoutDirtyIfNeeded('arrange-change')
  }

  groupTab = async (tab: Tab) => {
    const { domain } = tab
    const tabs = this.getTabsForDomain(domain, tab.incognito)
    if (!tabs.length) {
      return
    }
    const pinned = tabs.reduce((acc, cur) => acc || cur.pinned, false)
    const sortedTabs = sortSameDomainTabs(tabs)
    const { windowId } = tab
    await moveTabs(
      sortedTabs.map((x) => ({ ...x, pinned })),
      windowId,
      0,
    )
    this.store.windowStore.markLayoutDirtyIfNeeded('arrange-change', windowId)
  }

  groupTabs = async () => {
    await Promise.all(
      Object.values(this.domainTabsMap).map(async (tabs) => {
        if (tabs.length > 1) {
          const sortedTabs = sortSameDomainTabs(tabs)
          const { windowId, pinned } = sortedTabs[0]
          await moveTabs(
            sortedTabs.map((x) => ({ ...x, pinned })),
            windowId,
          )
        }
      }),
    )
    await this.sortTabs()
  }

  sortInWindow = async (windows: chrome.windows.Window[] = []) => {
    for (const win of windows) {
      const tabs = (win.tabs ?? [])
        .map(toSortTab)
        .sort((a, b) => a.index - b.index)
      const blocks = this.getTabBlocks(tabs)
      let fromIndex = 0
      for (const block of blocks) {
        const sortedBlock = [...block].sort(tabComparator)
        const hasDiff = sortedBlock.some((tab, i) => tab.id !== block[i].id)
        if (hasDiff) await moveTabs(sortedBlock, win.id, fromIndex)
        fromIndex += block.length
      }
    }
  }
}
