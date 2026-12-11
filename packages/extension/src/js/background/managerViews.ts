import {
  browser,
  getLastFocusedWindowId,
  hasLegacyPrivateSearchContext,
  isSelfPopup,
  isSelfPopupTab,
  newManagerTab,
  openPopup,
  popupURL,
  type ManagerPanel,
} from 'libs'
import log from 'libs/log'

const keyForTab = (id: number) => `privateManagerTab:${id}`
const legacyTabOrigins = new Map<number, boolean>()
let pendingLaunch = Promise.resolve()

const queueLaunch = (launch: () => Promise<void>) => {
  const next = pendingLaunch.then(launch)
  pendingLaunch = next.catch(() => {})
  return next
}

const rememberOrigin = async (tabId: number, isPrivate: boolean) => {
  const session = browser.storage.session
  if (!session) {
    legacyTabOrigins.set(tabId, isPrivate)
  } else if (isPrivate) {
    await session.set({ [keyForTab(tabId)]: true })
  } else {
    await session.remove(keyForTab(tabId))
  }
}

export const forgetManagerTab = (tabId: number) => {
  legacyTabOrigins.delete(tabId)
  void browser.storage.session
    ?.remove(keyForTab(tabId))
    .catch((error: unknown) =>
      log.warn('Could not clear private manager origin', error),
    )
}

const isPrivateOrigin = async (
  sourceTab?: chrome.tabs.Tab,
  sourceWindow?: chrome.windows.Window,
) => {
  if (browser.extension?.inIncognitoContext || sourceWindow?.incognito)
    return true
  const tab =
    sourceTab ?? sourceWindow?.tabs?.find((candidate) => candidate.active)
  if (!tab || tab.incognito !== false) return true
  if (!isSelfPopupTab(tab)) return false
  if (hasLegacyPrivateSearchContext(tab)) return true
  if (tab.id == null) return true
  const session = browser.storage.session
  if (!session) {
    const knownOrigin = legacyTabOrigins.get(tab.id)
    if (knownOrigin !== undefined) return knownOrigin
    // An older worker can lose its in-memory record. Only a profile without
    // Incognito access can safely treat an unknown manager tab as regular.
    return (await browser.extension.isAllowedIncognitoAccess()) !== false
  }
  const key = keyForTab(tab.id)
  return (await session.get(key))[key] === true
}

const getSourceWindow = (windowId?: number) =>
  windowId === undefined
    ? browser.windows.getLastFocused({ populate: true })
    : browser.windows.get(windowId, { populate: true })

export const getPrivateSearchContext = async (
  tab?: chrome.tabs.Tab,
  windowId?: number,
) => {
  // The manager document can initialize before the create API returns its ID.
  await pendingLaunch
  try {
    if (!tab && windowId === undefined) return true
    return await isPrivateOrigin(
      tab,
      tab ? undefined : await getSourceWindow(windowId),
    )
  } catch {
    return true
  }
}

export const openManagerTab = (
  panel?: ManagerPanel,
  tab?: chrome.tabs.Tab,
  windowId?: number,
) =>
  queueLaunch(async () => {
    const source = tab
      ? undefined
      : await getSourceWindow(windowId).catch(() => undefined)
    const privateOrigin = await isPrivateOrigin(tab, source).catch(() => true)
    const manager = await newManagerTab(panel)
    try {
      if (manager.id == null) throw new Error('The manager tab has no ID')
      await rememberOrigin(manager.id, privateOrigin)
    } catch (error) {
      if (manager.id != null) await browser.tabs.remove(manager.id)
      throw error
    }
  })

export const toggleManagerWindow = (tab?: chrome.tabs.Tab, windowId?: number) =>
  queueLaunch(async () => {
    const windows: chrome.windows.Window[] = await browser.windows.getAll({
      populate: true,
    })
    const manager = windows.find(isSelfPopup)
    const { _selfPopupActive } = await browser.storage.local.get({
      _selfPopupActive: false,
    })
    if (
      manager &&
      (manager.focused ||
        (_selfPopupActive && !windows.some((win) => win.focused)))
    ) {
      const returnWindowId = await getLastFocusedWindowId()
      const others = windows.filter((win) => !isSelfPopup(win))
      const target =
        others.find((win) => win.id === returnWindowId) ?? others[0]
      if (target?.id != null)
        await browser.windows.update(target.id, { focused: true })
      return
    }

    const source =
      windows.find((win) => win.id === windowId) ??
      windows.find((win) => win.focused) ??
      (tab ? undefined : await getSourceWindow(windowId).catch(() => undefined))
    const privateOrigin = await isPrivateOrigin(tab, source).catch(() => true)
    if (manager?.id != null && manager.tabs?.[0]?.id != null) {
      const managerTab = manager.tabs[0]
      const previousOrigin = await isPrivateOrigin(managerTab).catch(() => true)
      const hadLegacyMarker = hasLegacyPrivateSearchContext(managerTab)
      await rememberOrigin(managerTab.id, privateOrigin)
      if (hadLegacyMarker) {
        await browser.tabs.update(managerTab.id, {
          url: popupURL,
        })
      } else if (previousOrigin !== privateOrigin) {
        // Clear the previous document's query and apply the new context.
        await browser.tabs.reload(managerTab.id)
      }
      await browser.windows.update(manager.id, { focused: true })
      return
    }

    const created = await openPopup()
    if (created?.id == null) throw new Error('The manager window has no ID')
    try {
      const managerTab =
        created.tabs?.[0] ??
        (await browser.tabs.query({ windowId: created.id, active: true }))[0]
      if (managerTab?.id == null) throw new Error('The manager tab has no ID')
      await rememberOrigin(managerTab.id, privateOrigin)
    } catch (error) {
      await browser.windows.remove(created.id)
      throw error
    }
  })
