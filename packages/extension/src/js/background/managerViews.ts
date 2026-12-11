import {
  browser,
  getLastFocusedWindowId,
  hasLegacyPrivateSearchContext,
  hasRegularSearchContext,
  isSelfPopup,
  isSelfPopupTab,
  managerURLForOrigin,
  newManagerTab,
  openPopup,
  type ManagerPanel,
  type ManagerSearchContext,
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

const classifySearchOrigin = async (
  sourceTab?: chrome.tabs.Tab,
  sourceWindow?: chrome.windows.Window,
): Promise<ManagerSearchContext> => {
  if (browser.extension?.inIncognitoContext || sourceWindow?.incognito)
    return 'private'
  const tab =
    sourceTab ?? sourceWindow?.tabs?.find((candidate) => candidate.active)
  if (!tab || tab.incognito !== false) return 'private'
  if (!isSelfPopupTab(tab)) return 'regular'
  if (hasLegacyPrivateSearchContext(tab)) return 'private'
  if (tab.id == null) return 'private'
  const session = browser.storage.session
  const key = keyForTab(tab.id)
  const privateOrigin = session
    ? (await session.get(key))[key] === true
    : legacyTabOrigins.get(tab.id) === true
  if (privateOrigin) return 'private'
  // A private manager can outlive both its session record and the permission
  // that allowed it to open. Only a positively marked view restores search.
  if (hasRegularSearchContext(tab)) return 'regular'
  return 'unclassified'
}

const isPrivateOrigin = async (
  tab?: chrome.tabs.Tab,
  win?: chrome.windows.Window,
) => (await classifySearchOrigin(tab, win)) !== 'regular'

const getSourceWindow = (windowId?: number) =>
  windowId === undefined
    ? browser.windows.getLastFocused({ populate: true })
    : browser.windows.get(windowId, { populate: true })

export const getManagerSearchContext = async (
  tab?: chrome.tabs.Tab,
  windowId?: number,
): Promise<ManagerSearchContext> => {
  // The manager document can initialize before the create API returns its ID.
  await pendingLaunch
  try {
    if (tab) return await classifySearchOrigin(tab)
    if (windowId !== undefined) {
      const origin = await classifySearchOrigin(
        undefined,
        await getSourceWindow(windowId),
      )
      // A toolbar popup is not the legacy tab, so only that tab offers to reopen.
      if (origin === 'regular') return 'regular'
    }
  } catch {
    // Keep search ephemeral when the invoking context is unavailable.
  }
  return 'private'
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
    const manager = await newManagerTab(panel, privateOrigin)
    try {
      if (manager.id == null) throw new Error('The manager tab has no ID')
      await rememberOrigin(manager.id, privateOrigin)
    } catch (error) {
      if (manager.id != null) await browser.tabs.remove(manager.id)
      throw error
    }
  })

export const toggleManagerWindow = (
  rememberWindowFocus: (windowId: number) => Promise<void>,
  tab?: chrome.tabs.Tab,
  windowId?: number,
) =>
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
      windows.find((win) => win.id === (tab?.windowId ?? windowId)) ??
      windows.find((win) => win.focused) ??
      (tab ? undefined : await getSourceWindow(windowId).catch(() => undefined))
    const privateOrigin = await isPrivateOrigin(tab, source).catch(() => true)
    // The worker may have started while this window was already focused.
    // Record it through focus history before the standalone view takes focus.
    if (source?.id != null && !isSelfPopup(source))
      await rememberWindowFocus(source.id)
    if (manager?.id != null && manager.tabs?.[0]?.id != null) {
      const managerTab = manager.tabs[0]
      const previousOrigin = await isPrivateOrigin(managerTab).catch(() => true)
      await rememberOrigin(managerTab.id, privateOrigin)
      if (
        hasLegacyPrivateSearchContext(managerTab) ||
        hasRegularSearchContext(managerTab) !== !privateOrigin
      ) {
        // Navigating clears the previous document's query and changes its
        // search persistence mode, including for browser-created copies.
        await browser.tabs.update(managerTab.id, {
          url: managerURLForOrigin(privateOrigin),
        })
      } else if (previousOrigin !== privateOrigin) {
        await browser.tabs.reload(managerTab.id)
      }
      await browser.windows.update(manager.id, { focused: true })
      return
    }

    const created = await openPopup(privateOrigin)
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
