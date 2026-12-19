import type Tab from './Tab'
import type Window from './Window'

// Only the local workspace comparison aliases this module. Keep the shipping
// model and the browser's event/snapshot arbitration unchanged.
export interface TabData {
  bind(tab: Tab, info: chrome.tabs.Tab, win: Window): void
  read(win: Window, tabs: chrome.tabs.Tab[]): void
  update(tab: Tab, info: Tab): void
  activate(win: Window, id: number): void
  remove(win: Window, ids: Set<number>): void
  move(win: Window, id: number, from: number, to: number): void
}

export const tabData: TabData | undefined = undefined
