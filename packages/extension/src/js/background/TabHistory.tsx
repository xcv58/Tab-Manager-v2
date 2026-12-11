import {
  activateTab,
  forgetPrivateWindowFocus,
  setLastFocusedWindowId,
  browser,
  isSelfPopup,
  isSelfPopupTab,
  setSelfPopupActive,
} from 'libs'
import actions from 'libs/actions'
import { isSafari } from 'libs/browserCapabilities'
import log from 'libs/log'
import {
  PRIVATE_WINDOW_FOCUS_KEY,
  PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY,
  PRIVATE_WINDOW_LAST_USED_STORAGE_KEY,
  SESSION_TAB_HISTORY_KEY,
  WINDOW_LAST_FOCUSED_STORAGE_KEY,
  WINDOW_LAST_USED_STORAGE_KEY,
  mergeRecentTabHistory,
  nextWindowTimestamp,
  normalizeWindowTimestamps,
} from 'libs/windowRecency'

const STORAGE_KEY = 'tabHistory'
const MAX_HISTORY = 100

type HistoryEntry = {
  tabId: number
  windowId: number
  incognito?: boolean
}

const localFocusDefaults = {
  lastFocusedWindowId: null as number | null,
  [WINDOW_LAST_FOCUSED_STORAGE_KEY]: {},
}

const removeLocalWindowFocus = async (
  data: typeof localFocusDefaults,
  windowIds: ReadonlySet<number>,
) => {
  const timestamps = normalizeWindowTimestamps(
    data[WINDOW_LAST_FOCUSED_STORAGE_KEY],
  )
  const retained = Object.fromEntries(
    Object.entries(timestamps).filter(([id]) => !windowIds.has(Number(id))),
  )
  await Promise.all([
    Object.keys(retained).length !== Object.keys(timestamps).length
      ? browser.storage.local.set({
          [WINDOW_LAST_FOCUSED_STORAGE_KEY]: retained,
        })
      : undefined,
    data.lastFocusedWindowId != null && windowIds.has(data.lastFocusedWindowId)
      ? browser.storage.local.remove('lastFocusedWindowId')
      : undefined,
  ])
}

const getAvailableTabs = (windows: chrome.windows.Window[]) => {
  const available = new Map<number, HistoryEntry>()
  for (const win of windows) {
    if (win.id == null || isSelfPopup(win)) continue
    for (const tab of win.tabs || []) {
      if (tab.id != null && !isSelfPopupTab(tab)) {
        available.set(tab.id, {
          tabId: tab.id,
          windowId: tab.windowId ?? win.id,
          ...(win.incognito || tab.incognito ? { incognito: true } : {}),
        })
      }
    }
  }
  return available
}

export default class TabHistory {
  actionMap: { [key: string]: () => void }

  constructor() {
    const { onActivated, onFocusChanged, onRemoved } = this
    browser.tabs.onActivated.addListener(onActivated)
    if (isSafari) {
      browser.tabs.onCreated.addListener(this.onCreated)
      browser.tabs.onUpdated.addListener(this.onUpdated)
    }
    browser.tabs.onRemoved.addListener(onRemoved)
    browser.windows.onFocusChanged.addListener(onFocusChanged)
    browser.windows.onRemoved?.addListener(this.onWindowRemoved)
    this.actionMap = {
      [actions.lastActiveTab]: this.activateTab,
    }
    void this.init()
  }

  tabHistory: HistoryEntry[] = []

  private initialization?: Promise<void>

  private activationTail: Promise<unknown> = Promise.resolve()
  private observationTail: Promise<unknown> = Promise.resolve()
  private saveTail: Promise<void> = Promise.resolve()
  private prunedWindowFocusHistory = false
  private cycle: {
    entries: HistoryEntry[]
    index: number
    lastTargetId: number | null
    completedAt: number
  } | null = null

  private observe = (operation: () => Promise<void>) => {
    const observation = this.observationTail.then(async () => {
      await this.init()
      return operation()
    })
    this.observationTail = observation.catch(() => {})
    return observation
  }

  saveWindowLastUsed = (timestamps: unknown, incognito = false, prune = false) =>
    this.observe(async () => {
      const storage = incognito ? browser.storage.session : browser.storage.local
      if (!storage) return
      const key = incognito
        ? PRIVATE_WINDOW_LAST_USED_STORAGE_KEY
        : WINDOW_LAST_USED_STORAGE_KEY
      const liveWindowIds = prune
        ? new Set(
            (await browser.windows.getAll()).flatMap((win) =>
              win.id != null && Boolean(win.incognito) === incognito
                ? [win.id]
                : [],
            ),
          )
        : undefined
      const data = await storage.get({ [key]: {} })
      const current = normalizeWindowTimestamps(data[key])
      const retained = normalizeWindowTimestamps(current, liveWindowIds)
      let changed = Object.keys(retained).length !== Object.keys(current).length
      // A manager can submit a view of storage that predates another view's
      // activity. Merge timestamps and use the browser's window list to prune.
      for (const [id, timestamp] of Object.entries(
        normalizeWindowTimestamps(timestamps, liveWindowIds),
      )) {
        if ((retained[id] ?? 0) >= timestamp) continue
        retained[id] = timestamp
        changed = true
      }
      if (changed) await storage.set({ [key]: retained })
    })

