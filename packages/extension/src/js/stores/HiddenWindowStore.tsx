import { makeAutoObservable } from 'mobx'
import { browser } from 'libs'
import log from 'libs/log'
import actions from 'libs/actions'
import Store from 'stores'
import {
  PRIVATE_HIDDEN_WINDOWS_KEY,
  readWindowVisibility,
  type WindowVisibilityUpdate,
} from 'background/windowVisibility'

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
    this.privateVisibilityLoaded = !browser.storage.session || session !== undefined
    const regularHidden = readWindowVisibility(hiddenWindows)
    this.hiddenWindows = {
      ...regularHidden,
      ...readWindowVisibility(session?.[PRIVATE_HIDDEN_WINDOWS_KEY]),
      ...this.hiddenWindows,
    }
    this.importedWindowIds = Object.keys(regularHidden).map(Number)
    this.migrateSavedVisibility()
  }

  hiddenWindows: { [key: number]: boolean } = {}
  private privateVisibilityLoaded = !browser.storage.session
  private importedWindowIds?: number[] = undefined
  private liveWindowPrivacy?: Map<number, boolean> = undefined

  reconcileWindowVisibility = (windows: chrome.windows.Window[]) => {
    const privacy = new Map<number, boolean>()
    for (const { id, incognito } of windows) {
      if (id != null) privacy.set(id, incognito === true)
    }
    this.liveWindowPrivacy = privacy
    this.migrateSavedVisibility()
  }

  private migrateSavedVisibility = () => {
    const privacy = this.liveWindowPrivacy
    const importedIds = this.importedWindowIds
    if (!privacy || !importedIds) return
    // Migrate once both startup reads are available. Later snapshots must
    // not rewrite visibility from a manager that has been open in another tab.
    this.importedWindowIds = undefined
    if (importedIds.some((id) => privacy.get(id) !== false)) {
      this.updateVisibility('migrate')
    }
  }

  private updateVisibility = (visibility: WindowVisibilityUpdate) => {
    void browser.runtime
      .sendMessage({ action: actions.updateWindowVisibility, visibility })
      .catch((error: unknown) =>
        log.warn('Could not save window visibility', error),
      )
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
    const privacy = new Map(this.liveWindowPrivacy)
    // Browser events can publish windows between complete snapshots.
    for (const { id, incognito } of this.store.windowStore.windows)
      privacy.set(id, incognito)
    for (const [id, incognito] of privacy) {
      if (!(id in this.hiddenWindows)) continue
      const target = incognito ? privateHiddenWindows : hiddenWindows
      target[id] = this.hiddenWindows[id]
    }
    this.updateVisibility({
      hiddenWindows,
      ...(this.privateVisibilityLoaded && { privateHiddenWindows }),
    })
  }
}
