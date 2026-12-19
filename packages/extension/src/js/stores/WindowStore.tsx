import { isSafari } from 'libs/browserCapabilities'
import { safariState } from 'safari/state'
import { makeAutoObservable, runInAction } from 'mobx'
import {
  browser,
  moveTabs,
  getLastFocusedWindowId,
  notSelfPopup,
  windowComparator,
  isSelfPopup,
  isSelfPopupTab,
} from 'libs'
import actions from 'libs/actions'
import log from 'libs/log'
import { getWindowRowHeight } from 'libs/layoutMetrics'
import { getNewWindowMoveHint } from 'libs/tabMovePlan'
import {
  getTabLabel,
  normalizeWindowLabel,
  WINDOW_LABEL_STORAGE_PREFIX,
  windowLabelStorageKey,
} from 'libs/windowLabel'
import {
  PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY,
  PRIVATE_WINDOW_LAST_USED_STORAGE_KEY,
  SESSION_TAB_HISTORY_KEY,
  WINDOW_LAST_FOCUSED_STORAGE_KEY,
  WINDOW_LAST_USED_STORAGE_KEY,
  mergeRecentTabHistory,
  nextWindowTimestamp,
  normalizeWindowTimestamps,
  type WindowTimestamps,
} from 'libs/windowRecency'
import Window from 'stores/Window'
import WindowSnapshotChanges from './WindowSnapshotChanges'
import WindowRefresh from './WindowRefresh'
import Tab, { getTabFingerprint } from 'stores/Tab'
import Store from 'stores'
import debounce from 'lodash.debounce'
import Focusable from './Focusable'
import type { FocusOrigin } from './Focusable'
import TabGroupRow from './TabGroupRow'

export type VirtualizedWindowLayout = {
  windowId: number
  columnIndex: number
  top: number
  bottom: number
  height: number
}

export type VirtualizedColumnLayout = {
  columnIndex: number
  left: number
  right: number
  width: number
  height: number
  windows: VirtualizedWindowLayout[]
  renderedWindows: VirtualizedWindowLayout[]
}

export type VisibleRowRange = {
  start: number
  end: number
}

export type VirtualizedItemLayout = {
  columnIndex: number
  left: number
  right: number
  top: number
  bottom: number
  windowId: number
}

export type VisibleRowCountSnapshot = Array<{
  windowId: number
  visibleLength: number
}>

type LayoutRepackReason =
  | 'manual'
  | 'resize'
  | 'window-change'
  | 'settings-change'
  | 'search-change'
  | 'filter-change'
  | 'initial-load'
  | 'sync'
  | 'visibility-hidden'
  | 'visibility-visible'
  | 'window-blur'
  | 'window-focus'

type LayoutDirtyReason =
  | 'group-toggle'
  | 'window-toggle'
  | 'group-browser-event'
  | 'tab-browser-event'
  | 'drag-drop'
  | 'arrange-change'
  | 'window-browser-event'

type LoadRepackPolicy = 'always' | 'if-clean' | 'never'

type LoadAllWindowsOptions = {
  repackPolicy?: LoadRepackPolicy
  reason?: LayoutRepackReason | LayoutDirtyReason
  preserveWindowOrder?: boolean
}

type MarkWindowLastUsedOptions = {
  markLayoutDirty?: boolean
}

const WINDOW_TAB_HISTORY_STORAGE_KEY = 'tabHistory'

const mergeWindowLastUsedAt = (
  left: WindowTimestamps,
  right: WindowTimestamps,
): WindowTimestamps => {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  return Array.from(keys).reduce((result, windowId) => {
    const leftTimestamp = Number(left[windowId])
    const rightTimestamp = Number(right[windowId])
    const timestamp = Math.max(
      Number.isFinite(leftTimestamp) ? leftTimestamp : 0,
      Number.isFinite(rightTimestamp) ? rightTimestamp : 0,
    )
    if (Number.isFinite(timestamp) && timestamp > 0) {
      result[windowId] = timestamp
    }
    return result
  }, {} as WindowTimestamps)
}

const getWindowOrderFromTabHistory = (
  value: unknown,
  liveWindowIds: ReadonlySet<number>,
): number[] => {
  if (!Array.isArray(value)) {
    return []
  }

  const windowIds = new Set<number>()
  for (let index = value.length - 1; index >= 0; index -= 1) {
    const entry = value[index]
    if (!entry || typeof entry !== 'object' || isSelfPopupTab(entry)) {
      continue
    }
    const windowId = Number((entry as { windowId?: unknown }).windowId)
    if (liveWindowIds.has(windowId)) {
      windowIds.add(windowId)
    }
  }
  return [...windowIds]
}

export default class WindowsStore {
  store: Store

  constructor(store: Store) {
    makeAutoObservable(this, { updateAllWindows: false })

    this.store = store
  }

  didMount = () => {
    if (this.windowListenersBound) {
      return
    }
    browser.windows.onCreated.addListener(this.onWindowsCreated)
    browser.windows.onFocusChanged.addListener(this.onFocusChanged)

    browser.tabs.onActivated.addListener(this.onActivated)
    browser.tabs.onAttached.addListener(this.onAttached)
    browser.tabs.onCreated.addListener(this.onCreated)
    browser.tabs.onDetached.addListener(this.onDetached)
    browser.tabs.onMoved.addListener(this.onMoved)
    browser.tabs.onRemoved.addListener(this.onRemoved)
    browser.tabs.onUpdated.addListener(this.onUpdated)

    browser.tabs.onReplaced.addListener(this.onReplaced)
    this.windowListenersBound = true
    if (this.canLabelWindows) {
      browser.storage.session.onChanged.addListener(this.onWindowLabelsChanged)
      void this.loadWindowLabels()
    }
    this.bindLifecycleLayoutRefresh()
    if (!this.initialWindowLoadStarted) {
      this.initialWindowLoadPromise = this.loadInitialWindowsAfterSettings()
      void this.initialWindowLoadPromise
    }
  }

  loadInitialWindowsAfterSettings = async () => {
    await this.store.userStore?.initPromise
    if (!this.windowListenersBound || this.initialWindowLoadStarted) {
      return
    }
    await this.getAllWindows()
  }

  willUnmount = () => {
    if (!this.windowListenersBound) {
      return
    }
    browser.windows.onCreated.removeListener(this.onWindowsCreated)
    browser.windows.onFocusChanged.removeListener(this.onFocusChanged)

    browser.tabs.onActivated.removeListener(this.onActivated)
    browser.tabs.onAttached.removeListener(this.onAttached)
    browser.tabs.onCreated.removeListener(this.onCreated)
    browser.tabs.onDetached.removeListener(this.onDetached)
    browser.tabs.onMoved.removeListener(this.onMoved)
    browser.tabs.onRemoved.removeListener(this.onRemoved)
    browser.tabs.onUpdated.removeListener(this.onUpdated)
    browser.tabs.onReplaced.removeListener(this.onReplaced)
    this.windowRefresh = undefined
    this.acceptedFocusRequestId = ++this.focusRequestId
    this.updateAllWindows.cancel()
    if (this.canLabelWindows) {
      browser.storage.session.onChanged.removeListener(
        this.onWindowLabelsChanged,
      )
      this.windowLabelRevision++
    }
    this.windowListenersBound = false
    this.unbindLifecycleLayoutRefresh()
  }

  windows: Window[] = []

  private windowLabels = new Map<string, string>()

  private windowLabelRevision = 0

  get canLabelWindows() {
    return Boolean(browser.storage?.session)
  }

  getCustomWindowLabel = (id: number) =>
    this.windowLabels.get(windowLabelStorageKey(id)) || ''

  private loadWindowLabels = async (): Promise<void> => {
    const revision = this.windowLabelRevision
    try {
      const entries = await browser.storage.session.get(null)
      if (!this.windowListenersBound) return
      if (revision !== this.windowLabelRevision) {
        return this.loadWindowLabels()
      }
      runInAction(() => {
        this.windowLabels.clear()
        for (const [key, value] of Object.entries(entries)) {
          const label = normalizeWindowLabel(value)
          if (key.startsWith(WINDOW_LABEL_STORAGE_PREFIX) && label) {
            this.windowLabels.set(key, label)
          }
        }
      })
    } catch (error) {
      log.warn('Could not read window labels', error)
    }
  }