  // Safari can omit an activation event when creating an already-active tab.
  private onCreated = (tab) =>
    this.observe(async () => {
      try {
        // Safari's creation payload can precede the tab becoming active.
        const current = await browser.tabs.get(tab.id)
        if (!current.active || isSelfPopupTab(current)) return
        const win = await browser.windows.get(current.windowId, {
          populate: true,
        })
        if (win.focused && !isSelfPopup(win))
          this.add({ tabId: current.id, windowId: current.windowId })
      } catch (error) {
        log.warn('Could not record newly created Safari tab', error)
      }
    })

  private onUpdated = (_id, changes, tab) => {
    // A newly opened foreground tab may gain its URL after onCreated.
    if (tab?.active && (changes.url || changes.status === 'complete'))
      return this.onCreated(tab)
  }

  rememberFocusedTab = () =>
    this.observe(async () => {
      const windows = await browser.windows.getAll({ populate: true })
      const current = windows.find((win) => win.focused)
      if (current?.id == null || isSelfPopup(current)) return
      const active = current.tabs?.find((tab) => tab.active)
      if (active?.id == null || isSelfPopupTab(active)) return
      this.add({
        tabId: active.id,
        windowId: current.id,
        incognito: current.incognito,
      })
      await this.persistWindowFocus(current, Date.now()).catch((error) => {
        log.warn('Could not remember the focused Safari window', error)
      })
    })

  // Flag to indicate if history has been loaded from storage
  loaded = false

  init = () => {
    if (!this.initialization && !this.loaded) {
      this.initialization = this.restore().finally(() => {
        this.initialization = undefined
      })
    }
    return this.initialization ?? Promise.resolve()
  }

  private restore = async () => {
    try {
      const [data, session] = await Promise.all([
        browser.storage.local.get({
          [STORAGE_KEY]: [],
          [WINDOW_LAST_USED_STORAGE_KEY]: {},
          ...localFocusDefaults,
        }),
        browser.storage.session?.get(SESSION_TAB_HISTORY_KEY),
      ])
      const stored: HistoryEntry[] = Array.isArray(data[STORAGE_KEY])
        ? data[STORAGE_KEY]
        : []
      const sessionHistory: HistoryEntry[] | undefined =
        session?.[SESSION_TAB_HISTORY_KEY]
      const restore = Array.isArray(sessionHistory)
        ? mergeRecentTabHistory(stored, sessionHistory)
        : stored
      let refreshStorage = this.tabHistory.length > 0
      const restoreTabs = restore.length > 0 || stored.length > 0
      const savedFocusIds = Object.keys(
        normalizeWindowTimestamps(data[WINDOW_LAST_FOCUSED_STORAGE_KEY]),
      ).map(Number)
      if (data.lastFocusedWindowId != null)
        savedFocusIds.push(data.lastFocusedWindowId)
      const savedLastUsed = normalizeWindowTimestamps(
        data[WINDOW_LAST_USED_STORAGE_KEY],
      )
      const lastUsedCount = Object.keys(savedLastUsed).length
      if (restoreTabs || savedFocusIds.length || lastUsedCount) {
        const windows = await browser.windows.getAll({ populate: restoreTabs })
        const regularIds = new Set(
          windows.flatMap((win) =>
            win.incognito || win.id == null ? [] : [win.id],
          ),
        )
        if (savedFocusIds.length) {
          const staleIds = new Set(
            savedFocusIds.filter((id) => !regularIds.has(id)),
          )
          if (staleIds.size) await removeLocalWindowFocus(data, staleIds)
          this.prunedWindowFocusHistory = true
        }
        if (lastUsedCount) {
          const staleEntries = Object.entries(savedLastUsed).filter(
            ([id]) => !regularIds.has(Number(id)),
          )
          if (staleEntries.length) {
            const latest = await browser.storage.local.get({
              [WINDOW_LAST_USED_STORAGE_KEY]: {},
            })
            const current = normalizeWindowTimestamps(
              latest[WINDOW_LAST_USED_STORAGE_KEY],
            )
            let changed = false
            // Only remove unchanged entries from the snapshot we classified.
            // Renderer writes wait for startup migration via observe().
            for (const [id, timestamp] of staleEntries) {
              if (current[id] !== timestamp) continue
              delete current[id]
              changed = true
            }
            if (changed)
              await browser.storage.local.set({
                [WINDOW_LAST_USED_STORAGE_KEY]: current,
              })
          }
        }
        if (restoreTabs) {
          const available = getAvailableTabs(windows)
          refreshStorage ||= this.tabHistory.length > 0
          // Live metadata classifies legacy IDs. Activations observed while
          // restoration was unavailable belong at the end of the history.
          const entries = mergeRecentTabHistory(restore, this.tabHistory)
          this.tabHistory = [...new Set(entries.map((entry) => entry?.tabId))]
            .map((id) => available.get(id))
            .filter((entry): entry is HistoryEntry => Boolean(entry))
          refreshStorage ||=
            stored.length !==
              this.tabHistory.filter((entry) => !entry.incognito).length ||
            stored.some(
              (entry) =>
                !available.has(entry?.tabId) ||
                available.get(entry.tabId)?.incognito,
            ) ||
            Array.isArray(sessionHistory)
        }
      }
      this.loaded = true
      if (refreshStorage) await this.save()
    } catch (error) {
      // Leave saved history intact. The next observation or shortcut retries
      // the read before it can write any newly observed tabs.
      log.error('Failed to load TabHistory from storage:', error)
    }
  }

