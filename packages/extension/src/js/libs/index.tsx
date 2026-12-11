import { getPopupWindowBounds } from './popupWindow'
import { isSafari, canMoveTabs } from './browserCapabilities'
import browser from 'webextension-polyfill'
import log from 'libs/log'
import {
  getNewWindowMoveHint,
  getTabInsertIndex,
  planTabMove,
} from 'libs/tabMovePlan'
import {
  PRIVATE_WINDOW_FOCUS_KEY,
  PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY,
  WINDOW_LAST_FOCUSED_STORAGE_KEY,
  type WindowTimestamps,
} from './windowRecency'

export { browser }

export const NOT_POPUP = 'not_popup'
export const PRIVATE_SEARCH = 'private_search'

// The not_popup=1 query indicate current page is not opened by browser_action.
// Because the browser_action can only open without any query params.
export const popupURL = browser.runtime.getURL('popup.html') + `?${NOT_POPUP}=1`
const privatePopupURL = `${popupURL}&${PRIVATE_SEARCH}=1`
const managerPageURL = popupURL.split(/[?#]/, 1)[0]

type ManagerOriginTab = Pick<
  chrome.tabs.Tab,
  'incognito' | 'url' | 'pendingUrl'
>

const hasPrivateSearchMarker = (url?: string) => {
  if (!url || url.split(/[?#]/, 1)[0] !== managerPageURL) return false
  return new URL(url).searchParams.has(PRIVATE_SEARCH)
}

const hasPrivateSearchContext = (tab?: ManagerOriginTab) =>
  browser.extension?.inIncognitoContext ||
  (typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has(PRIVATE_SEARCH)) ||
  Boolean(
    tab?.incognito ||
    hasPrivateSearchMarker(tab?.pendingUrl) ||
    hasPrivateSearchMarker(tab?.url),
  )

export const isPrivateSearchContext = async (tab?: ManagerOriginTab) => {
  if (isSafari) return false
  if (hasPrivateSearchContext(tab)) return true
  if (tab) return tab.incognito !== false
  try {
    return (await browser.windows.getCurrent()).incognito !== false
  } catch {
    return true
  }
}

const closeIfCurrentTabIsPopup = () => {
  if (
    typeof window !== 'undefined' &&
    /^(chrome|moz|safari-web)-extension:$/.test(window.location.protocol) &&
    (!isSafari ||
      (window.location.pathname.endsWith('/popup.html') &&
        !new URLSearchParams(window.location.search).has(NOT_POPUP))) &&
    window.location.href !== popupURL &&
    window.location.href !== privatePopupURL
  ) {
    window.close()
  }
}

export const getNoun = (noun, size) => {
  if (size <= 1) {
    return noun
  }
  return noun + 's'
}

export const moveTabs = async (
  tabs,
  windowId,
  from = 0,
  checkBeforeMove?: (
    live: chrome.tabs.Tab,
    expected: chrome.tabs.Tab | undefined,
  ) => void | Promise<void>,
) => {
  if (!canMoveTabs) throw new Error('Moving tabs is unavailable in Safari.')
  if (!tabs || tabs.length === 0) {
    return
  }

  const expectedSources = checkBeforeMove
    ? new Map<number, chrome.tabs.Tab>(tabs.map((tab) => [tab.id, tab]))
    : undefined
  // Read active state from the browser: the store can be suspended during drops.
  // Keep the caller's pinned value because domain grouping can change pinning.
  const currentTabs = await Promise.all(
    tabs.map(async (tab) => {
      const current = await browser.tabs.get(tab.id)
      return { ...tab, ...current, pinned: tab.pinned ?? current?.pinned }
    }),
  )
  // Beginning means the start of each pin class. Source windows can contribute
  // unpinned tabs before pins, so place pins first without changing class order.
  const movingTabs =
    from === 0
      ? [
          ...currentTabs.filter((tab) => tab.pinned),
          ...currentTabs.filter((tab) => !tab.pinned),
        ]
      : currentTabs
  const getDestinationTabs = async () =>
    (await browser.tabs.query({ windowId }))
      .filter((tab) => tab.windowId === windowId)
      .sort((a, b) => a.index - b.index)
  let destination = await getDestinationTabs()

  const track = (tab) => {
    if (!tab || tab.windowId !== windowId) {
      return
    }
    destination = destination.filter((item) => item.id !== tab.id)
    destination.splice(tab.index, 0, tab)
  }
  const moveOne = async (tab, index) => {
    if (checkBeforeMove) {
      const live = await browser.tabs.get(tab.id)
      if (live.windowId === windowId) {
        // Firefox can adopt the other pane of a selected split on the first move.
        track(live)
        return
      }
      const checked = checkBeforeMove(live, expectedSources?.get(tab.id))
      if (checked) await checked
      tab = live
    } else {
      track(await browser.tabs.update(tab.id, { pinned: tab.pinned }))
    }
    const remaining = destination.filter((item) => item.id !== tab.id)
    const position = getTabInsertIndex(remaining, tab, index)
    const moveIndex = index === -1 && !tab.pinned ? -1 : position
    const result = await browser.tabs.move(tab.id, {
      windowId,
      index: moveIndex,
    })
    const moved = Array.isArray(result) ? result[0] : result
    if (Array.isArray(result) && !moved) {
      throw new Error(`Tab ${tab.id} was not moved to window ${windowId}`)
    }
    if (
      checkBeforeMove &&
      process.env.TARGET_BROWSER === 'firefox' &&
      tab.windowId !== windowId &&
      moved?.splitViewId != null &&
      moved.splitViewId >= 0
    ) {
      // Firefox moves both panes but returns only the requested tab. Refresh
      // both positions: moving one pane onto the other pane's index swaps them.
      destination = await getDestinationTabs()
      return
    }
    track(moved ?? { ...tab, windowId, index: position })
    // Chromium can unpin a tab when transferring it between windows.
    if (moved && moved.pinned !== tab.pinned) {
      if (checkBeforeMove)
        await checkBeforeMove(await browser.tabs.get(tab.id), moved)
      const restored = await browser.tabs.update(tab.id, {
        pinned: tab.pinned,
      })
      track(restored)
    }
    // Firefox can retain pinning but append transferred pins to the pinned
    // section instead of honoring the requested cross-window index.
    const placed = destination.find((item) => item.id === tab.id)
    if (placed && placed.index !== position) {
      if (checkBeforeMove)
        await checkBeforeMove(await browser.tabs.get(tab.id), placed)
      const repositioned = await browser.tabs.move(tab.id, {
        windowId,
        index: position,
      })
      track(Array.isArray(repositioned) ? repositioned[0] : repositioned)
    }
  }

  const deferredIds = new Set(
    movingTabs
      .filter((tab) => tab.active && tab.windowId !== windowId)
      .map((tab) => tab.id),
  )
  if (!deferredIds.size && (from === 0 || from === -1)) {
    let cursor = from
    const movedIds = new Set()
    for (let i = 0; i < movingTabs.length; i++) {
      await moveOne(
        movingTabs[i],
        from === 0 ? cursor : from === -1 ? -1 : from + i,
      )
      if (from === 0) {
        // Beginning moves can be clamped past the destination's pinned tabs.
        // Continue after the tabs already placed so that clamp keeps their order.
        movedIds.add(movingTabs[i].id)
        cursor = destination.reduce(
          (next, tab, index) => (movedIds.has(tab.id) ? index + 1 : next),
          0,
        )
      }
    }
    return
  }

  // Preserve caller order while respecting the pinned boundary, without
  // activating discarded successors when the source active tab is removed.
  const planned = planTabMove(movingTabs, destination, from)
  const pendingIds = new Set(movingTabs.map((tab) => tab.id))
  const selected = planned.filter((tab) => pendingIds.has(tab.id)).reverse()
  const order = [
    ...selected.filter((tab) => !deferredIds.has(tab.id)),
    ...selected.filter((tab) => deferredIds.has(tab.id)),
  ]
  for (const tab of order) {
    pendingIds.delete(tab.id)
    const remaining = destination.filter((item) => item.id !== tab.id)
    const next = planned
      .slice(planned.findIndex((item) => item.id === tab.id) + 1)
      .find(
        (item) =>
          !pendingIds.has(item.id) &&
          remaining.some((candidate) => candidate.id === item.id),
      )
    const index = next ? remaining.findIndex((item) => item.id === next.id) : -1
    await moveOne(tab, index)
  }
}

const getNoGroupId = () => browser.tabGroups?.TAB_GROUP_ID_NONE ?? -1

const isNoGroupId = (groupId) => {
  return groupId == null || groupId === getNoGroupId()
}

const getTabsInVisibleOrder = (tabs) => {
  return tabs.slice().sort((a, b) => {
    return (a.index ?? 0) - (b.index ?? 0)
  })
}

const getBrowserTabGroup = async (groupId) => {
  if (browser.tabGroups?.get) {
    return browser.tabGroups.get(groupId)
  }
  if (typeof chrome !== 'undefined' && chrome.tabGroups?.get) {
    return await new Promise((resolve) => {
      chrome.tabGroups.get(groupId, (group) => {
        resolve(group || null)
      })
    })
  }
  return null
}

const updateBrowserTabGroup = async (groupId, updateProperties) => {
  if (browser.tabGroups?.update) {
    return browser.tabGroups.update(groupId, updateProperties)
  }
  if (typeof chrome !== 'undefined' && chrome.tabGroups?.update) {
    return await new Promise((resolve, reject) => {
      chrome.tabGroups.update(groupId, updateProperties, (group) => {
        const lastError = chrome.runtime?.lastError
        if (lastError) {
          reject(new Error(lastError.message))
          return
        }
        resolve(group || null)
      })
    })
  }
  return null
}

const groupTabsInBrowser = async (tabIds) => {
  if (!tabIds.length) {
    return null
  }
  if (browser.tabs?.group) {
    return browser.tabs.group({ tabIds })
  }
  if (typeof chrome !== 'undefined' && chrome.tabs?.group) {
    return await new Promise((resolve, reject) => {
      chrome.tabs.group({ tabIds }, (groupId) => {
        const lastError = chrome.runtime?.lastError
        if (lastError) {
          reject(new Error(lastError.message))
          return
        }
        resolve(groupId ?? null)
      })
    })
  }
  return null
}

const ungroupTabsInBrowser = async (tabIds) => {
  if (!tabIds.length) {
    return
  }
  if (browser.tabs?.ungroup) {
    await browser.tabs.ungroup(tabIds)
    return
  }
  if (typeof chrome !== 'undefined' && chrome.tabs?.ungroup) {
    await new Promise((resolve, reject) => {
      chrome.tabs.ungroup(tabIds, () => {
        const lastError = chrome.runtime?.lastError
        if (lastError) {
          reject(new Error(lastError.message))
          return
        }
        resolve(undefined)
      })
    })
  }
}

const getSelectedGroupPlans = async (tabs) => {
  const tabsByWindowId = new Map()
  const windowIdsInOrder = []
  tabs.forEach((tab) => {
    if (!tabsByWindowId.has(tab.windowId)) {
      tabsByWindowId.set(tab.windowId, [])
      windowIdsInOrder.push(tab.windowId)
    }
    tabsByWindowId.get(tab.windowId).push(tab)
  })

  const wholeGroupPlans = []
  const partialGroupTabIds = []

  for (const windowId of windowIdsInOrder) {
    const selectedTabs = tabsByWindowId.get(windowId) || []
    const sourceTabs = getTabsInVisibleOrder(
      await browser.tabs.query({ windowId }),
    )
    const selectedIds = new Set(selectedTabs.map((tab) => tab.id))
    const seenGroupIds = new Set()

    for (const tab of selectedTabs) {
      if (isNoGroupId(tab.groupId) || seenGroupIds.has(tab.groupId)) {
        continue
      }
      seenGroupIds.add(tab.groupId)
      const selectedGroupTabs = selectedTabs.filter(
        (candidate) => candidate.groupId === tab.groupId,
      )
      const sourceGroupTabs = sourceTabs.filter(
        (candidate) => candidate.groupId === tab.groupId,
      )
      const isWholeGroup =
        sourceGroupTabs.length > 0 &&
        sourceGroupTabs.length === selectedGroupTabs.length &&
        sourceGroupTabs.every((candidate) => selectedIds.has(candidate.id))
      if (isWholeGroup) {
        wholeGroupPlans.push({
          groupId: tab.groupId,
          tabIds: selectedGroupTabs.map((candidate) => candidate.id),
          tabGroup: await getBrowserTabGroup(tab.groupId),
        })
      } else {
        partialGroupTabIds.push(
          ...selectedGroupTabs.map((candidate) => candidate.id),
        )
      }
    }
  }

  return { wholeGroupPlans, partialGroupTabIds }
}

export const createWindow = async (tabs) => {
  if (!tabs || tabs.length === 0) {
    return
  }
  // Check every tab before creating or moving anything. The popup's selection
  // may have changed since it last read the browser's tab state.
  const hydratedTabs: chrome.tabs.Tab[] = await Promise.all(
    tabs.map(({ id }) => browser.tabs.get(id)),
  )
  if (hydratedTabs.some((tab) => !tab))
    throw new Error('A selected tab is unavailable')
  const hint = getNewWindowMoveHint(hydratedTabs)
  if (hint) throw new Error(hint)
  const { wholeGroupPlans, partialGroupTabIds } =
    await getSelectedGroupPlans(hydratedTabs)
  const [firstTab, ...restTabs] = tabs
  const tabId = firstTab.id
  const win = await browser.windows.create(
    hydratedTabs[0].incognito ? { tabId, incognito: true } : { tabId },
  )
  await moveTabs(restTabs, win.id, -1)
  await ungroupTabsInBrowser(partialGroupTabIds)
  for (const plan of wholeGroupPlans) {
    const newGroupId = await groupTabsInBrowser(plan.tabIds)
    if (newGroupId == null || !plan.tabGroup) {
      continue
    }
    await updateBrowserTabGroup(newGroupId, {
      title: plan.tabGroup.title,
      color: plan.tabGroup.color,
      collapsed: plan.tabGroup.collapsed,
    })
  }
  await browser.windows.update(win.id, { focused: true })
}

export const activateTab = async (id, isBackground = false) => {
  if (!id) {
    return
  }
  const tab = await browser.tabs.get(id)
  await browser.tabs.update(tab.id, { active: true })
  await browser.windows.update(tab.windowId, { focused: true })
  if (!isBackground) {
    closeIfCurrentTabIsPopup()
  }
}

export const reloadTabs = (tabs: Array<{ id: number }>) =>
  Promise.all(tabs.map((tab) => browser.tabs.reload(tab.id)))

export const togglePinTabs = async (tabs) => {
  const sortTabs = (tabs || []).sort((a, b) => {
    if (a.windowId !== b.windowId) {
      return 0
    }
    return a.index - b.index
  })
  const pinnedTabs = sortTabs.filter((x) => x.pinned).reverse()
  const unpinnedTabs = sortTabs.filter((x) => !x.pinned)
  await Promise.all(
    [...pinnedTabs, ...unpinnedTabs].map(async ({ id, pinned }) => {
      await browser.tabs.update(id, { pinned: !pinned })
    }),
  )
}

const focusOnLastFocusedWin = async () => {
  log.debug('focusOnLastFocusedWin')
  const windows = await browser.windows.getAll({ populate: true })
  const lastFocusedWindowId = await getLastFocusedWindowId()
  if (windows.find((win) => win.id === lastFocusedWindowId)) {
    log.debug(
      'focusOnLastFocusedWin focus on valid lastFocusedWindowId:',
      lastFocusedWindowId,
    )
    return browser.windows.update(lastFocusedWindowId, { focused: true })
  }
  const win = windows.find((win) => !isSelfPopup(win))
  if (win) {
    log.debug(
      'focusOnLastFocusedWin lastFocusedWindowId is invalid, focused on the first window',
      { win, lastFocusedWindowId },
    )
    return browser.windows.update(win.id, { focused: true })
  }
  log.error(
    'focusOnLastFocusedWin lastFocusedWindowId is invalid, and no active window to focus',
  )
}

export const openOrTogglePopup = async (sourceTab?: ManagerOriginTab) => {
  if (isSafari) return browser.runtime.sendMessage({ action: 'TOGGLE-POPUP' })
  log.debug('openOrTogglePopup')
  const { _selfPopupActive } = await browser.storage.local.get({
    _selfPopupActive: false,
  })
  if (_selfPopupActive) {
    return focusOnLastFocusedWin()
  }
  const windows: chrome.windows.Window[] = await browser.windows.getAll({
    populate: true,
  })
  const origin =
    windows.find((win) => win.focused) ??
    (await browser.windows
      .getLastFocused({ populate: true })
      .catch(() => undefined))
  // The address-bar shortcut supplies no source tab. A manager tab opened
  // from Incognito can be in a regular window and still carry private context.
  const originTab = sourceTab ?? origin?.tabs?.find((tab) => tab.active)
  const privateSearch =
    hasPrivateSearchContext(originTab) ||
    (sourceTab
      ? sourceTab.incognito !== false
      : origin?.incognito !== false || !originTab)
  const url = privateSearch ? privatePopupURL : popupURL
  const win = windows.find(isSelfPopup)
  log.debug('openOrTogglePopup win:', { win })
  if (!win) {
    return openPopup(url)
  }
  log.debug('openOrTogglePopup focus popup window:', { win })
  const [tab] = win.tabs
  if ((tab.pendingUrl || tab.url) !== url) {
    await browser.tabs.update(tab.id, { url })
  }
  return browser.windows.update(win.id, { focused: true })
}

export const MAX_WIDTH = 1024
export const MAX_HEIGHT = 768
export const getInt = (number) => Math.floor(number)

export const openPopup = async (url = popupURL) => {
  log.debug('openPopup')
  const display = await browser.storage.local.get([
    'availHeight',
    'availLeft',
    'availTop',
    'availWidth',
  ])
  browser.windows.create({
    ...getPopupWindowBounds(display),
    url,
    type: 'popup',
  })
}

export const openInNewTab = () => openFullTabManager()

export const openFullTabManager = async (
  panel?: 'settings' | 'shortcuts',
  sourceTab?: ManagerOriginTab,
) => {
  const url = new URL(
    (await isPrivateSearchContext(sourceTab)) ? privatePopupURL : popupURL,
  )
  if (panel) url.searchParams.set('panel', panel)
  await browser.tabs.create({ url: url.href })
  closeIfCurrentTabIsPopup()
}

export const openURL = (url: string) => browser.tabs.create({ url })

export const isSelfPopupTab = (tab) =>
  [tab.url, tab.pendingUrl].some(
    (value) =>
      typeof value === 'string' &&
      // Panels and search fragments are still the manager. Compare only its
      // own document URL, without parsing every working tab during cycling.
      value.split(/[?#]/, 1)[0] === managerPageURL,
  )

export const isSelfPopup = ({ type, tabs = [] }) => {
  if (type === 'popup' && tabs.length === 1) {
    return isSelfPopupTab(tabs[0])
  }
  return false
}

export const notSelfPopup = (...args) => !isSelfPopup(...args)

export const setLastFocusedWindowId = async (
  lastFocusedWindowId: number,
  windowLastFocusedAt: WindowTimestamps,
  incognito = false,
) => {
  const session = browser.storage.session
  if (incognito) {
    await session?.set({
      [PRIVATE_WINDOW_FOCUS_KEY]: lastFocusedWindowId,
      [PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY]: windowLastFocusedAt,
    })
    return setSelfPopupActive(false)
  }
  await session?.remove(PRIVATE_WINDOW_FOCUS_KEY)
  return browser.storage.local.set({
    lastFocusedWindowId,
    _selfPopupActive: false,
    [WINDOW_LAST_FOCUSED_STORAGE_KEY]: windowLastFocusedAt,
  })
}

export const setSelfPopupActive = (_selfPopupActive) => {
  log.debug('setSelfPopupActive:', { _selfPopupActive })
  return browser.storage.local.set({ _selfPopupActive })
}

export const getLastFocusedWindowId = async () => {
  const privateFocus = await browser.storage.session
    ?.get(PRIVATE_WINDOW_FOCUS_KEY)
    .catch(() => undefined)
  const privateWindowId = privateFocus?.[PRIVATE_WINDOW_FOCUS_KEY]
  if (typeof privateWindowId === 'number') return privateWindowId
  try {
    const { lastFocusedWindowId } = await browser.storage.local.get({
      lastFocusedWindowId: null,
    })
    return lastFocusedWindowId
  } catch {
    return null
  }
}

export const tabComparator = (a, b) => {
  if (a.pinned ^ b.pinned) {
    return b.pinned ? 1 : -1
  }
  if (a.domain !== b.domain) {
    return a.domain.localeCompare(b.domain)
  } else if (a.url !== b.url) {
    return a.url.localeCompare(b.url)
  } else if (a.title !== b.title) {
    return a.title.localeCompare(b.title)
  }
  return a.index - b.index
}

export const windowComparator = (a, b) => {
  if (a.alwaysOnTop !== b.alwaysOnTop) {
    return b.alwaysOnTop ? 1 : -1
  }
  // if (a.tabs.length !== b.tabs.length) {
  //   return a.tabs.length - b.tabs.length
  // }
  return a.id - b.id
}

export const ItemTypes = {
  TAB: 'tab',
}

export const TOOLTIP_DELAY = 300

export const findFirstVisibleOrFirstTab = (tabs = []) =>
  findVisibleTab(tabs, 0, 1)

export const findLastVisibleOrLastTab = (tabs = []) =>
  findVisibleTab(tabs, tabs.length - 1, -1)

export const findVisibleTab = (tabs = [], index = 0, delta = 1) => {
  if (tabs.length <= 0) {
    return null
  }
  let tab = tabs[index]
  while (index < tabs.length && index >= 0) {
    if (tabs[index].isVisible) {
      tab = tabs[index]
      break
    }
    index += delta
  }
  return tab
}

const urlPattern = /.*:\/\/[^/]*/

export const getDomain = (url) => {
  const matches = url.match(urlPattern)
  if (matches) {
    return matches[0]
  }
  return url
}

export const isProduction = () => process.env.NODE_ENV === 'production'

export const writeToClipboard = (text) => navigator.clipboard.writeText(text)