  private onWindowLabelsChanged = (
    changes: Record<string, chrome.storage.StorageChange>,
  ) => {
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith(WINDOW_LABEL_STORAGE_PREFIX)) continue
      this.windowLabelRevision++
      const label = normalizeWindowLabel(change.newValue)
      if (label) this.windowLabels.set(key, label)
      else this.windowLabels.delete(key)
    }
  }

  saveWindowLabel = async (id: number, value: string) => {
    const result = await browser.runtime.sendMessage({
      action: actions.saveWindowLabel,
      windowId: id,
      label: value,
    })
    if (!result?.ok) throw new Error('Could not save window label')
  }

  windowLoadState: 'loading' | 'failed' | 'retrying' | 'ready' = 'loading'

  get hasStaleWindowSnapshot() {
    return (
      this.windowLoadState === 'failed' || this.windowLoadState === 'retrying'
    )
  }

  get initialLoading() {
    // The workspace still needs a usable snapshot after a blocking read fails.
    return this.windowLoadState !== 'ready'
  }

  lastFocusedWindowId: number | null = null

  windowLastUsedAt: WindowTimestamps = {}

  private windowLastFocusedAt: WindowTimestamps = {}

  private windowOrderFromTabHistory: number[] = []

  windowLastUsedColumnLayout: number[][] | null = null

  windowLastUsedLayoutDirty = false

  isLastUsedWindowOrderEnabled = () =>
    this.store.userStore?.windowOrder === 'lastUsed'

  height = 600

  width = typeof window !== 'undefined' ? window.innerWidth || 0 : 0

  scrollTop = 0

  scrollLeft = 0

  batching = false

  suspendTabEvents = false

  layoutDirty = false

  dirtyWindowIds: Set<number> = new Set()

  columnLayout: number[][] = [[]]

  columnCount = 1

  lastViewportHeight =
    typeof window !== 'undefined' ? window.innerHeight || 0 : 0

  lastViewportWidth = typeof window !== 'undefined' ? window.innerWidth || 0 : 0

  windowListenersBound = false

  initialWindowLoadStarted = false

  initialWindowLoadPromise: Promise<void> | null = null

  windowLoadRequestId = 0

  private pendingSnapshotChanges?: WindowSnapshotChanges

  private pendingWindowRepair = false

  private pendingAttachWindows = new Set<number>()

  private tabSnapshotRevision = 0

  private windowRefresh?: WindowRefresh

  private focusRequestId = 0

  // Only eligible focus events supersede pending lookups and snapshot reads.
  private acceptedFocusRequestId = 0

  // Until the browser supplies a focused window, activation is a fallback.
  private browserFocusedWindowId: number | null = null

  lifecycleListenersBound = false

  lifecycleSuppressionMs = 120

  lifecycleLastTriggeredAt: Record<'background' | 'foreground', number> = {
    background: 0,
    foreground: 0,
  }

  hasAppliedInitialDefaultFocus = false

  pendingFocusedItemReveal = false

  pendingKeyboardFocusVerification: Focusable | null = null

  pendingManualRelayoutScrollLeft: number | null = null

  get tabCount() {
    return this.windows
      .map((x) => x.tabs.length)
      .reduce((acc, cur) => acc + cur, 0)
  }

  get tabs(): Tab[] {
    return [].concat(
      ...this.windows.filter((x) => !x.hide).map((x) => x.tabs.slice()),
    )
  }

  get visibleWindows() {
    return this.windows.filter((win) => win.visibleLength > 0)
  }

  get rowHeight() {
    return getWindowRowHeight(this.store.userStore?.fontSize || 14)
  }

  get minColumnWidthPx() {
    const tabWidth = this.store.userStore?.tabWidth || 20
    const fontSize = this.store.userStore?.fontSize || 14
    return Math.round(tabWidth * fontSize)
  }

  get autoFitColumnsEnabled() {
    return !!this.store.userStore?.autoFitColumns
  }

  getAutoFitColumnCount = (windowCount: number) => {
    if (windowCount <= 0) {
      return 1
    }
    const width = Math.max(this.width, 0)
    const minColumnWidth = Math.max(this.minColumnWidthPx, 1)
    const fittingColumnCount =
      width > 0 ? Math.floor(width / minColumnWidth) : 0
    return Math.max(1, Math.min(windowCount, fittingColumnCount || 1))
  }

  get columnWidthPx() {
    if (this.autoFitColumnsEnabled) {
      const visibleColumn = Math.max(this.visibleColumn, 1)
      const fluidWidth =
        this.width > 0 ? Math.floor(this.width / visibleColumn) : 0
      return Math.max(1, Math.max(fluidWidth, this.minColumnWidthPx))
    }
    const visibleColumn = Math.max(this.visibleColumn, 1)
    const fluidWidth = this.width > 0 ? this.width / visibleColumn : 0
    return Math.max(1, Math.round(Math.max(fluidWidth, this.minColumnWidthPx)))
  }

  get dragOriginWindowId() {
    const dragStore = this.store.dragStore
    return dragStore?.dragging ? dragStore.dragOriginWindowId : null
  }

  get rawVisibleColumn() {
    return this.computeColumnLayout(this.visibleWindows).columnCount
  }

  get visibleColumn() {
    return Math.max(this.columnCount, 1)
  }

  get windowsByColumn() {
    const visibleWindows = this.visibleWindows
    if (!visibleWindows.length) {
      return [] as Window[][]
    }

    const map = new Map(visibleWindows.map((win) => [win.id, win]))
    const assigned = new Set<number>()
    const columnCount = Math.max(this.columnCount, 1)
    const columns = Array.from({ length: columnCount }, () => [] as Window[])

    for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
      const windowIds = this.columnLayout[columnIndex] || []
      windowIds.forEach((windowId) => {
        const win = map.get(windowId)
        if (!win) {
          return
        }
        assigned.add(windowId)
        columns[columnIndex].push(win)
      })
    }

    visibleWindows.forEach((win) => {
      if (!assigned.has(win.id)) {
        columns[0].push(win)
      }
    })

    return columns
  }

  get columnLayoutsWithPosition(): VirtualizedColumnLayout[] {
    const columnWidth = this.columnWidthPx
    const overscanPx = this.rowHeight * 4
    const viewportTop = this.scrollTop
    const viewportBottom = this.scrollTop + this.height

    return this.windowsByColumn.map((column, columnIndex) => {
      let top = 0
      const windows = column.map((win) => {
        const height = win.visibleLength * this.rowHeight
        const layout = {
          windowId: win.id,
          columnIndex,
          top,
          bottom: top + height,
          height,
        }
        top += height
        return layout
      })

      return {
        columnIndex,
        left: columnIndex * columnWidth,
        right: (columnIndex + 1) * columnWidth,
        width: columnWidth,
        height: top,
        windows,
        renderedWindows: windows.filter(
          ({ windowId, top, bottom }) =>
            this.dragOriginWindowId === windowId ||
            (bottom >= viewportTop - overscanPx &&
              top <= viewportBottom + overscanPx),
        ),
      }
    })
  }

  get renderedColumnLayouts() {
    const layouts = this.columnLayoutsWithPosition
    if (!layouts.length) {
      return layouts
    }

    const columnWidth = Math.max(this.columnWidthPx, 1)
    const viewportLeft = this.scrollLeft
    const viewportRight = this.scrollLeft + this.width
    const overscanColumns = 1
    const start = Math.max(
      Math.floor(viewportLeft / columnWidth) - overscanColumns,
      0,
    )
    const end = Math.min(
      Math.ceil(viewportRight / columnWidth) + overscanColumns,
      layouts.length,
    )
    const renderedLayouts = layouts.slice(start, end)
    const dragOriginWindowId = this.dragOriginWindowId
    if (dragOriginWindowId === null) {
      return renderedLayouts
    }
    const dragOriginColumn = layouts.find((column) =>
      column.windows.some(({ windowId }) => dragOriginWindowId === windowId),
    )
    if (
      !dragOriginColumn ||
      renderedLayouts.some(
        ({ columnIndex }) => columnIndex === dragOriginColumn.columnIndex,
      )
    ) {
      return renderedLayouts
    }
    return [...renderedLayouts, dragOriginColumn].sort(
      (left, right) => left.columnIndex - right.columnIndex,
    )
  }

  get totalContentWidth() {
    if (this.autoFitColumnsEnabled) {
      return Math.max(this.width, 0)
    }
    return Math.max(this.width, this.visibleColumn * this.columnWidthPx)
  }

  get totalContentHeight() {
    return Math.max(
      this.height,
      ...this.columnLayoutsWithPosition.map((column) => column.height),
      0,
    )
  }

  getVisibleRowCountSnapshot = (): VisibleRowCountSnapshot => {
    return this.windows.map((win) => ({
      windowId: win.id,
      visibleLength: win.visibleLength,
    }))
  }

  haveVisibleRowCountsChanged = (
    previous: VisibleRowCountSnapshot = [],
  ): boolean => {
    const next = this.getVisibleRowCountSnapshot()
    if (previous.length !== next.length) {
      return true
    }
    return previous.some((item, index) => {
      const nextItem = next[index]
      return (
        nextItem?.windowId !== item.windowId ||
        nextItem?.visibleLength !== item.visibleLength
      )
    })
  }

  getRenderedLayoutSnapshot = () => {
    const layout = this.windowsByColumn.map((column) =>
      column.map((win) => win.id),
    )
    if (!layout.length) {
      layout.push([])
    }
    const columnCount = Math.max(layout.length, 1)
    return { layout, columnCount }
  }

  isSameLayout = (left: number[][], right: number[][]) => {
    if (left.length !== right.length) {
      return false
    }
    for (let columnIndex = 0; columnIndex < left.length; columnIndex += 1) {
      const leftColumn = left[columnIndex]
      const rightColumn = right[columnIndex]
      if (leftColumn.length !== rightColumn.length) {
        return false
      }
      for (let rowIndex = 0; rowIndex < leftColumn.length; rowIndex += 1) {
        if (leftColumn[rowIndex] !== rightColumn[rowIndex]) {
          return false
        }
      }
    }
    return true
  }

  hasLayoutDelta = () => {
    const rendered = this.getRenderedLayoutSnapshot()
    const computed = this.computeColumnLayout(this.visibleWindows)
    return (
      rendered.columnCount !== computed.columnCount ||
      !this.isSameLayout(rendered.layout, computed.layout)
    )
  }

  markLayoutDirty = (reason: LayoutDirtyReason, windowId?: number) => {
    log.debug('WindowsStore.markLayoutDirty', {
      reason,
      windowId,
    })
    this.layoutDirty = true
    if (typeof windowId === 'number') {
      this.dirtyWindowIds.add(windowId)
    } else {
      this.dirtyWindowIds.clear()
    }
  }

  markLayoutDirtyIfNeeded = (reason: LayoutDirtyReason, windowId?: number) => {
    if (this.layoutDirty) {
      if (typeof windowId === 'number' && this.dirtyWindowIds.size > 0) {
        this.dirtyWindowIds.add(windowId)
      }
      return true
    }
    if (!this.hasLayoutDelta()) {
      return false
    }
    this.markLayoutDirty(reason, windowId)
    return true
  }

  refreshLayoutIfNeeded = (
    reason: LayoutRepackReason,
    dirtyReason: LayoutDirtyReason,
    windowId?: number,
  ) => {
    if (!this.markLayoutDirtyIfNeeded(dirtyReason, windowId)) {
      return false
    }
    this.repackLayout(reason)
    return true
  }

  isWindowLayoutDirty = (windowId?: number) => {
    if (!this.layoutDirty) {
      return false
    }
    if (typeof windowId !== 'number') {
      return true
    }
    if (this.dirtyWindowIds.size === 0) {
      return true
    }
    return this.dirtyWindowIds.has(windowId)
  }

  readWindowLastUsedState = async () => {
    if (!this.isLastUsedWindowOrderEnabled() || !browser.storage?.local) {
      return null
    }
    try {
      const [local, session] = await Promise.all([
        browser.storage.local.get({
          [WINDOW_LAST_USED_STORAGE_KEY]: {},
          [WINDOW_LAST_FOCUSED_STORAGE_KEY]: {},
          [WINDOW_TAB_HISTORY_STORAGE_KEY]: [],
        }),
        browser.storage.session
          ?.get([
            PRIVATE_WINDOW_LAST_USED_STORAGE_KEY,
            PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY,
            SESSION_TAB_HISTORY_KEY,
          ])
          .catch(() => undefined),
      ])
      const history = local[WINDOW_TAB_HISTORY_STORAGE_KEY]
      const sessionHistory = session?.[SESSION_TAB_HISTORY_KEY]
      return {
        regularLastUsed: local[WINDOW_LAST_USED_STORAGE_KEY],
        privateLastUsed: session?.[PRIVATE_WINDOW_LAST_USED_STORAGE_KEY],
        regularLastFocused: local[WINDOW_LAST_FOCUSED_STORAGE_KEY],
        privateLastFocused: session?.[PRIVATE_WINDOW_LAST_FOCUSED_STORAGE_KEY],
        history: mergeRecentTabHistory(
          Array.isArray(history) ? history : [],
          Array.isArray(sessionHistory) ? sessionHistory : [],
        ),
      }
    } catch {
      return null
    }
  }

  persistWindowLastUsedAt = (
    windows = this.windows,
    incognito?: boolean,
    prune = false,
  ) => {
    if (!this.isLastUsedWindowOrderEnabled() || !browser.storage?.local) {
      return
    }
    const timestampsFor = (privateMode: boolean) => {
      const windowIds = new Set(
        windows
          .filter((win) => Boolean(win.incognito) === privateMode)
          .map((win) => win.id),
      )
      return normalizeWindowTimestamps(this.windowLastUsedAt, windowIds)
    }
    const browsingModes = incognito === undefined ? [false, true] : [incognito]
    for (const privateMode of browsingModes) {
      if (privateMode && !browser.storage.session) continue
      void browser.runtime
        .sendMessage({
          action: actions.saveWindowLastUsed,
          timestamps: timestampsFor(privateMode),
          incognito: privateMode,
          prune,
        })
        .catch((error: unknown) =>
          log.warn('Could not save window order', error),
        )
    }
  }

  private get windowUsageTimestamps() {
    return mergeWindowLastUsedAt(
      this.windowLastUsedAt,
      this.windowLastFocusedAt,
    )
  }

  markWindowLastUsed = (
    windowId?: number | null,
    options: MarkWindowLastUsedOptions = {},
  ) => {
    if (
      !this.isLastUsedWindowOrderEnabled() ||
      typeof windowId !== 'number' ||
      windowId <= 0
    ) {
      return false
    }
    this.windowLastUsedAt = {
      ...this.windowLastUsedAt,
      [String(windowId)]: nextWindowTimestamp(this.windowUsageTimestamps),
    }
    const win = this.windows.find((win) => win.id === windowId)
    if (win) {
      this.persistWindowLastUsedAt(this.windows, Boolean(win.incognito))
    }
    if (
      options.markLayoutDirty &&
      !this.initialLoading &&
      this.wouldWindowLastUsedLayoutChange()
    ) {
      this.windowLastUsedLayoutDirty = true
    }
    return true
  }

  sortWindowsForDisplay = (
    windows: Window[],
    previousWindowOrder: Map<number, number>,
  ) =>
    windows.sort((a, b) => {
      const previousOrderA = previousWindowOrder.get(a.id)
      const previousOrderB = previousWindowOrder.get(b.id)
      const hasPreviousOrderA = typeof previousOrderA === 'number'
      const hasPreviousOrderB = typeof previousOrderB === 'number'

      if (hasPreviousOrderA && hasPreviousOrderB) {
        return previousOrderA - previousOrderB
      }

      if (hasPreviousOrderA) {
        return -1
      }

      if (hasPreviousOrderB) {
        return 1
      }

      return windowComparator(a, b)
    })

  normalizeWindowLastUsedColumnLayout = (
    layout: number[][] | null,
    windows: Window[],
    fallbackLayout: number[][],
  ) => {
    if (!layout?.length) {
      return fallbackLayout.length > 0 ? fallbackLayout : [[]]
    }
    const visibleWindowIds = new Set(windows.map((win) => win.id))
    const seen = new Set<number>()
    const layoutColumnCount = Math.max(layout.length, 1)
    const fallbackColumnCount = Math.max(fallbackLayout.length, 1)
    const columnCount = Math.max(layoutColumnCount, fallbackColumnCount, 1)
    const columns = Array.from({ length: columnCount }, (_, columnIndex) =>
      (layout[columnIndex] || []).filter((windowId) => {
        if (!visibleWindowIds.has(windowId) || seen.has(windowId)) {
          return false
        }
        seen.add(windowId)
        return true
      }),
    )

    fallbackLayout.forEach((column, columnIndex) => {
      column.forEach((windowId) => {
        if (!visibleWindowIds.has(windowId) || seen.has(windowId)) {
          return
        }
        columns[Math.min(columnIndex, columns.length - 1)].push(windowId)
        seen.add(windowId)
      })
    })

    windows.forEach((win) => {
      if (!seen.has(win.id)) {
        columns[0].push(win.id)
        seen.add(win.id)
      }
    })

    const shouldReflowColumns =
      layoutColumnCount !== fallbackColumnCount ||
      columns.some(
        (column, columnIndex) =>
          column.length === 0 && (fallbackLayout[columnIndex]?.length || 0) > 0,
      )

    if (shouldReflowColumns) {
      const windowIds = this.getWindowIdOrderFromColumnLayout(columns, windows)
      return this.computeColumnLayoutFromWindowIds(windows, windowIds).layout
    }

    const compactColumns = columns.filter((column) => column.length > 0)
    return compactColumns.length > 0 ? compactColumns : [[]]
  }

  getWindowIdOrderFromColumnLayout = (
    layout: number[][],
    windows: Window[],
  ) => {
    const visibleWindowIds = new Set(windows.map((win) => win.id))
    const seen = new Set<number>()
    const orderedWindowIds: number[] = []

    layout.forEach((column) => {
      column.forEach((windowId) => {
        if (!visibleWindowIds.has(windowId) || seen.has(windowId)) {
          return
        }
        orderedWindowIds.push(windowId)
        seen.add(windowId)
      })
    })

    windows.forEach((win) => {
      if (!seen.has(win.id)) {
        orderedWindowIds.push(win.id)
        seen.add(win.id)
      }
    })

    return orderedWindowIds
  }

  promoteWindowIdsInOrder = (
    windowIds: number[],
    windowIdsToPromote: number[],
  ) => {
    if (!windowIdsToPromote.length) {
      return windowIds
    }
    const windowIdSet = new Set(windowIds)
    const promotedWindowIds = windowIdsToPromote.filter((windowId) =>
      windowIdSet.has(windowId),
    )
    const promotedWindowIdSet = new Set(promotedWindowIds)
    return [
      ...promotedWindowIds,
      ...windowIds.filter((windowId) => !promotedWindowIdSet.has(windowId)),
    ]
  }

  computeColumnLayoutFromWindowIds = (
    windows: Window[],
    windowIds: number[],
  ) => {
    const windowById = new Map(windows.map((win) => [win.id, win]))
    const orderedWindows = windowIds
      .map((windowId) => windowById.get(windowId))
      .filter((win): win is Window => !!win)
    const seen = new Set(orderedWindows.map((win) => win.id))

    windows.forEach((win) => {
      if (!seen.has(win.id)) {
        orderedWindows.push(win)
        seen.add(win.id)
      }
    })

    if (this.autoFitColumnsEnabled) {
      return this.computeOrderedAutoFitColumnLayout(orderedWindows)
    }
    return this.computeBaseColumnLayout(orderedWindows)
  }

  getLastUsedWindowIds = (windows: Window[]) => {
    const visibleWindowIds = new Set(windows.map((win) => win.id))
    const rankedWindowIds = Object.entries(this.windowUsageTimestamps)
      .map(([windowId, timestamp]) => ({
        windowId: Number(windowId),
        timestamp,
      }))
      .filter(
        ({ windowId, timestamp }) =>
          visibleWindowIds.has(windowId) &&
          Number.isFinite(timestamp) &&
          timestamp > 0,
      )
      .sort((a, b) => b.timestamp - a.timestamp)
      .map(({ windowId }) => windowId)
    return [
      ...new Set([
        ...rankedWindowIds,
        ...this.windowOrderFromTabHistory.filter((id) =>
          visibleWindowIds.has(id),
        ),
      ]),
    ]
  }

  getLastUsedPromotedColumnLayout = (
    windows: Window[],
    sourceLayout: number[][] = this.columnLayout,
  ) => {
    const fallbackLayout = this.computeBaseColumnLayout(windows).layout
    const currentLayout = this.normalizeWindowLastUsedColumnLayout(
      sourceLayout,
      windows,
      fallbackLayout,
    )
    const windowIdsToPromote = this.getLastUsedWindowIds(windows)
    if (!windowIdsToPromote.length) {
      return {
        currentLayout,
        layout: currentLayout,
        windowIdsToPromote,
      }
    }
    const currentWindowIds = windows.map((win) => win.id)
    const nextWindowIds = this.promoteWindowIdsInOrder(
      currentWindowIds,
      windowIdsToPromote,
    )
    const nextLayout = this.computeColumnLayoutFromWindowIds(
      windows,
      nextWindowIds,
    ).layout
    return {
      currentLayout,
      layout: this.normalizeWindowLastUsedColumnLayout(
        nextLayout,
        windows,
        fallbackLayout,
      ),
      windowIdsToPromote,
    }
  }

  hasWindowLastUsedLayoutCandidate = () =>
    this.isLastUsedWindowOrderEnabled() &&
    this.getLastUsedWindowIds(this.visibleWindows).length > 0

  wouldWindowLastUsedLayoutChange = () => {
    if (!this.isLastUsedWindowOrderEnabled() || !this.visibleWindows.length) {
      return false
    }
    const { currentLayout, layout, windowIdsToPromote } =
      this.getLastUsedPromotedColumnLayout(this.visibleWindows)
    return (
      windowIdsToPromote.length > 0 && !this.isSameLayout(currentLayout, layout)
    )
  }

  shouldApplyWindowLastUsedLayout = (
    reason: LayoutRepackReason | LayoutDirtyReason | undefined,
    wasInitialLoading = false,
  ) =>
    this.isLastUsedWindowOrderEnabled() &&
    (wasInitialLoading ||
      reason === 'sync' ||
      reason === 'manual' ||
      reason === 'settings-change')

  computeBaseColumnLayout = (windows: Window[]) => {
    if (this.autoFitColumnsEnabled) {
      return this.computeAutoFitColumnLayout(windows)
    }
    return this.computePackedColumnLayout(windows)
  }

  applyWindowLastUsedLayout = (reason: LayoutRepackReason) => {
    if (!this.isLastUsedWindowOrderEnabled()) {
      return false
    }
    const visibleWindows = this.visibleWindows
    if (!visibleWindows.length) {
      this.windowLastUsedColumnLayout = null
      this.windowLastUsedLayoutDirty = false
      return false
    }
    const { layout: normalizedNextLayout, windowIdsToPromote } =
      this.getLastUsedPromotedColumnLayout(visibleWindows)
    if (!windowIdsToPromote.length) {
      this.windowLastUsedLayoutDirty = false
      return false
    }
    if (this.isSameLayout(this.columnLayout, normalizedNextLayout)) {
      this.windowLastUsedColumnLayout = normalizedNextLayout
      this.layoutDirty = false
      this.dirtyWindowIds.clear()
      this.windowLastUsedLayoutDirty = false
      return true
    }
    this.windowLastUsedColumnLayout = normalizedNextLayout
    this.columnLayout = normalizedNextLayout
    this.columnCount = Math.max(normalizedNextLayout.length, 1)
    this.layoutDirty = false
    this.dirtyWindowIds.clear()
    this.windowLastUsedLayoutDirty = false
    log.debug('WindowsStore.applyWindowLastUsedLayout', {
      reason,
      layout: normalizedNextLayout,
      windowIdsToPromote,
    })
    return true
  }

  computePackedColumnLayout = (windows: Window[]) => {
    if (!windows.length) {
      return {
        layout: [[]],
        columnCount: 1,
      }
    }

    const tabHeight = this.rowHeight
    const layout: number[][] = [[]]
    let columnIndex = 0
    let currentHeight = 0

    windows.forEach((win) => {
      const winHeight = win.visibleLength * tabHeight
      const currentColumn = layout[columnIndex]
      if (currentColumn.length > 0 && currentHeight + winHeight > this.height) {
        columnIndex += 1
        layout[columnIndex] = []
        currentHeight = 0
      }
      layout[columnIndex].push(win.id)
      currentHeight += winHeight
    })

    return {
      layout,
      columnCount: Math.max(layout.length, 1),
    }
  }

  computeAutoFitColumnLayout = (windows: Window[]) => {
    if (!windows.length) {
      return {
        layout: [[]],
        columnCount: 1,
      }
    }

    const tabHeight = this.rowHeight
    const columnCount = this.getAutoFitColumnCount(windows.length)
    const layout = Array.from({ length: columnCount }, () => [] as number[])
    const columnHeights = Array.from({ length: columnCount }, () => 0)

    windows.forEach((win) => {
      const winHeight = win.visibleLength * tabHeight
      let columnIndex = 0
      for (
        let candidateColumnIndex = 1;
        candidateColumnIndex < columnCount;
        candidateColumnIndex += 1
      ) {
        if (columnHeights[candidateColumnIndex] < columnHeights[columnIndex]) {
          columnIndex = candidateColumnIndex
        }
      }
      layout[columnIndex].push(win.id)
      columnHeights[columnIndex] += winHeight
    })

    return {
      layout,
      columnCount,
    }
  }

  computeOrderedAutoFitColumnLayout = (windows: Window[]) => {
    if (!windows.length) {
      return {
        layout: [[]],
        columnCount: 1,
      }
    }

    const columnCount = this.getAutoFitColumnCount(windows.length)
    const windowHeights = windows.map((win) => win.visibleLength)
    const cumulativeHeights = windowHeights.reduce(
      (totals, windowHeight) => {
        totals.push(totals[totals.length - 1] + windowHeight)
        return totals
      },
      [0],
    )
    const minimumMaxHeights = Array.from({ length: columnCount + 1 }, () =>
      Array(windows.length + 1).fill(Number.POSITIVE_INFINITY),
    )
    const splitIndexes = Array.from({ length: columnCount + 1 }, () =>
      Array(windows.length + 1).fill(0),
    )
    minimumMaxHeights[0][0] = 0

    for (
      let partitionCount = 1;
      partitionCount <= columnCount;
      partitionCount += 1
    ) {
      for (
        let endIndex = partitionCount;
        endIndex <= windows.length;
        endIndex += 1
      ) {
        for (
          let splitIndex = partitionCount - 1;
          splitIndex < endIndex;
          splitIndex += 1
        ) {
          const partitionHeight =
            cumulativeHeights[endIndex] - cumulativeHeights[splitIndex]
          const candidateMaxHeight = Math.max(
            minimumMaxHeights[partitionCount - 1][splitIndex],
            partitionHeight,
          )
          if (
            candidateMaxHeight < minimumMaxHeights[partitionCount][endIndex]
          ) {
            minimumMaxHeights[partitionCount][endIndex] = candidateMaxHeight
            splitIndexes[partitionCount][endIndex] = splitIndex
          }
        }
      }
    }

    const layout = Array.from({ length: columnCount }, () => [] as number[])
    let endIndex = windows.length
    for (
      let partitionCount = columnCount;
      partitionCount > 0;
      partitionCount -= 1
    ) {
      const splitIndex = splitIndexes[partitionCount][endIndex]
      layout[partitionCount - 1] = windows
        .slice(splitIndex, endIndex)
        .map((win) => win.id)
      endIndex = splitIndex
    }

    return {
      layout,
      columnCount,
    }
  }

  computeColumnLayout = (windows: Window[]) => {
    const computed = this.computeBaseColumnLayout(windows)
    if (
      !this.isLastUsedWindowOrderEnabled() ||
      !this.windowLastUsedColumnLayout
    ) {
      return computed
    }
    const layout = this.normalizeWindowLastUsedColumnLayout(
      this.windowLastUsedColumnLayout,
      windows,
      computed.layout,
    )
    return {
      layout,
      columnCount: Math.max(layout.length, 1),
    }
  }

  shouldResetWindowLastUsedColumnLayoutForRepack = (
    reason: LayoutRepackReason,
  ) =>
    this.isLastUsedWindowOrderEnabled() &&
    (reason === 'settings-change' ||
      reason === 'resize' ||
      reason === 'window-change' ||
      reason === 'search-change' ||
      reason === 'filter-change')

  flushLayoutIfDirty = (reason: LayoutRepackReason) => {
    if (this.windowLastUsedLayoutDirty || this.layoutDirty) {
      if (this.hasWindowLastUsedLayoutCandidate()) {
        const applied = this.applyWindowLastUsedLayout(reason)
        if (applied) {
          return true
        }
      }
      this.windowLastUsedLayoutDirty = false
    }
    if (!this.layoutDirty) {
      return false
    }
    this.repackLayout(reason)
    return true
  }

  repackLayout = (reason: LayoutRepackReason) => {
    const hadWindowLastUsedLayoutDirty = this.windowLastUsedLayoutDirty
    if (
      this.layoutDirty ||
      this.shouldResetWindowLastUsedColumnLayoutForRepack(reason)
    ) {
      this.windowLastUsedColumnLayout = null
    }
    if (
      this.hasWindowLastUsedLayoutCandidate() &&
      this.applyWindowLastUsedLayout(reason)
    ) {
      return
    }
    const { layout, columnCount } = this.computeColumnLayout(
      this.visibleWindows,
    )
    this.columnLayout = layout
    this.columnCount = columnCount
    this.layoutDirty = false
    this.dirtyWindowIds.clear()
    if (hadWindowLastUsedLayoutDirty) {
      this.windowLastUsedLayoutDirty = this.wouldWindowLastUsedLayoutChange()
    }
    log.debug('WindowsStore.repackLayout', {
      reason,
      columnCount,
      layout,
    })
  }

  shouldRepackForRemovedWindows = (
    removedWindowIds: number[],
    renderedLayoutBefore: number[][],
  ) => {
    if (!removedWindowIds.length) {
      return false
    }
    const removed = new Set(removedWindowIds)
    return renderedLayoutBefore.some(
      (columnWindowIds) =>
        columnWindowIds.length === 1 && removed.has(columnWindowIds[0]),
    )
  }

  clearWindow = () => {
    log.debug('clearWindow')
    const renderedLayoutBefore = this.getRenderedLayoutSnapshot().layout
    const removedWindowIds: number[] = []
    for (let index = 0; index < this.windows.length; ) {
      if (this.windows[index].tabs.length === 0) {
        removedWindowIds.push(this.windows[index].id)
        this.windows.splice(index, 1)
      } else {
        index++
      }
    }
    if (!removedWindowIds.length) {
      return {
        removedWindowIds,
        repacked: false,
      }
    }
    if (removedWindowIds.includes(this.lastFocusedWindowId))
      this.setBrowserFocus(null)
    if (
      this.shouldRepackForRemovedWindows(removedWindowIds, renderedLayoutBefore)
    ) {
      this.repackLayout('window-change')
      return {
        removedWindowIds,
        repacked: true,
      }
    }
    this.markLayoutDirtyIfNeeded('tab-browser-event')
    return {
      removedWindowIds,
      repacked: false,
    }
  }

  onWindowsCreated = async (win: Window) => {
    this.windowRefresh?.changed(win.id, this.suspendTabEvents)
    log.debug('windows.onCreated:', { win })
    await this.getOrCreateWinById(win.id)
  }

  onReplaced = (addedId: number, removedId: number) => {
    this.tabSnapshotRevision++
    if (this.suspendTabEvents) {
      if (this.windowRefresh) this.windowRefresh.needsFullRead = true
      return
    }
    const win = this.windows.find((win) => win.getTabById(removedId))
    if (!win) return this.updateAllWindows()
    return this.refreshWindow(win, addedId, removedId)
  }

  onAttached = async (tabId: number, attachInfo) => {
    this.windowRefresh?.changed(attachInfo.newWindowId, this.suspendTabEvents)
    this.tabSnapshotRevision++
    if (this.suspendTabEvents) {
      return
    }
    log.debug('tabs.onAttached:', { tabId, attachInfo })
    const { newWindowId } = attachInfo
    const win = this.windows.find((win) => win.id === newWindowId)
    if (!win) {
      this.markWindowLastUsed(newWindowId)
      this.pendingAttachWindows.add(newWindowId)
    }
    // A window lookup can publish the destination partway through the move.
    // Let the pending workspace read reconcile all its incoming tabs.
    if (!win || this.pendingAttachWindows.has(newWindowId)) {
      if (this.pendingSnapshotChanges) return
      return this.getAllWindows({
        repackPolicy: 'always',
        reason: 'window-change',
      })
    }
    const attached = await win.onAttached(tabId, attachInfo)
    if (!this.windows.includes(win)) return this.updateAllWindows()
    if (!attached) return this.refreshWindow(win, tabId)
    this.windowRefresh?.changed(newWindowId, this.suspendTabEvents)
    this.reconcileAttachedTab(tabId, win)
    this.markLayoutDirtyIfNeeded('tab-browser-event', newWindowId)
  }

  reconcileAttachedTab = (tabId: number, win: Window) => {
    const tab = win.getTabById(tabId)
    const selection = this.store.tabStore?.selection
    if (tab && selection?.has(tabId)) selection.set(tabId, tab)
    this.reconcileFocusedModels()
  }

  reconcileFocusedModels = () => {
    this.store.focusStore?.reconcileFocusedItem?.()
    if (
      this.pendingKeyboardFocusVerification &&
      !this.pendingKeyboardFocusVerification.isFocused
    ) {
      this.pendingKeyboardFocusVerification = null
    }
  }

  // This method will return the window object if it appears in this.windows.
  // Otherwise, it will create a new Window object and push it to this.windows.
  getOrCreateWinById = async (windowId: number) => {
    let win = this.windows.find((x) => x.id === windowId)
    if (win?.type) return win
    const winData = await browser.windows.get(windowId, {
      populate: true,
    })
    win = this.windows.find((x) => x.id === windowId)
    if (win && !win.type) {
      // A tab event may have created the window while this lookup was in flight.
      // Hydrate its metadata without replacing the live tab models.
      runInAction(() => {
        win.type = winData.type ?? ''
        win.incognito = Boolean(winData.incognito)
      })
    }
    if (!win) {
      win = new Window(winData, this.store)
      this.windows.push(win)
      this.markWindowLastUsed(windowId)
      this.repackLayout('window-change')
    }
    return win
  }

  onDetached = (tabId: number, detachInfo) => {
    this.windowRefresh?.changed(detachInfo.oldWindowId, this.suspendTabEvents)
    this.tabSnapshotRevision++
    if (this.suspendTabEvents) {
      return
    }
    log.debug('tabs.onDetached:', { tabId, detachInfo })
    const win = this.windows.find((x) => x.id === detachInfo.oldWindowId)
    if (!win) {
      return this.updateAllWindows()
    }
    if (win.onDetached) {
      win.onDetached(tabId, detachInfo)
    }
    const result = this.clearWindow()
    if (!result.repacked) {
      this.markLayoutDirtyIfNeeded('tab-browser-event', detachInfo.oldWindowId)
    }
  }

  onRemoved = (
    id: number,
    {
      windowId,
      isWindowClosing,
    }: { windowId: number; isWindowClosing: boolean },
  ) => {
    this.windowRefresh?.changed(windowId, this.suspendTabEvents)
    this.tabSnapshotRevision++
    // Optimistic closes may have already removed the row from both sides
    // of a pending move. The browser still confirms the ID is gone.
    this.store.tabStore.selection.delete(id)
    if (this.suspendTabEvents) {
      return
    }
    log.debug('tabs.onRemoved:', { id, windowId, isWindowClosing })
    const { focusStore, tabStore } = this.store
    const checkFocus =
      isSafari ||
      focusStore?.focusedTabId === id ||
      (isWindowClosing && focusStore?.focusedWindow?.id === windowId)
    const removedNow = checkFocus
      ? this.windows
          .find((win) => win.id === windowId)
          ?.tabs.filter((tab) => isWindowClosing || tab.id === id) || []
      : []
    const affectedFocus =
      removedNow.length && this.store._isFocusedItemAffectedByTabs(removedNow)
    const pending = isSafari
      ? safariState.removingTabIDs
      : tabStore.closingTabIds
    const nextFocusedItem = affectedFocus
      ? this.store.prepareFocusForRemovedTabs([
          ...removedNow,
          ...this.tabs.filter((tab) => pending.has(tab.id)),
        ])
      : null
    if (!isWindowClosing) {
      this.removeTabs([id], windowId)
      this.store.hiddenWindowStore.showWindow(windowId)
    } else {
      const index = this.windows.findIndex((x) => x.id === windowId)
      if (index === -1) {
        this.reconcileFocusedModels()
        return
      }
      this.windows[index].replaceTabs([])
      const result = this.clearWindow()
      if (!result.repacked) {
        this.markLayoutDirtyIfNeeded('tab-browser-event', windowId)
      }
    }
    this.reconcileFocusedModels()
    if (nextFocusedItem) this.store.restoreDomFocusAfterRemoval(nextFocusedItem)
  }

  onUpdated = (tabId: number, changeInfo, newTab: Tab) => {
    if (newTab) {
      this.windowRefresh?.changed(newTab.windowId, this.suspendTabEvents)
      this.pendingSnapshotChanges?.recordUpdated(
        newTab.windowId,
        tabId,
        isSafari
          ? {
              ...changeInfo,
              title: newTab.title,
              titleUnavailable: newTab.titleUnavailable,
            }
          : changeInfo,
      )
    }
    if (this.suspendTabEvents) {
      return
    }
    log.debug('tabs.onUpdated:', { tabId, changeInfo, newTab })
    const win = this.windows.find((win) => win.id === newTab?.windowId)
    const tab = win?.getTabById(tabId)
    if (tab) {
      const queryActive = !win.hide && !!this.store.searchStore?.queryActive
      const previousGroupId = tab.groupId
      const previousTitle = queryActive ? getTabLabel(tab) : undefined
      const previousUrl = tab.url
      const previousWindowId = tab.windowId
      // Chrome and Firefox send the whole tab even for a title or mute change.
      // Its index can predate an optimistic removal. Structural events own order.
      const wasActive = tab.active
      const previousIcon = tab.favIconUrl
      Object.assign(
        tab,
        isSafari || newTab.index === tab.index
          ? newTab
          : { ...newTab, index: tab.index },
      )
      if (tab.active !== wasActive)
        win.setActiveTab(tab.active ? tabId : undefined)
      if (tab.url !== previousUrl || tab.favIconUrl !== previousIcon)
        void tab.setUrlIcon()
      if (previousGroupId !== tab.groupId) {
        tab.win.pruneGroupRows()
        this.reconcileFocusedModels()
        this.refreshLayoutIfNeeded(
          'window-change',
          'tab-browser-event',
          tab.windowId || previousWindowId,
        )
        return
      }
      const searchFieldsChanged =
        queryActive &&
        (previousTitle !== getTabLabel(tab) || previousUrl !== tab.url)
      if (searchFieldsChanged) {
        this.repackLayout('search-change')
        this.store.searchStore?.clearFilteredFocusedTab?.()
      }
    }
  }

  private setBrowserFocus = (windowId: number | null) => {
    this.browserFocusedWindowId = windowId
    this.lastFocusedWindowId = windowId
  }

  onFocusChanged = async (windowId: number) => {
    log.debug('windows.onFocusChanged:', { windowId })
    if (windowId <= 0) return
    const request = ++this.focusRequestId
    // Only a popup can be the manager itself. A normal window does not
    // require a populated browser read every time focus changes.
    const known = this.windows.find((win) => win.id === windowId)
    const win =
      known?.type === 'normal'
        ? known
        : await browser.windows
            .get(windowId, { populate: true })
            .catch((): null => null)
    if (request > this.acceptedFocusRequestId && win && !isSelfPopup(win)) {
      this.acceptedFocusRequestId = request
      this.setBrowserFocus(windowId)
      this.markWindowLastUsed(windowId, { markLayoutDirty: true })
    }
  }

  onCreated = (tab: chrome.tabs.Tab) => {
    this.windowRefresh?.changed(tab.windowId, this.suspendTabEvents)
    this.pendingSnapshotChanges?.recordCreated(tab)
    if (this.suspendTabEvents) {
      return
    }
    log.debug('tabs.onCreated:', { tab })
    const { index, windowId } = tab
    const win = this.windows.find((x) => x.id === windowId)
    if (!win) {
      this.windows.push(
        new Window(
          {
            id: windowId,
            incognito: tab.incognito,
            tabs: [tab],
          },
          this.store,
        ),
      )
      this.markWindowLastUsed(windowId)
      this.repackLayout('window-change')
    } else {
      // A snapshot can already contain the tab before onCreated is delivered.
      if (win.getTabById(tab.id)) return
      if (!isSafari && index > win.tabs.length)
        return this.refreshWindow(win, tab.id)
      win.add(new Tab(tab, this.store, win))
      this.markLayoutDirtyIfNeeded('tab-browser-event', windowId)
    }
  }

  onActivated = (args: { tabId?: number; windowId?: number }) => {
    this.windowRefresh?.changed(args.windowId, this.suspendTabEvents)
    if (args.tabId !== undefined && args.windowId !== undefined) {
      this.pendingSnapshotChanges?.activated.set(args.windowId, args.tabId)
    }
    if (this.suspendTabEvents) {
      return
    }
    const { tabId, windowId } = args
    log.debug('tabs.onActivate:', { tabId, windowId })
    if (typeof windowId === 'number') {
      // Moving the active tab out of a background window activates its
      // neighbor without changing the window that Sync and Relayout reveal.
      if (this.browserFocusedWindowId == null)
        this.lastFocusedWindowId = windowId
      this.markWindowLastUsed(windowId, { markLayoutDirty: true })
    }
    const win = this.windows.find((x) => x.id === windowId)
    if (!win) {
      return
    }
    win.setActiveTab(tabId)
  }

  onMoved = (tabId: number, moveInfo) => {
    this.windowRefresh?.changed(moveInfo.windowId, this.suspendTabEvents)
    this.tabSnapshotRevision++
    if (this.suspendTabEvents) {
      return
    }
    log.debug('tabs.onMoved:', { tabId, moveInfo })
    const win = this.windows.find((x) => x.id === moveInfo.windowId)
    if (!win) {
      return this.updateAllWindows()
    }
    const moveResult = win.onMoved(tabId, moveInfo)
    if (!moveResult) return this.refreshWindow(win, tabId)
    this.markLayoutDirtyIfNeeded('tab-browser-event', moveInfo.windowId)
  }

  // A single request owns all overlapping repairs. A newer full Sync takes
  // precedence and invalidates the request before it can publish stale data.
  private refreshWindow = (
    win: Window,
    expectedId: number,
    removedId?: number,
  ) => {
    if (this.pendingSnapshotChanges) {
      this.pendingWindowRepair = true
      this.tabSnapshotRevision++
      return
    }
    if (this.suspendTabEvents) {
      if (this.windowRefresh) this.windowRefresh.needsFullRead = true
      return
    }
    if (isSafari || !win.type || this.initialLoading)
      return this.updateAllWindows()
    const refresh = this.windowRefresh ?? new WindowRefresh([win.id])
    this.windowRefresh = refresh
    refresh.ids.add(win.id)
    refresh.expected.add(expectedId)
    if (removedId !== undefined) refresh.replaced.add(removedId)
    refresh.revision++
    refresh.promise ??= this.readChangedWindows(refresh)
    return refresh.promise
  }

  private readChangedWindows = async (
    refresh: WindowRefresh,
    options?: LoadAllWindowsOptions,
  ) => {
    // Retry a racing read once. Under sustained changes fall back to the
    // workspace reader, which already merges metadata events during Sync.
    for (let attempt = 0; attempt < 2 && !refresh.needsFullRead; attempt++) {
      const revision = refresh.revision
      const focusRequest = this.acceptedFocusRequestId
      const snapshots: chrome.windows.Window[] | null = await refresh
        .read()
        .catch((): null => null)
      if (this.windowRefresh !== refresh) return
      if (!snapshots || refresh.needsFullRead) break
      if (refresh.revision !== revision) continue
      const prepared = refresh.prepare(this.windows, snapshots)
      if (!prepared) break
      runInAction(() => {
        this.windowRefresh = undefined
        const selection = this.store.tabStore?.selection
        for (const id of refresh.replaced) selection?.delete(id)
        for (const { win, info } of prepared.updates) {
          win.updateSnapshot(info, prepared.existing)
          for (const tab of win.tabs) {
            if (selection?.has(tab.id)) selection.set(tab.id, tab)
          }
        }
        if (
          options?.reason === 'drag-drop' &&
          focusRequest === this.acceptedFocusRequestId
        ) {
          // Both participants may be in the background.
          const focusedId =
            snapshots.find((info) => info.focused)?.id ??
            this.browserFocusedWindowId
          if (
            focusedId != null &&
            this.windows.some((win) => win.id === focusedId)
          )
            this.setBrowserFocus(focusedId)
        }
        // Search visibility can change in any window. Defer only while the
        // focused tab has no live owner between detach and attach.
        const focusedId = this.store.focusStore?.focusedTabId
        if (
          focusedId == null ||
          refresh.replaced.has(focusedId) ||
          this.windows.some((win) => win.getTabById(focusedId))
        ) {
          this.reconcileFocusedModels()
        }
        this.markLayoutDirtyIfNeeded(
          options?.reason === 'drag-drop'
            ? 'drag-drop'
            : 'window-browser-event',
        )
      })
      return
    }
    if (this.windowRefresh !== refresh) return
    this.windowRefresh = undefined
    if (options) return this.getAllWindows(options)
    return this.updateAllWindows()
  }

  suspend = (windowIds?: number[]) => {
    // Group creation, overlapping reads and last-used ordering need global
    // metadata. Ordinary drops already know both sides of the transfer.
    this.windowRefresh =
      windowIds?.length &&
      !isSafari &&
      !this.initialLoading &&
      !this.windowRefresh &&
      !this.pendingSnapshotChanges &&
      !this.isLastUsedWindowOrderEnabled()
        ? new WindowRefresh(windowIds)
        : undefined
    this.batching = true
    this.suspendTabEvents = true
  }

  resume = async (options?: LoadAllWindowsOptions) => {
    this.batching = false
    try {
      const refresh = this.windowRefresh
      if (
        refresh &&
        options?.reason === 'drag-drop' &&
        options.repackPolicy === 'never'
      )
        await this.readChangedWindows(refresh, options)
      else await this.getAllWindows(options)
    } finally {
      this.suspendTabEvents = false
    }
  }

  removeTabs = (ids: number[], windowId?: number) => {
    const set = new Set(ids)
    const targetCount = set.size
    for (const win of this.windows) {
      if (!set.size) break
      if (windowId !== undefined && win.id !== windowId) continue
      win.removeTabs(set)
    }
    // A browser removal event can acknowledge an already updated list.
    if (set.size === targetCount) return
    // Invalidate a populated read even before the browser acknowledges an
    // optimistic removal. It may still contain the tabs we just closed.
    if (this.windowRefresh) this.windowRefresh.revision++
    const result = this.clearWindow()
    if (!result.repacked) {
      this.markLayoutDirtyIfNeeded('tab-browser-event')
    }
  }

  createNewWindow = async (
    tabs: Tab[],
    inlineError = false,
  ): Promise<boolean> => {
    if (!tabs.length) return false
    const hint = getNewWindowMoveHint(tabs)
    if (hint) {
      if (!inlineError) this.store.shortcutStore.showMoveHint(hint)
      return false
    }
    try {
      await browser.runtime.sendMessage({
        tabs: tabs.map(({ id, pinned }) => ({ id, pinned })),
        action: actions.createWindow,
      })
      return true
    } catch (error) {
      log.warn('Could not move tabs to a new window', error)
      if (!inlineError)
        this.store.shortcutStore.showMoveHint(
          'Could not move tabs. Please try again.',
        )
      return false
    }
  }

  windowMounted = () => {
    this.windows.forEach((win) => {
      win.showTabs = true
    })
  }

  flushPendingFocusedItemReveal = () => {
    if (!this.pendingFocusedItemReveal) {
      return false
    }
    const { focusStore } = this.store
    const focusedItem = focusStore?.focusedItem
    if (!focusedItem) {
      this.pendingFocusedItemReveal = false
      return false
    }
    if (
      !focusStore?.containerRef?.current ||
      !this.getItemLayout(focusedItem)
    ) {
      return false
    }
    this.pendingFocusedItemReveal = false
    focusStore.revealItem(focusedItem)
    return true
  }

  flushPendingKeyboardFocusVerification = () => {
    const item = this.pendingKeyboardFocusVerification
    if (!item) {
      return true
    }
    if (!item.isFocused) {
      this.pendingKeyboardFocusVerification = null
      return true
    }
    const node = item.nodeRef?.current
    const ownerDocument =
      node?.ownerDocument ?? (typeof document === 'undefined' ? null : document)
    if (!ownerDocument) {
      return false
    }
    const activeElement = ownerDocument.activeElement
    if (node && activeElement && node.contains(activeElement)) {
      this.pendingKeyboardFocusVerification = null
      return true
    }
    if (
      activeElement &&
      activeElement !== ownerDocument.body &&
      activeElement !== ownerDocument.documentElement
    ) {
      this.pendingKeyboardFocusVerification = null
      return true
    }
    return false
  }

  fallbackPendingKeyboardFocusVerification = () => {
    if (!this.pendingKeyboardFocusVerification) {
      return false
    }
    this.pendingKeyboardFocusVerification = null
    this.store.focusStore?.defocus?.()
    this.store.searchStore?.focus?.()
    return true
  }

  focusActiveTabInLastFocusedWindow = ({
    origin = 'programmatic',
    moveDomFocus = true,
    reveal = false,
  }: {
    origin?: FocusOrigin
    moveDomFocus?: boolean
    reveal?: boolean
  } = {}) => {
    const { lastFocusedWindow } = this
    if (!lastFocusedWindow || lastFocusedWindow.hide) {
      return null
    }
    const activeTab = lastFocusedWindow.tabs.find((tab) => tab.active)
    if (!activeTab?.isVisible) {
      return null
    }
    this.store.focusStore?.focus(activeTab, {
      origin,
      moveDomFocus,
      reveal,
    })
    return activeTab
  }

  getWindowLayout = (windowId: number) => {
    for (const column of this.columnLayoutsWithPosition) {
      const layout = column.windows.find((windowLayout) => {
        return windowLayout.windowId === windowId
      })
      if (layout) {
        return layout
      }
    }
    return null
  }

  getVisibleRowRange = (win: Window): VisibleRowRange => {
    const rows = win.rows
    if (win.hide || rows.length === 0 || this.height <= 0) {
      return {
        start: 0,
        end: rows.length,
      }
    }

    const layout = this.getWindowLayout(win.id)
    if (!layout) {
      return {
        start: 0,
        end: rows.length,
      }
    }

    const rowsTop = layout.top + this.rowHeight
    const overscanPx = this.rowHeight * 4
    const viewportTop = this.scrollTop - overscanPx
    const viewportBottom = this.scrollTop + this.height + overscanPx
    const start = Math.min(
      rows.length,
      Math.max(Math.floor((viewportTop - rowsTop) / this.rowHeight), 0),
    )
    const end = Math.min(
      Math.ceil((viewportBottom - rowsTop) / this.rowHeight),
      rows.length,
    )

    return {
      start,
      end: Math.max(start, end),
    }
  }

  getItemLayout = (item: Focusable | null): VirtualizedItemLayout | null => {
    if (!item) {
      return null
    }

    let win: Window = null
    let rowIndex = -1

    if (item instanceof Window) {
      win = item
    } else if (item instanceof Tab) {
      win = item.win
      rowIndex = win.rows.findIndex(
        (row) => row.kind === 'tab' && row.tabId === item.id,
      )
    } else if (item instanceof TabGroupRow) {
      win = this.windows.find((candidate) => candidate.id === item.windowId)
      rowIndex =
        win?.rows.findIndex(
          (row) => row.kind === 'group' && row.groupId === item.groupId,
        ) ?? -1
    }

    if (!win) {
      return null
    }

    const windowLayout = this.getWindowLayout(win.id)
    const columnLayout = this.columnLayoutsWithPosition.find((column) => {
      return column.columnIndex === windowLayout?.columnIndex
    })

    if (!windowLayout || !columnLayout) {
      return null
    }

    const top =
      rowIndex === -1
        ? windowLayout.top
        : windowLayout.top + this.rowHeight * (rowIndex + 1)

    return {
      columnIndex: windowLayout.columnIndex,
      left: columnLayout.left,
      right: columnLayout.right,
      top,
      bottom: top + this.rowHeight,
      windowId: win.id,
    }
  }

  get lastFocusedWindow() {
    return this.windows.find((x) => x.lastFocused)
  }

  get duplicateFamiliesByFingerprint() {
    return this.tabs.reduce((acc, tab) => {
      if (!tab.fingerPrint) return acc
      const family = acc.get(tab.fingerPrint)
      if (family) {
        family.push(tab)
      } else {
        acc.set(tab.fingerPrint, [tab])
      }
      return acc
    }, new Map<string, Tab[]>())
  }

  get duplicateTabsToRemove() {
    return Array.from(this.duplicateFamiliesByFingerprint.values())
      .filter((family) => family.length > 1)
      .flatMap((family) => family.slice(1))
  }

  get tabFingerprintMap() {
    return Array.from(this.duplicateFamiliesByFingerprint.entries()).reduce(
      (acc: { [key: string]: number }, [fingerPrint, family]) => {
        acc[fingerPrint] = family.length
        return acc
      },
      {},
    )
  }

  get duplicatedTabs() {
    return Array.from(this.duplicateFamiliesByFingerprint.values()).flatMap(
      (family) => (family.length > 1 ? family : []),
    )
  }

  isAllVisibleTabScope = (tabs: Tab[]) => {
    const currentTabIds = new Set(this.tabs.map((tab) => tab.id))
    if (tabs.length !== currentTabIds.size) {
      return false
    }
    return tabs.every((tab) => currentTabIds.has(tab.id))
  }

  getDuplicateFamilyMap = (tabs: Tab[] = this.tabs) => {
    if (this.isAllVisibleTabScope(tabs)) {
      return this.duplicateFamiliesByFingerprint
    }

    const scopedTabIds = new Set(tabs.map((tab) => tab.id))
    return Array.from(this.duplicateFamiliesByFingerprint.entries()).reduce(
      (acc, [fingerPrint, family]) => {
        const scopedFamily = family.filter((tab) => scopedTabIds.has(tab.id))
        if (scopedFamily.length > 0) {
          acc.set(fingerPrint, scopedFamily)
        }
        return acc
      },
      new Map<string, Tab[]>(),
    )
  }

  getDuplicateFamilies = (tabs: Tab[] = this.tabs) => {
    return Array.from(this.getDuplicateFamilyMap(tabs).entries()).reduce(
      (acc: { [key: string]: Tab[] }, [fingerPrint, family]) => {
        acc[fingerPrint] = family
        return acc
      },
      {},
    )
  }

  getDuplicateTabsToRemove = (tabs: Tab[] = this.tabs) => {
    if (this.isAllVisibleTabScope(tabs)) {
      return this.duplicateTabsToRemove
    }
    return Array.from(this.getDuplicateFamilyMap(tabs).values())
      .filter((family) => family.length > 1)
      .flatMap((family) => family.slice(1))
  }

  getDuplicateTabsToRemoveCount = (tabs: Tab[] = this.tabs) => {
    return this.getDuplicateTabsToRemove(tabs).length
  }

  private async closeVerifiedDuplicates(
    families: Map<string, Tab[]>,
    { keepTabId, groupId }: { keepTabId?: number; groupId?: number } = {},
  ) {
    const proposed = Array.from(families).filter(([, tabs]) => tabs.length > 1)
    if (!proposed.length) return

    let liveTabs: chrome.tabs.Tab[]
    try {
      liveTabs = await browser.tabs.query(groupId == null ? {} : { groupId })
    } catch (error) {
      log.warn('Could not verify duplicate tabs', error)
      this.store.shortcutStore.showMoveHint(
        'Couldn’t refresh your tabs. Please try again.',
      )
      return
    }

    const { ignoreHash } = this.store.userStore
    const liveKeys = new Map<number, string>()
    for (const { id, url, pendingUrl, incognito } of liveTabs) {
      const key = getTabFingerprint(url, ignoreHash, incognito)
      if (
        id == null ||
        !key ||
        (pendingUrl &&
          getTabFingerprint(pendingUrl, ignoreHash, incognito) !== key)
      )
        continue
      liveKeys.set(id, key)
    }

    const duplicates: Tab[] = []
    for (const [key, tabs] of proposed) {
      const matches = tabs.filter(
        (tab) =>
          liveKeys.get(tab.id) === key &&
          !this.store.tabStore.closingTabIds.has(tab.id),
      )
      const keeper =
        keepTabId == null
          ? matches[0]
          : matches.find((tab) => tab.id === keepTabId)
      if (keeper)
        duplicates.push(...matches.filter((tab) => tab.id !== keeper.id))
    }
    if (duplicates.length) return this.store.tabStore.closeTabs(duplicates)
  }

  closeDuplicatedTab = (tab: Tab) => {
    const key = tab.fingerPrint
    const family = this.duplicateFamiliesByFingerprint.get(key)
    if (family)
      return this.closeVerifiedDuplicates(new Map([[key, family]]), {
        keepTabId: tab.id,
      })
  }

  cleanDuplicateTabs = (tabs: Tab[] = this.tabs, groupId?: number) => {
    return this.closeVerifiedDuplicates(this.getDuplicateFamilyMap(tabs), {
      groupId,
    })
  }

  cleanDuplicatedTabs = () => {
    return this.cleanDuplicateTabs(this.tabs)
  }

  getTargetWindow = (windowId: number) => {
    const win = this.windows.find((win) => win.id === windowId)
    if (!win) {
      throw new Error(
        `getTargetWindow canot find window for windowId: ${windowId}!`,
      )
    }
    return win
  }

  moveTabs = async (tabs: Tab[], windowId: number, from = 0) => {
    log.debug('moveTabs:', { tabs, windowId, from })
    await moveTabs(tabs, windowId, from)
  }

  updateViewport(height: number, width: number) {
    log.debug('WindowsStore.updateViewport:', {
      height,
      width,
      'this.height': this.height,
      'this.width': this.width,
    })
    const viewportHeight =
      typeof window !== 'undefined' ? window.innerHeight || 0 : 0
    const viewportWidth =
      typeof window !== 'undefined' ? window.innerWidth || 0 : 0
    this.lastViewportHeight = viewportHeight
    this.lastViewportWidth = viewportWidth

    const heightChanged = this.height !== height
    const widthChanged = this.width !== width
    if (!heightChanged && !widthChanged) {
      return
    }

    if (widthChanged) {
      this.width = width
    }

    if (heightChanged) {
      log.debug(
        'WindowsStore.updateViewport set height from',
        this.height,
        'to',
        height,
      )
      this.height = height
      this.repackLayout('resize')
      return
    }

    if (widthChanged && this.autoFitColumnsEnabled) {
      this.repackLayout('resize')
    }
  }

  updateHeight(height: number) {
    this.updateViewport(height, this.width)
  }

  updateScroll = (scrollTop: number, scrollLeft: number) => {
    if (this.scrollTop !== scrollTop) {
      this.scrollTop = scrollTop
    }
    if (this.scrollLeft !== scrollLeft) {
      this.scrollLeft = scrollLeft
    }
  }

  flushPendingManualRelayoutScroll = (container: HTMLElement) => {
    if (this.pendingManualRelayoutScrollLeft === null) {
      return
    }
    container.scrollLeft = Math.min(
      this.pendingManualRelayoutScrollLeft,
      Math.max(container.scrollWidth - container.clientWidth, 0),
    )
    this.pendingManualRelayoutScrollLeft = null
    this.updateScroll(container.scrollTop, container.scrollLeft)
  }

  isLayoutRepackReason = (
    reason?: LayoutRepackReason | LayoutDirtyReason,
  ): reason is LayoutRepackReason => {
    return (
      reason === 'manual' ||
      reason === 'resize' ||
      reason === 'window-change' ||
      reason === 'settings-change' ||
      reason === 'search-change' ||
      reason === 'filter-change' ||
      reason === 'initial-load' ||
      reason === 'sync' ||
      reason === 'visibility-hidden' ||
      reason === 'visibility-visible' ||
      reason === 'window-blur' ||
      reason === 'window-focus'
    )
  }

  resolveRepackReason = (
    reason: LayoutRepackReason | LayoutDirtyReason | undefined,
    fallback: LayoutRepackReason,
  ): LayoutRepackReason => {
    if (this.isLayoutRepackReason(reason)) {
      return reason
    }
    return fallback
  }

  resolveDirtyReason = (
    reason: LayoutRepackReason | LayoutDirtyReason | undefined,
    fallback: LayoutDirtyReason = 'window-browser-event',
  ): LayoutDirtyReason => {
    if (
      reason === 'group-toggle' ||
      reason === 'window-toggle' ||
      reason === 'group-browser-event' ||
      reason === 'tab-browser-event' ||
      reason === 'drag-drop' ||
      reason === 'arrange-change' ||
      reason === 'window-browser-event'
    ) {
      return reason
    }
    return fallback
  }

  shouldSuppressLifecycleTrigger = (family: 'background' | 'foreground') => {
    const now = Date.now()
    const last = this.lifecycleLastTriggeredAt[family]
    if (now - last < this.lifecycleSuppressionMs) {
      return true
    }
    this.lifecycleLastTriggeredAt[family] = now
    return false
  }

  refreshAndFlushLayoutForForeground = async (
    reason: 'visibility-visible' | 'window-focus',
  ) => {
    await this.loadAllWindows({
      repackPolicy: 'never',
      reason,
    })
    this.markLayoutDirtyIfNeeded('window-browser-event')
    this.flushLayoutIfDirty(reason)
  }

  onVisibilityChange = () => {
    if (typeof document === 'undefined') {
      return
    }
    if (document.visibilityState === 'hidden') {
      if (this.shouldSuppressLifecycleTrigger('background')) {
        return
      }
      this.flushLayoutIfDirty('visibility-hidden')
      return
    }
    if (document.visibilityState === 'visible') {
      if (this.shouldSuppressLifecycleTrigger('foreground')) {
        return
      }
      void this.refreshAndFlushLayoutForForeground('visibility-visible')
    }
  }

  onWindowBlur = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState !== 'visible'
    ) {
      return
    }
    if (this.shouldSuppressLifecycleTrigger('background')) {
      return
    }
    this.flushLayoutIfDirty('window-blur')
  }

  onWindowFocus = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState !== 'visible'
    ) {
      return
    }
    if (this.shouldSuppressLifecycleTrigger('foreground')) {
      return
    }
    void this.refreshAndFlushLayoutForForeground('window-focus')
  }

  bindLifecycleLayoutRefresh = () => {
    if (
      this.lifecycleListenersBound ||
      typeof document === 'undefined' ||
      typeof window === 'undefined'
    ) {
      return
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange)
    window.addEventListener('blur', this.onWindowBlur)
    window.addEventListener('focus', this.onWindowFocus)
    this.lifecycleListenersBound = true
  }

  unbindLifecycleLayoutRefresh = () => {
    if (
      !this.lifecycleListenersBound ||
      typeof document === 'undefined' ||
      typeof window === 'undefined'
    ) {
      return
    }
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    window.removeEventListener('blur', this.onWindowBlur)
    window.removeEventListener('focus', this.onWindowFocus)
    this.lifecycleListenersBound = false
  }

  syncAllWindows = ({
    revealActiveTab = false,
    origin = 'programmatic',
    moveDomFocus = true,
  }: {
    revealActiveTab?: boolean
    origin?: FocusOrigin
    moveDomFocus?: boolean
  } = {}) => {
    if (isSafari && this.windowLoadState === 'failed')
      safariState.dismissError()
    this.windowLoadState = this.hasStaleWindowSnapshot ? 'retrying' : 'loading'
    const sync = this.loadAllWindows({
      repackPolicy: 'always',
      reason: 'sync',
    }).then(() => {
      if (revealActiveTab) {
        this.pendingFocusedItemReveal = Boolean(
          this.focusActiveTabInLastFocusedWindow({
            origin,
            moveDomFocus,
            reveal: false,
          }),
        )
      }
    })
    // Fire-and-forget controls use the workspace error state. Awaiting callers
    // such as move recovery still receive the rejection.
    void sync.catch((error) => log.warn('Window sync failed', { error }))
    return sync
  }

  repackLayoutAndRevealActiveTab = (origin: FocusOrigin = 'programmatic') => {
    const previousScrollLeft = this.scrollLeft
    const previousColumns =
      origin === 'mouse' ? this.columnLayoutsWithPosition : []
    // Keep a surviving window at the same viewport position when columns move.
    const occupiedColumns = previousColumns.filter(
      (column) => column.windows.length > 0,
    )
    const anchorColumn =
      previousColumns.find(
        (column) =>
          column.windows.length > 0 && column.right > previousScrollLeft,
      ) || occupiedColumns[occupiedColumns.length - 1]
    const anchorWindowId =
      anchorColumn?.windows.find(
        ({ top, bottom }) =>
          bottom > this.scrollTop && top < this.scrollTop + this.height,
      )?.windowId ?? anchorColumn?.windows[0]?.windowId
    if (this.hasWindowLastUsedLayoutCandidate()) {
      this.applyWindowLastUsedLayout('manual')
    } else {
      this.windowLastUsedLayoutDirty = false
      this.repackLayout('manual')
    }
    this.pendingKeyboardFocusVerification = null
    if (origin === 'mouse') {
      const nextColumn = this.columnLayoutsWithPosition.find((column) =>
        column.windows.some(({ windowId }) => windowId === anchorWindowId),
      )
      const anchoredLeft =
        anchorColumn && nextColumn
          ? previousScrollLeft + nextColumn.left - anchorColumn.left
          : previousScrollLeft
      this.pendingManualRelayoutScrollLeft = Math.max(
        0,
        Math.min(anchoredLeft, this.totalContentWidth - this.width),
      )
      this.scrollLeft = this.pendingManualRelayoutScrollLeft
      return false
    }
    const focusedActiveTab = this.focusActiveTabInLastFocusedWindow({
      origin,
      reveal: true,
    })
    if (!focusedActiveTab && origin === 'keyboard') {
      this.store.focusStore?.defocus?.()
      this.store.searchStore?.focus?.()
    } else if (focusedActiveTab && origin === 'keyboard') {
      this.pendingKeyboardFocusVerification = focusedActiveTab
    }
    return Boolean(focusedActiveTab)
  }

  loadAllWindows = async (options: LoadAllWindowsOptions = {}) => {
    if (this.windowRefresh) this.pendingWindowRepair = true
    this.windowRefresh = undefined
    if (!this.initialWindowLoadStarted) {
      this.initialWindowLoadStarted = true
    }
    const loadRequestId = (this.windowLoadRequestId += 1)
    const focusRequest = this.acceptedFocusRequestId
    let snapshotRevision = this.tabSnapshotRevision
    this.pendingSnapshotChanges = new WindowSnapshotChanges()
    const { repackPolicy, reason, preserveWindowOrder = true } = options
    log.debug('loadAllWindows', { repackPolicy, reason, preserveWindowOrder })
    const wasInitialLoading = this.initialLoading
    const policy: LoadRepackPolicy =
      repackPolicy || (wasInitialLoading ? 'always' : 'if-clean')
    const resolvedRepackReason = this.resolveRepackReason(
      reason,
      wasInitialLoading ? 'initial-load' : 'window-change',
    )
    // A repair deferred to this full read has no other request to fall back
    // on. Retry it once, including when a newer Sync took over the repair.
    let retriedRepair = false
    const readWindows = () =>
      browser.windows.getAll({ populate: true }).catch((error: unknown) => {
        if (
          loadRequestId !== this.windowLoadRequestId ||
          !this.pendingWindowRepair ||
          retriedRepair
        )
          throw error
        retriedRepair = true
        snapshotRevision = this.tabSnapshotRevision
        this.pendingSnapshotChanges = new WindowSnapshotChanges()
        return browser.windows.getAll({ populate: true })
      })
    const reportReadFailure = (error: unknown): never => {
      if (loadRequestId === this.windowLoadRequestId)
        this.pendingSnapshotChanges = undefined
      if (
        loadRequestId === this.windowLoadRequestId &&
        (this.initialLoading || this.pendingWindowRepair)
      ) {
        runInAction(() => {
          this.windowLoadState = 'failed'
        })
      }
      throw error
    }
    const [snapshot, storedLastFocusedWindowId, currentWindow] =
      await Promise.all([
        readWindows(),
        getLastFocusedWindowId({ fromManager: true }),
        browser.windows
          .getCurrent({
            populate: true,
          })
          .catch(() => null),
      ]).catch(reportReadFailure)
    if (loadRequestId !== this.windowLoadRequestId) return
    const shouldApplyWindowLastUsedLayout =
      this.shouldApplyWindowLastUsedLayout(reason, wasInitialLoading)
    const windowLastUsedState = await this.readWindowLastUsedState()
    if (loadRequestId !== this.windowLoadRequestId) {
      log.debug('WindowsStore.loadAllWindows ignored stale result', {
        loadRequestId,
        latestLoadRequestId: this.windowLoadRequestId,
        reason,
      })
      return
    }
    // A transfer, move or removal can change a whole window's order. Ordinary
    // creates and metadata updates carry enough information to apply directly.
    let result = snapshot
    let windows: chrome.windows.Window[]
    while (true) {
      if (snapshotRevision === this.tabSnapshotRevision) {
        windows = this.pendingSnapshotChanges.apply(result)
        if (windows) break
      }
      snapshotRevision = this.tabSnapshotRevision
      this.pendingSnapshotChanges = new WindowSnapshotChanges()
      result = await readWindows().catch(reportReadFailure)
      if (loadRequestId !== this.windowLoadRequestId) return
    }
    this.pendingSnapshotChanges = undefined
    this.pendingWindowRepair = false
    const currentFocusedWindowId =
      currentWindow &&
      currentWindow.focused &&
      !isSelfPopup(currentWindow) &&
      typeof currentWindow.id === 'number'
        ? currentWindow.id
        : null
    if (focusRequest === this.acceptedFocusRequestId) {
      // Only the window list is retried after a close. A stale focus ID
      // would block the next tab activation from restoring keyboard focus.
      const id = currentFocusedWindowId ?? storedLastFocusedWindowId
      this.setBrowserFocus(
        id != null && windows.some((win) => win.id === id) ? id : null,
      )
    }
    log.debug('lastFocusedWindowId:', this.lastFocusedWindowId)
    const previousWindowOrder = preserveWindowOrder
      ? new Map(this.windows.map((win, index) => [win.id, index]))
      : new Map<number, number>()

    const selection = this.store.tabStore?.selection
    // A selected app-window tab can remain selected while that window is
    // hidden by a setting. Keep its owner current without rendering it.
    const existingWindows = new Map<number, Window>()
    for (const tab of selection?.values() || []) {
      if (tab.win) existingWindows.set(tab.win.id, tab.win)
    }
    this.windows.forEach((win) => existingWindows.set(win.id, win))
    const displayedWindowIds = new Set(this.windows.map((win) => win.id))
    // A stale selected owner may still contain a tab that now belongs to a
    // displayed window. Prefer the displayed model for each tab ID.
    const existingTabs = new Map(
      [
        ...Array.from(existingWindows.values()).filter(
          (win) => !displayedWindowIds.has(win.id),
        ),
        ...this.windows,
      ].flatMap((win) => win.tabs.map((tab) => [tab.id, tab] as const)),
    )
    const nextWindows: Window[] = []
    const currentTabs = new Map<number, Tab>()
    for (const info of windows) {
      const visible =
        notSelfPopup(info) &&
        (this.store.userStore.showAppWindow || info.type !== 'app')
      const hasSelection = info.tabs?.some((tab) => selection?.has(tab.id))
      if (!visible && !hasSelection) continue
      const win =
        existingWindows.get(info.id) ||
        new Window({ ...info, tabs: [] }, this.store)
      win.updateSnapshot(info, existingTabs)
      if (visible) nextWindows.push(win)
      win.tabs.forEach((tab) => currentTabs.set(tab.id, tab))
    }

    if (this.isLastUsedWindowOrderEnabled()) {
      const liveWindowIds = new Set(nextWindows.map((win) => win.id))
      const privateWindowIds = new Set(
        nextWindows.filter((win) => win.incognito).map((win) => win.id),
      )
      const regularWindowIds = new Set(
        nextWindows.filter((win) => !win.incognito).map((win) => win.id),
      )
      // Current window metadata is authoritative when reading either store.
      const storedRegularLastUsed = normalizeWindowTimestamps(
        windowLastUsedState?.regularLastUsed,
      )
      const storedPrivateLastUsed = normalizeWindowTimestamps(
        windowLastUsedState?.privateLastUsed,
      )
      const storedLastUsed = {
        ...normalizeWindowTimestamps(storedRegularLastUsed, regularWindowIds),
        ...normalizeWindowTimestamps(storedPrivateLastUsed, privateWindowIds),
      }
      const mergedLastUsed = mergeWindowLastUsedAt(
        this.windowLastUsedAt,
        storedLastUsed,
      )
      this.windowLastUsedAt = normalizeWindowTimestamps(
        mergedLastUsed,
        liveWindowIds,
      )
      if (
        Object.keys(this.windowLastUsedAt).length !==
          Object.keys(mergedLastUsed).length ||
        Object.keys(storedLastUsed).length !==
          Object.keys(storedRegularLastUsed).length +
            Object.keys(storedPrivateLastUsed).length ||
        nextWindows.some((win) => this.pendingAttachWindows.has(win.id))
      )
        this.persistWindowLastUsedAt(nextWindows, undefined, true)
      // Refresh the fallback for windows without a saved timestamp on each load.
      if (windowLastUsedState) {
        this.windowLastFocusedAt = {
          ...normalizeWindowTimestamps(
            windowLastUsedState.regularLastFocused,
            regularWindowIds,
          ),
          ...normalizeWindowTimestamps(
            windowLastUsedState.privateLastFocused,
            privateWindowIds,
          ),
        }
        this.windowOrderFromTabHistory = getWindowOrderFromTabHistory(
          windowLastUsedState.history,
          liveWindowIds,
        )
      }
    } else {
      this.windowLastFocusedAt = {}
      this.windowOrderFromTabHistory = []
      this.windowLastUsedColumnLayout = null
      this.windowLastUsedLayoutDirty = false
    }

    const sortedWindows = this.sortWindowsForDisplay(
      nextWindows,
      previousWindowOrder,
    )
    if (
      sortedWindows.length !== this.windows.length ||
      sortedWindows.some((win, index) => win !== this.windows[index])
    ) {
      this.windows = sortedWindows
    }
    this.store.hiddenWindowStore?.reconcileWindowVisibility?.(windows)
    for (const tabId of selection?.keys() || []) {
      const current = currentTabs.get(tabId)
      if (!current) selection.delete(tabId)
      else if (selection.get(tabId) !== current) selection.set(tabId, current)
    }
    this.reconcileFocusedModels()

    const applyWindowLastUsedLayoutIfAvailable = () => {
      if (!shouldApplyWindowLastUsedLayout) {
        return false
      }
      if (!this.hasWindowLastUsedLayoutCandidate()) {
        this.windowLastUsedLayoutDirty = false
        return false
      }
      return this.applyWindowLastUsedLayout(resolvedRepackReason)
    }

    if (
      policy === 'always' ||
      this.pendingAttachWindows.size > 0 ||
      (wasInitialLoading && shouldApplyWindowLastUsedLayout)
    ) {
      this.pendingAttachWindows.clear()
      if (!applyWindowLastUsedLayoutIfAvailable()) {
        this.repackLayout(resolvedRepackReason)
      }
    } else if (policy === 'if-clean') {
      if (!this.layoutDirty) {
        if (!applyWindowLastUsedLayoutIfAvailable()) {
          this.repackLayout(resolvedRepackReason)
        }
      } else {
        this.markLayoutDirtyIfNeeded(this.resolveDirtyReason(reason))
      }
    } else {
      this.markLayoutDirtyIfNeeded(this.resolveDirtyReason(reason))
    }

    if (wasInitialLoading) {
      this.windowMounted()
    }
    this.windowLoadState = 'ready'
    if (
      !this.hasAppliedInitialDefaultFocus &&
      this.store.focusStore?.setDefaultFocusedTabWithOptions
    ) {
      this.hasAppliedInitialDefaultFocus = true
      this.pendingFocusedItemReveal =
        this.store.focusStore.setDefaultFocusedTabWithOptions({
          reveal: false,
          fallbackWhenActiveHidden: false,
        }) === true
    }
  }

  getAllWindows = (options?: LoadAllWindowsOptions) => {
    log.debug('getAllWindows:', { batching: this.batching })
    if (this.batching) {
      return
    }
    return this.loadAllWindows(options)
  }

  updateAllWindows = debounce(
    () =>
      this.getAllWindows({
        repackPolicy: 'never',
        reason: 'window-browser-event',
      }),
    1000,
    {
      leading: true,
      trailing: true,
    },
  )
}
