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
    this.setVisibility(
      Object.fromEntries(
        this.store.windowStore.windows.map(({ id }) => [id, hide]),
      ),
    )
    this.store.windowStore.markLayoutDirtyIfNeeded('window-toggle')
  }

  toggleHideForAllWindows = () => {
    this.setVisibility(
      Object.fromEntries(
        this.store.windowStore.windows.map(({ id }) => [
          id,
          !this.hiddenWindows[id],
        ]),
      ),
    )
    this.store.windowStore.markLayoutDirtyIfNeeded('window-toggle')
  }

  hideWindow = (windowId: number) => {
    this.setVisibility({ [windowId]: true })
  }

  showWindow = (windowId: number) => {
    if (!this.hiddenWindows[windowId]) return
    this.setVisibility({ [windowId]: false })
  }

  private setVisibility = (changes: typeof this.hiddenWindows) => {
    Object.assign(this.hiddenWindows, changes)
    this.updateVisibility(changes)
  }
}