  save = () => {
    if (!this.loaded) return
    const recent = this.tabHistory.slice(-MAX_HISTORY)
    const regular = this.tabHistory
      .filter((entry) => !entry.incognito)
      .slice(-MAX_HISTORY)
    this.saveTail = this.saveTail
      .then(async () => {
        const session = browser.storage.session
        await Promise.all([
          browser.storage.local.set({ [STORAGE_KEY]: regular }),
          recent.some((entry) => entry.incognito)
            ? session?.set({ [SESSION_TAB_HISTORY_KEY]: recent })
            : session?.remove(SESSION_TAB_HISTORY_KEY),
        ])
      })
      .catch((error) =>
        log.error('Failed to save TabHistory to storage:', error),
      )
    return this.saveTail
  }

  add = ({ tabId, windowId, incognito }: HistoryEntry) => {
    if (!tabId || windowId === -1) {
      return
    }
    this.remove(tabId, false) // pass false to avoid double save
    // Cycling needs IDs only. Keep the live history order/capacity intact while
    // avoiding retained URLs, titles, favicon data and other tab metadata.
    this.tabHistory.push({
      tabId,
      windowId,
      ...(incognito ? { incognito } : {}),
    })
    this.save()
  }

  remove = (tabId, shouldSave = true) => {
    const index = this.tabHistory.findIndex((x) => x.tabId === tabId)
    if (index !== -1) {
      this.tabHistory.splice(index, 1)
      if (shouldSave) {
        this.save()
      }
    }
  }

  activateTab = () => {
    // Keep rapid shortcut presses ordered while browser reads/activation await IPC.
    const requestedAt = Date.now()
    const activation = this.activationTail.then(() =>
      this.activateNextTab(requestedAt),
    )
    this.activationTail = activation.catch(() => {})
    return activation
  }

  private activateNextTab = async (requestedAt: number) => {
    await this.observationTail
    await this.init()
    const windows = await browser.windows.getAll({ populate: true })
    const available = getAvailableTabs(windows)
    this.tabHistory = this.tabHistory
      .filter((entry) => available.has(entry.tabId))
      .map((entry) => available.get(entry.tabId)!)
    const current = windows.find((win) => win.focused)
    const currentTab = current?.tabs?.find((tab) => tab.active)
    const currentId =
      currentTab && available.has(currentTab.id) ? currentTab.id : null
    let cycle = this.cycle
    if (
      !cycle ||
      requestedAt - cycle.completedAt >= 1000 ||
      currentId !== cycle.lastTargetId
    ) {
      if (currentId != null) this.add(available.get(currentId)!)
      // Browser focus/update events can reorder live history while switching.
      // Keep the burst's order fixed and wrap, rather than clamping at oldest.
      const entries = [...this.tabHistory].reverse()
      cycle = {
        entries,
        index:
          currentId == null
            ? -1
            : entries.findIndex((entry) => entry.tabId === currentId),
        lastTargetId: currentId,
        completedAt: requestedAt,
      }
      this.cycle = cycle
    }
    for (let step = 0; step < cycle.entries.length; step += 1) {
      cycle.index = (cycle.index + 1) % cycle.entries.length
      const entry = cycle.entries[cycle.index]
      if (!available.has(entry.tabId) || entry.tabId === currentId) continue
      cycle.lastTargetId = entry.tabId
      try {
        await activateTab(entry.tabId, true)
        // Give the user a full second after the async switch finishes;
        // queued shortcut presses remain in this cycle while IPC is pending.
        cycle.completedAt = Date.now()
      } catch (error) {
        this.cycle = null
        throw error
      }
      return
    }
  }

