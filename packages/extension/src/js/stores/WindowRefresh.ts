import { browser, isSelfPopup } from 'libs'
import type Window from './Window'
import type Tab from './Tab'

// One temporary read across a set of known windows. No tab data survives the
// request. Verify the entire set before transferring any of the live models.
export default class WindowRefresh {
  readonly ids: Set<number>
  readonly expected = new Set<number>()
  readonly replaced = new Set<number>()
  revision = 0
  needsFullRead = false
  promise?: Promise<void>

  constructor(ids: number[]) {
    this.ids = new Set(ids)
  }

  changed(windowId: number, suspended: boolean) {
    if (this.ids.has(windowId)) this.revision++
    // Normal handlers update unrelated windows immediately. A drag suspends
    // those handlers, so it cannot safely discard an event outside its scope.
    else if (suspended) this.needsFullRead = true
  }

  async read() {
    return Promise.all(
      Array.from(this.ids, (id) => browser.windows.get(id, { populate: true })),
    )
  }

  prepare(windows: Window[], snapshots: chrome.windows.Window[]) {
    const targets = windows.filter((win) => this.ids.has(win.id))
    if (targets.length !== this.ids.size || snapshots.length !== targets.length)
      return
    const owners = new Map(targets.map((win) => [win.id, win]))
    const existing = new Map<number, Tab>()
    for (const win of targets) {
      for (const tab of win.tabs) existing.set(tab.id, tab)
    }
    const seen = new Set<number>()
    const updates = []
    for (const info of snapshots) {
      const win = owners.get(info?.id)
      if (
        !win ||
        !info.tabs?.length ||
        info.type !== win.type ||
        Boolean(info.incognito) !== win.incognito ||
        isSelfPopup({ type: info.type, tabs: info.tabs })
      )
        return
      owners.delete(win.id)
      let active = false
      for (const [index, tab] of info.tabs.entries()) {
        if (
          tab.id == null ||
          seen.has(tab.id) ||
          (active && tab.active) ||
          tab.windowId !== win.id ||
          tab.index !== index ||
          Boolean(tab.incognito) !== win.incognito
        )
          return
        if (tab.active) active = true
        const old = existing.get(tab.id)
        if (old) {
          if (old.win.incognito !== win.incognito) return
        } else if (
          windows.some(
            (other) => !this.ids.has(other.id) && other.getTabById(tab.id),
          )
        ) {
          // Another live owner means we missed part of a transfer.
          return
        }
        seen.add(tab.id)
      }
      updates.push({ win, info })
    }
    // A missing tab could have moved to a third window. Only an explicit
    // replacement allows us to retire it without checking all windows.
    for (const id of existing.keys()) {
      if (!seen.has(id) && !this.replaced.has(id)) return
    }
    for (const removed of this.replaced) if (seen.has(removed)) return
    for (const expected of this.expected) if (!seen.has(expected)) return
    return { existing, updates }
  }
}
