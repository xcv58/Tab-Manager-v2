import { makeAutoObservable } from 'mobx'
import { browser } from 'libs'
import log from 'libs/log'
import Store from 'stores'
import type Window from './Window'

const PRIVATE_HIDDEN_WINDOWS_KEY = 'privateHiddenWindows'

export default class HiddenWindowsStore {
  store: Store

  constructor(store: Store) {
    makeAutoObservable(this)

    this.store = store
    this.init()
  }

  init = async () => {
    const [{ hiddenWindows }, session] = await Promise.all([
      browser.storage.local.get({ hiddenWindows: {} }),
      browser.storage.session
        ?.get(PRIVATE_HIDDEN_WINDOWS_KEY)
        .catch(() => undefined),
    ])
    const validEntries = (value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).filter(
              ([, hidden]) => typeof hidden === 'boolean',
            ),
          )
        : {}
    const regularHidden = validEntries(hiddenWindows)
    this.hiddenWindows = {
      ...regularHidden,
      ...validEntries(session?.[PRIVATE_HIDDEN_WINDOWS_KEY]),
      ...this.hiddenWindows,
    }
    this.savedHiddenWindowIds = new Set(Object.keys(regularHidden).map(Number))
    this.reconcilePrivateWindows(this.store.windowStore.windows)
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
    const hiddenWindows: typeof this.hiddenWindows = {}
    const privateHiddenWindows: typeof this.hiddenWindows = {}
    for (const { id, incognito } of this.store.windowStore.windows) {
      if (!(id in this.hiddenWindows)) continue
      const target = incognito ? privateHiddenWindows : hiddenWindows
      target[id] = this.hiddenWindows[id]
    }
    this.savedHiddenWindowIds = new Set(Object.keys(hiddenWindows).map(Number))
    browser.storage.local.set({ hiddenWindows })
    void browser.storage.session
      ?.set({
        [PRIVATE_HIDDEN_WINDOWS_KEY]: privateHiddenWindows,
      })
      .catch((error: unknown) =>
        log.warn('Could not save private window visibility', error),
      )
  }
}