  onActivated = (activeInfo) =>
    this.observe(() => this.recordActivated(activeInfo))

  private recordActivated = async ({ tabId, windowId }) => {
    try {
      const tab = await browser.tabs.get(tabId)
      if (isSelfPopupTab(tab)) {
        this.remove(tabId)
        return
      }
      this.add({ tabId, windowId, incognito: tab.incognito })
    } catch (e) {
      // Tab might not exist anymore.
      log.warn('Failed to get tab info in onActivated:', e)
    }
  }

  private readWindowFocusHistory = async () => {
    const stored = await browser.storage.local.get({
      [WINDOW_LAST_FOCUSED_STORAGE_KEY]: {},
    })
    return normalizeWindowTimestamps(stored[WINDOW_LAST_FOCUSED_STORAGE_KEY])
  }

  private persistWindowFocus = async (
    window: chrome.windows.Window,
    focusedAt: number,
  ) => {
    const { id: windowId, incognito } = window
    if (windowId == null) return
    if (incognito) {
      // This also handles a private window that was not visible at startup.
      const local = await browser.storage.local.get(localFocusDefaults)
      await removeLocalWindowFocus(local, new Set([windowId]))
      const stored = await browser.storage.session
        ?.get(PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY)
        .catch(() => undefined)
      const timestamps = normalizeWindowTimestamps(
        stored?.[PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY],
      )
      timestamps[windowId] = nextWindowTimestamp(timestamps, focusedAt)
      await setLastFocusedWindowId(windowId, timestamps, true)
      return
    }
    const timestamps = await this.readWindowFocusHistory()
    if (!this.prunedWindowFocusHistory) {
      // A browser shutdown can leave window IDs from the previous session.
      const windows = Object.keys(timestamps).length
        ? await browser.windows.getAll().catch(() => null)
        : []
      if (windows) {
        const liveIds = new Set(
          windows.filter((win) => !win.incognito).map((win) => win.id),
        )
        for (const id of Object.keys(timestamps)) {
          if (!liveIds.has(Number(id))) delete timestamps[id]
        }
        this.prunedWindowFocusHistory = true
      }
    }
    timestamps[windowId] = nextWindowTimestamp(timestamps, focusedAt)
    await setLastFocusedWindowId(windowId, timestamps)
  }

  private onWindowRemoved = (windowId: number) =>
    this.observe(async () => {
      forgetPrivateWindowFocus(windowId)
      const session = browser.storage.session
      const focus = await session
        ?.get([
          PRIVATE_WINDOW_FOCUS_KEY,
          PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY,
        ])
        .catch(() => undefined)
      if (focus?.[PRIVATE_WINDOW_FOCUS_KEY] === windowId)
        await session.remove(PRIVATE_WINDOW_FOCUS_KEY)
      const privateTimestamps = normalizeWindowTimestamps(
        focus?.[PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY],
      )
      if (windowId in privateTimestamps) {
        delete privateTimestamps[windowId]
        await session.set({
          [PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY]: privateTimestamps,
        })
      }
      await removeLocalWindowFocus(
        await browser.storage.local.get(localFocusDefaults),
        new Set([windowId]),
      )
    })

  onFocusChanged = (windowId: number) => {
    const focusedAt = Date.now()
    return this.observe(() => this.recordFocusedWindow(windowId, focusedAt))
  }

  private recordFocusedWindow = async (windowId: number, focusedAt: number) => {
    log.debug('onFocusChanged:', { windowId })
    if (windowId < 0) {
      return setSelfPopupActive(false)
    }
    try {
      const win = await browser.windows.get(windowId, {
        populate: true,
      })
      const tab = (win?.tabs || []).find((candidate) => candidate.active)
      if (!tab) {
        log.debug('onFocusChanged does nothing since no tab')
        return setSelfPopupActive(false)
      }
      const isPopupWindow = !!win && isSelfPopup(win)
      if (isPopupWindow) {
        log.debug('onFocusChanged ignore self popup window', {
          tab,
          isPopupWindow,
        })
        return setSelfPopupActive(true)
      }
      if (!isSelfPopupTab(tab))
        this.add({
          tabId: tab.id,
          windowId,
          incognito: win.incognito || tab.incognito,
        })
      await this.persistWindowFocus(win, focusedAt)
    } catch (e) {
      log.warn('Error in onFocusChanged:', e)
    }
  }

  onRemoved = (tabId: number) => this.observe(async () => this.remove(tabId))
}
