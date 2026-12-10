import { makeAutoObservable } from 'mobx'
import { browser } from 'libs'
import Store from 'stores'
import type Window from './Window'

export default class HiddenWindowsStore {
  store: Store

  constructor(store: Store) {
    makeAutoObservable(this)

    this.store = store
    this.init()
  }

  init = async () => {
    const { hiddenWindows = {} } = await browser.storage.local.get({
      hiddenWindows: {},
    })
    if (
      hiddenWindows &&
      typeof hiddenWindows === 'object' &&
      !Array.isArray(hiddenWindows)
    ) {
      this.hiddenWindows = hiddenWindows
      this.savedHiddenWindowIds = new Set(
        Object.keys(hiddenWindows).map(Number),
      )
      this.reconcilePrivateWindows(this.store.windowStore.windows)
    }
  }

  hiddenWindows: { [key: number]: boolean } = {}
  private savedHiddenWindowIds = new Set<number>()

  reconcilePrivateWindows = (windows: Window[]) => {
    if (
      windows.some(
        (win) => win.incognito && this.savedHiddenWindowIds.has(win.id),
      )
    ) {
      this.saveHiddenWindows()
    }
  }

  updateHideForAllWindows = (hide: boolean) => {
    if (hide) {
      this.hiddenWindows = Object.assign(
        {},
        ...this.store.windowStore.windows.map((x) => ({ [x.id]: true })),
      )
    } else {
      this.hiddenWindows = {}
    }
    this.store.windowStore.markLayoutDirtyIfNeeded('window-toggle')
    this.saveHiddenWindows()
  }

  toggleHideForAllWindows = () => {
    this.store.windowStore.windows.forEach((win) => {
      this.hiddenWindows[win.id] = !this.hiddenWindows[win.id]
    })
    this.store.windowStore.markLayoutDirtyIfNeeded('window-toggle')
    this.saveHiddenWindows()
  }

  hideWindow = (windowId: number) => {
    this.hiddenWindows[windowId] = true
    this.saveHiddenWindows()
  }

  showWindow = (windowId: number) => {
    if (!this.hiddenWindows[windowId]) return
    this.hiddenWindows[windowId] = false
    this.saveHiddenWindows()
  }

  saveHiddenWindows = () => {
    const hiddenWindows = Object.fromEntries(
      this.store.windowStore.windows
        .filter((win) => !win.incognito && win.id in this.hiddenWindows)
        .map((win) => [win.id, this.hiddenWindows[win.id]]),
    )
    this.savedHiddenWindowIds = new Set(Object.keys(hiddenWindows).map(Number))
    browser.storage.local.set({ hiddenWindows })
  }
}
