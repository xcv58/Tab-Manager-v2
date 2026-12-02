import { isSafari } from 'libs/browserCapabilities'
import { insertTabAtNativeIndex } from './insertTabAtNativeIndex'

type TabUpdate = chrome.tabs.OnUpdatedInfo & { titleUnavailable?: boolean }

// Events can arrive after the browser captures a populated window list but
// before Sync applies it. Keep this data only for the lifetime of that read.
export default class WindowSnapshotChanges {
  created = new Map<number, chrome.tabs.Tab[]>()
  updated = new Map<number, Map<number, TabUpdate>>()
  activated = new Map<number, number>()

  recordCreated(tab: chrome.tabs.Tab) {
    const tabs = this.created.get(tab.windowId) || []
    tabs.push({ ...tab })
    this.created.set(tab.windowId, tabs)
    if (tab.active) this.activated.set(tab.windowId, tab.id)
  }

  recordUpdated(windowId: number, tabId: number, change: TabUpdate) {
    const updates = this.updated.get(windowId) || new Map<number, TabUpdate>()
    updates.set(tabId, { ...updates.get(tabId), ...change })
    this.updated.set(windowId, updates)
  }

  apply(windows: chrome.windows.Window[]): chrome.windows.Window[] | undefined {
    if (!this.created.size && !this.updated.size && !this.activated.size)
      return windows
    // A tab event alone cannot tell us whether a new window is a popup or an
    // app window. Let the caller fetch its complete browser metadata.
    const windowIds = new Set(windows.map((win) => win.id))
    for (const id of this.created.keys()) {
      if (!windowIds.has(id)) return undefined
    }

    return windows.map((win) => {
      const created = this.created.get(win.id)
      const updated = this.updated.get(win.id)
      const activeId = this.activated.get(win.id)
      if (!created && !updated && activeId === undefined) return win
      let tabs = win.tabs || []
      if (created) {
        const ids = new Set(tabs.map((tab) => tab.id))
        const missing = created.filter((tab) => {
          if (ids.has(tab.id)) return false
          ids.add(tab.id)
          return true
        })
        if (missing.length) {
          tabs = [...tabs].sort((a, b) => a.index - b.index)
          if (isSafari) {
            // The browser snapshot and recorded events may both be reused.
            tabs = tabs.map((tab) => ({ ...tab }))
            for (const tab of missing) insertTabAtNativeIndex(tabs, { ...tab })
          } else {
            for (const tab of missing) tabs.splice(tab.index, 0, tab)
            tabs = tabs.map((tab, index) =>
              tab.index === index ? tab : { ...tab, index },
            )
          }
        }
      }
      return {
        ...win,
        tabs: tabs.map((tab) => {
          const change = updated?.get(tab.id)
          const active =
            activeId === undefined ? tab.active : tab.id === activeId
          return change || active !== tab.active
            ? { ...tab, ...change, active }
            : tab
        }),
      }
    })
  }
}
