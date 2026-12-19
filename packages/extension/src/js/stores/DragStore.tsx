import { makeAutoObservable } from 'mobx'
import Store from 'stores'
import Tab from './Tab'
import log from 'libs/log'
import { browser } from 'libs'
import {
  getNewWindowMoveHint,
  getTabInsertIndex,
  getTabInsertIndices,
  getTabMoveDestinationHint,
  GroupMembershipChangedError,
  mixedDropHint,
  planTabMove,
} from 'libs/tabMovePlan'

export type DropSource =
  | 'tab-row'
  | 'group-header'
  | 'group-destination'
  | 'group-edge'
  | 'window-zone'
  | 'tab-relative'

export type WindowEdge = 'beginning' | 'end'

const unpinGroupHint = 'Unpin selected tabs before adding them to a group'

export type DropPreviewTarget = {
  targetId: string | symbol
  destination: WindowEdge | 'new-window' | 'tree' | 'tab'
  windowId?: number
  groupId?: number
  tabId?: number
  before?: boolean
  blockedHint?: string
  label?: string
  labelParts?: {
    prefix: string
    opening: string
    name: string
    closing: string
    suffix: string
  }
}

export type DropAtOptions = {
  windowId: number
  index: number
  targetGroupId?: number
  targetTabId?: number
  before?: boolean
  forceUngroup?: boolean
  source?: DropSource
  windowEdge?: WindowEdge
  groupEdge?: WindowEdge
}

type TreeDropPlan = { branch: Tab[] } | { blockedHint: string }

type TreeDropTab = Pick<Tab, 'id' | 'windowId' | 'groupId' | 'pinned'>

type GroupBoundTab = {
  groupId: number | null | undefined
}

type BlankSpaceMoveBlock =
  | {
      kind: 'group'
      groupId: number
      tabs: Tab[]
    }
  | {
      kind: 'tabs'
      tabs: Tab[]
    }

export default class DragStore {
  store: Store

  constructor(store: Store) {
    makeAutoObservable(this)

    this.store = store
  }

  dropped = false

  dragging = false

  pendingWindowEdgeDrop = false

  dragOriginWindowId: number | null = null

  dragOriginTabId: number | null = null

  dragOriginGroupId: number | null = null

  get dragOriginRowIndex() {
    if (!this.dragging || this.dragOriginWindowId == null) return -1
    const win = this.store.windowStore.windows.find(
      (candidate) => candidate.id === this.dragOriginWindowId,
    )
    return (
      win?.rows.findIndex((row) =>
        row.kind === 'tab'
          ? row.tabId === this.dragOriginTabId
          : row.groupId === this.dragOriginGroupId,
      ) ?? -1
    )
  }

  dragSource: DropSource = 'tab-row'

  dropPreviewTarget: DropPreviewTarget | null = null

  private previousSelection: Tab[] | null = null
  private dropError: { hint: string; ids: number[] } | null = null

  get mixedSelection() {
    return this.dragging && !!getNewWindowMoveHint(this.store.tabStore.sources)
  }

  get draggingPins() {
    return (
      this.dragging && this.store.tabStore.sources.some((tab) => tab.pinned)
    )
  }

  private matchesDropSelection(ids: number[]) {
    const { selection } = this.store.tabStore
    if (!selection.size || selection.size > ids.length) return false
    // A failed move can race tab removal. Keep recovery available for the
    // survivors, but never carry it over to a different selection. Include
    // collapsed windows when distinguishing a closed tab from a deselection.
    let selected = 0
    for (const id of ids) {
      if (selection.has(id)) selected++
      else if (this.store.windowStore.windows.some((win) => win.getTabById(id)))
        return false
    }
    return selected === selection.size
  }

  get dropFailure() {
    if (!this.dropError) return
    const { ids, hint } = this.dropError
    if (!this.matchesDropSelection(ids)) return
    if (
      hint === mixedDropHint &&
      !getNewWindowMoveHint(this.store.tabStore.sources)
    )
      return
    // A tab's own Unpin action preserves the selection.
    if (
      hint === unpinGroupHint &&
      !this.store.tabStore.sources.some((tab) => tab.pinned)
    )
      return
    return hint
  }

  private restoreSelection = (previous: Tab[] | null) => {
    if (!previous) return
    const { selection } = this.store.tabStore
    selection.clear()
    for (const tab of previous) {
      const live = tab.win?.getTabById(tab.id)
      if (live) selection.set(live.id, live)
    }
  }

  dismissDropFailure = () => {
    this.dropError = null
  }

  reportDropFailure = (
    hint: string,
    ids = Array.from(this.store.tabStore.selection.keys()),
  ) => {
    if (this.matchesDropSelection(ids)) this.dropError = { hint, ids }
  }

  get groupDropEdge() {
    const target = this.dropPreviewTarget
    if (
      target?.groupId == null ||
      target.blockedHint ||
      (target.destination !== 'beginning' && target.destination !== 'end')
    )
      return
    // Search may expose children of a collapsed group, or hide the last
    // browser tab of an expanded group. Anchor the edge to the displayed rows.
    const win = this.store.windowStore.windows.find(
      (win) => win.id === target.windowId,
    )
    const rows = win?.rows ?? []
    let lastTabId: number | undefined
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]
      if (row.kind === 'tab' && row.groupId === target.groupId) {
        lastTabId = row.tabId
        break
      }
    }
    return { ...target, lastTabId }
  }

  // Like dropAt, measure the requested index among tabs that stay in the
  // destination. A mixed selection can have two distinct insertion points.
  get pinDropBoundary() {
    const target = this.dropPreviewTarget
    if (
      !target ||
      target.blockedHint ||
      target.windowId == null ||
      (target.groupId != null && !this.movingWholeGroups)
    )
      return
    const win = this.store.windowStore.windows.find(
      (win) => win.id === target.windowId,
    )
    if (!win) return
    const { sources, selection } = this.store.tabStore
    if (!this.draggingPins && !win.tabs[0]?.pinned) return
    const remaining = this.getUnselectedTabs(win.tabs)
    let index = target.destination === 'end' ? remaining.length : 0
    if (target.groupId != null) {
      const bounds = this.getGroupBounds(remaining, target.groupId)
      if (!bounds) return
      index = target.destination === 'end' ? bounds.end + 1 : bounds.start
    } else if (target.tabId != null) {
      const rowIndex = remaining.findIndex((tab) => tab.id === target.tabId)
      if (rowIndex < 0) return
      index = rowIndex + (target.before ? 0 : 1)
    }
    const pin = this.draggingPins
    const loose = sources.some((tab) => !tab.pinned)
    const gaps = getTabInsertIndices(remaining, index)
    if ((!pin || gaps.pinned === index) && (!loose || gaps.unpinned === index))
      return

    let afterTabId: number | undefined
    for (const row of win.rows) {
      if (row.kind !== 'tab' || !win.getTabById(row.tabId)?.pinned) break
      if (!selection.has(row.tabId)) afterTabId = row.tabId
    }
    const split = pin && loose
    return {
      windowId: win.id,
      afterTabId,
      split,
      label: split
        ? 'Pinned and unpinned tabs move separately'
        : pin && gaps.pinned === 0
          ? 'Move to beginning'
          : pin
            ? 'End of pinned tabs'
            : 'After pinned tabs',
    }
  }

  // Only pointer moves use the inline recovery UI. Keyboard and palette
  // callers consume the same move methods' return values themselves.
  handleDrop = async (move: Promise<string | void>) => {
    // The drop callback ran, so dragend must not restore an earlier selection,
    // even if validation rejected the move before the first await.
    this.previousSelection = null
    const ids = Array.from(this.store.tabStore.selection.keys())
    try {
      const hint = await move
      if (hint) this.reportDropFailure(hint, ids)
    } catch (error) {
      log.warn('Could not complete the drop', error)
      this.reportDropFailure('Could not move tabs. Please try again.', ids)
    }
  }

  setDropPreviewTarget = (target: DropPreviewTarget) => {
    const previous = this.dropPreviewTarget
    if (
      previous?.targetId !== target.targetId ||
      previous?.destination !== target.destination ||
      previous?.windowId !== target.windowId ||
      previous?.groupId !== target.groupId ||
      previous?.tabId !== target.tabId ||
      previous?.before !== target.before ||
      previous?.blockedHint !== target.blockedHint ||
      previous?.label !== target.label ||
      previous?.labelParts?.name !== target.labelParts?.name
    ) {
      this.dropPreviewTarget = target
    }
  }

  clearDropPreviewTarget = (targetId: DropPreviewTarget['targetId']) => {
    if (this.dropPreviewTarget?.targetId === targetId) {
      this.dropPreviewTarget = null
    }
  }

  dragStartTab = (tab: Tab) => {
    if (this.pendingWindowEdgeDrop) {
      return null
    }
    tab.unhover()
    this.dismissDropFailure()
    this.previousSelection = null
    this.dropPreviewTarget = null
    this.dropped = false
    this.dragging = true
    this.dragOriginWindowId = tab.windowId
    this.dragOriginTabId = tab.id
    this.dragOriginGroupId = null
    this.dragSource = 'tab-row'
    const { selection, unselectAll } = this.store.tabStore
    if (!selection.has(tab.id)) {
      this.previousSelection = Array.from(selection.values())
      unselectAll()
    }
    selection.set(tab.id, tab)
    return selection
  }

  dragStartGroup = (groupId: number) => {
    if (this.pendingWindowEdgeDrop) {
      return null
    }
    this.dropped = false
    this.dropPreviewTarget = null
    this.dragging = false
    this.dragOriginWindowId = null
    this.dragOriginTabId = null
    this.dragOriginGroupId = null
    this.dragSource = 'tab-row'
    const { selection, unselectAll } = this.store.tabStore
    if (this.isNoGroupId(groupId) || !this.store.tabGroupStore) {
      return null
    }
    const groupTabs = this.store.tabGroupStore.getTabsForGroup(groupId)
    if (!groupTabs.length) {
      return null
    }
    this.dragging = true
    this.dragOriginWindowId = groupTabs[0].windowId
    this.dragOriginGroupId = groupId
    this.dragSource = 'group-header'
    this.dismissDropFailure()
    this.previousSelection = Array.from(selection.values())
    unselectAll()
    groupTabs.forEach((tab) => {
      selection.set(tab.id, tab)
    })
    return selection
  }

  dragStart = (tab: Tab) => this.dragStartTab(tab)

  dragEnd = () => {
    const blockedHint = this.dropPreviewTarget?.blockedHint
    const previous = this.previousSelection
    this.previousSelection = null
    this.dropPreviewTarget = null
    this.dragging = false
    this.dragOriginWindowId = null
    this.dragOriginTabId = null
    this.dragOriginGroupId = null
    this.dragSource = 'tab-row'
    if (this.dropped || this.pendingWindowEdgeDrop) return
    if (blockedHint) {
      this.reportDropFailure(blockedHint)
      // Chrome sends the same dragend for Escape and an invalid release.
      // A native Escape cancellation is followed by keyup without keydown.
      // Stop listening as soon as the next interaction starts.
      const controller = new AbortController()
      const options = { capture: true, signal: controller.signal }
      const stop = () => controller.abort()
      window.addEventListener('pointerdown', stop, options)
      window.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'Escape' || !event.repeat) stop()
        },
        options,
      )
      // Search can regain focus when the toolbar remounts. Ignore blur
      // events from its descendants while waiting for the native Escape.
      window.addEventListener('blur', stop, { signal: controller.signal })
      window.addEventListener(
        'keyup',
        (event) => {
          // Modifiers held during the drag can be released before Escape.
          if (
            ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(event.key)
          )
            return
          stop()
          if (event.key === 'Escape' && this.dropFailure === blockedHint) {
            this.dismissDropFailure()
            this.restoreSelection(previous)
          }
        },
        options,
      )
    } else {
      this.restoreSelection(previous)
    }
  }

  clear = () => {
    this.dropPreviewTarget = null
    this.clearSelection()
    this.dropped = false
  }

  clearSelection = () => {
    this.store.tabStore.selection.clear()
  }

  getUnselectedTabs = (tabs: Tab[]) => {
    return tabs.filter((x) => !this.store.tabStore.selection.has(x.id))
  }

  getNoGroupId = () => this.store.tabGroupStore?.getNoGroupId?.() ?? -1

  hasTabGroupsApi = () => !!this.store.tabGroupStore?.hasTabGroupsApi?.()

  canMutateGroups = () => !!this.store.tabGroupStore?.canMutateGroups?.()

  canMoveGroups = () => !!this.store.tabGroupStore?.canMoveGroups?.()

  isNoGroupId = (groupId: number) => groupId === this.getNoGroupId()

  getGroupBounds = (tabs: GroupBoundTab[], groupId: number) => {
    if (this.isNoGroupId(groupId)) {
      return null
    }
    let start = -1
    let end = -1
    for (let i = 0; i < tabs.length; i++) {
      if (tabs[i].groupId !== groupId) {
        continue
      }
      if (start === -1) {
        start = i
      }
      end = i
    }
    if (start === -1 || end === -1) {
      return null
    }
    return { start, end }
  }

  getSingleGroupId = (tabs: Tab[]) => {
    if (!tabs.length) {
      return this.getNoGroupId()
    }
    const firstGroupId = tabs[0].groupId
    if (this.isNoGroupId(firstGroupId)) {
      return this.getNoGroupId()
    }
    const allFromSameGroup = tabs.every((x) => x.groupId === firstGroupId)
    if (!allFromSameGroup) {
      return this.getNoGroupId()
    }
    return firstGroupId
  }

  isWholeGroupSelection = (groupId: number, tabs: Tab[]) => {
    if (this.isNoGroupId(groupId) || !this.store.tabGroupStore) {
      return false
    }
    const groupTabs = this.store.tabGroupStore.getTabsForGroup(groupId)
    if (!groupTabs.length || groupTabs.length !== tabs.length) {
      return false
    }
    const selectedIds = new Set(tabs.map((x) => x.id))
    return groupTabs.every((x) => selectedIds.has(x.id))
  }

  getWholeSelectedGroupIds = (tabs: Tab[]) => {
    const groupedTabsByGroupId = new Map<number, Tab[]>()
    tabs.forEach((tab) => {
      if (this.isNoGroupId(tab.groupId)) {
        return
      }
      const groupTabs = groupedTabsByGroupId.get(tab.groupId) ?? []
      groupTabs.push(tab)
      groupedTabsByGroupId.set(tab.groupId, groupTabs)
    })
    return new Set(
      Array.from(groupedTabsByGroupId.entries())
        .filter(([groupId, groupTabs]) =>
          this.isWholeGroupSelection(groupId, groupTabs),
        )
        .map(([groupId]) => groupId),
    )
  }

  getBlankSpaceMoveBlocks = (
    tabs: Tab[],
    wholeSelectedGroupIds: Set<number>,
  ): BlankSpaceMoveBlock[] => {
    const orderedTabs = tabs.slice()
    const seenGroupIds = new Set<number>()
    const blocks: BlankSpaceMoveBlock[] = []

    for (const tab of orderedTabs) {
      if (
        !this.isNoGroupId(tab.groupId) &&
        wholeSelectedGroupIds.has(tab.groupId)
      ) {
        if (seenGroupIds.has(tab.groupId)) {
          continue
        }
        seenGroupIds.add(tab.groupId)
        blocks.push({
          kind: 'group',
          groupId: tab.groupId,
          tabs: orderedTabs.filter(
            (candidate) => candidate.groupId === tab.groupId,
          ),
        })
        continue
      }
      blocks.push({
        kind: 'tabs',
        tabs: [tab],
      })
    }

    return blocks
  }

  moveBlankSpaceBlocks = async (
    sources: Tab[],
    wholeSelectedGroupIds: Set<number>,
    windowId: number,
    index: number,
  ) => {
    const blocks = this.getBlankSpaceMoveBlocks(sources, wholeSelectedGroupIds)
    const collapsedGroups =
      process.env.TARGET_BROWSER === 'firefox'
        ? new Map<number, boolean | undefined>(
            Array.from(
              wholeSelectedGroupIds,
              (id) =>
                [
                  id,
                  this.store.tabGroupStore.getTabGroup(id)?.collapsed,
                ] as const,
            ),
          )
        : new Map<number, boolean>()
    // Selection can retain old window IDs after Chrome transfers tabs. Resolve
    // by stable tab ID so active source tabs still move last in their new window.
    const browserSources = await Promise.all(
      sources.map((tab) => this.getTabFromBrowser(tab.id)),
    )
    const currentTabs = new Map(browserSources.map((tab) => [tab.id, tab]))
    const currentSources = sources.map((tab) => ({
      ...tab,
      ...currentTabs.get(tab.id),
      pinned: tab.pinned,
    }))
    const destination = await this.getWindowTabsFromBrowser(windowId)
    const planned = planTabMove(currentSources, destination, index)
    const positions = new Map(planned.map((tab, index) => [tab.id, index]))
    const reverseBlocks = blocks
      .slice()
      .sort((a, b) => positions.get(b.tabs[0].id) - positions.get(a.tabs[0].id))
    const containsSourceActiveTab = (block: BlankSpaceMoveBlock) =>
      block.tabs.some((tab) => {
        const current = currentTabs.get(tab.id)
        return current?.active && current.windowId !== windowId
      })
    const order = [
      ...reverseBlocks.filter((block) => !containsSourceActiveTab(block)),
      ...reverseBlocks.filter(containsSourceActiveTab),
    ]
    const pendingIds = new Set(sources.map((tab) => tab.id))
    for (const block of order) {
      const blockIds = new Set(block.tabs.map((tab) => tab.id))
      blockIds.forEach((id) => pendingIds.delete(id))
      const remaining = (await this.getWindowTabsFromBrowser(windowId)).filter(
        (tab) => !blockIds.has(tab.id),
      )
      const remainingIds = new Set(remaining.map((tab) => tab.id))
      const lastPosition = positions.get(block.tabs[block.tabs.length - 1].id)
      const next = planned
        .slice(lastPosition + 1)
        .find((tab) => !pendingIds.has(tab.id) && remainingIds.has(tab.id))
      const nextIndex = next
        ? remaining.findIndex((tab) => tab.id === next.id)
        : -1
      if (block.kind === 'group') {
        await this.store.tabGroupStore.moveGroup(
          block.groupId,
          {
            windowId,
            index:
              nextIndex === -1
                ? -1
                : getTabInsertIndex(remaining, { pinned: false }, nextIndex),
          },
          Array.from(blockIds),
        )
      } else {
        await this.store.windowStore.moveTabs(block.tabs, windowId, nextIndex)
      }
    }
    // A later Firefox group transfer can expand a group already placed in the
    // destination. Reapply collapsed state after the entire block move ends.
    for (const [groupId, collapsed] of collapsedGroups) {
      if (collapsed == null) continue
      const group = await this.store.tabGroupStore.getGroup(groupId)
      if (group && group.collapsed !== collapsed) {
        await this.store.tabGroupStore.updateTabGroup(groupId, { collapsed })
      }
    }
  }

  getTargetIndex = (winTabs: Tab[], targetTab: Tab, before: boolean) => {
    const targetGroupId = targetTab.groupId
    if (
      !this.hasTabGroupsApi() ||
      this.isNoGroupId(targetGroupId) ||
      !this.store.tabGroupStore
    ) {
      return targetTab.index + (before ? 0 : 1)
    }
    const sourceGroupId = this.getSingleGroupId(this.store.tabStore.sources)
    if (sourceGroupId === targetGroupId) {
      return targetTab.index + (before ? 0 : 1)
    }
    const bounds = this.getGroupBounds(winTabs, targetGroupId)
    if (!bounds) {
      return targetTab.index + (before ? 0 : 1)
    }
    return before ? bounds.start : bounds.end + 1
  }

  getResolvedTargetIndex = (winTabs: Tab[], options: DropAtOptions) => {
    const { source, targetGroupId, index } = options
    if (
      (source === 'group-header' || source === 'group-edge') &&
      targetGroupId != null &&
      !this.isNoGroupId(targetGroupId)
    ) {
      const bounds = this.getGroupBounds(winTabs, targetGroupId)
      if (bounds) {
        return options.groupEdge === 'end' ? bounds.end + 1 : bounds.start
      }
    }
    return index
  }

  getTargetGroupOffset = (
    winTabs: Tab[],
    targetGroupId: number,
    targetIndex: number,
  ) => {
    if (this.isNoGroupId(targetGroupId)) {
      return 0
    }
    const bounds = this.getGroupBounds(winTabs, targetGroupId)
    if (!bounds) {
      return 0
    }
    const groupSize = bounds.end - bounds.start + 1
    return Math.max(0, Math.min(targetIndex - bounds.start, groupSize))
  }

  getTabFromBrowser = async (tabId: number) => browser.tabs.get(tabId)

  getWindowTabsFromBrowser = async (windowId: number) => {
    const tabs = await browser.tabs.query({ windowId })
    return tabs.slice().sort((a, b) => {
      return (a.index ?? 0) - (b.index ?? 0)
    })
  }

  getGroupTabIdsFromBrowser = async (windowId: number, groupId: number) => {
    const tabs = await this.getWindowTabsFromBrowser(windowId)
    return tabs.flatMap((tab) => {
      if (tab.groupId === groupId && typeof tab.id === 'number') {
        return [tab.id]
      }
      return []
    })
  }

  joinUngroupedTabsToTargetGroup = async ({
    sources,
    sourceTabIds,
    windowId,
    targetGroupId,
    targetGroupOffset,
    targetTabId,
    before,
    fallbackIndex,
  }: {
    sources: Tab[]
    sourceTabIds: number[]
    windowId: number
    targetGroupId: number
    targetGroupOffset: number
    targetTabId?: number
    before?: boolean
    fallbackIndex: number
  }) => {
    const initialTabs = await this.getWindowTabsFromBrowser(windowId)
    const initialBounds = this.getGroupBounds(initialTabs, targetGroupId)
    const { moveTabs } = this.store.windowStore
    const inSameWindow = sources.every((tab) => tab.windowId === windowId)

    if (!initialBounds) {
      if (!inSameWindow) {
        await moveTabs(sources, windowId, fallbackIndex)
      }
      await this.store.tabGroupStore.groupTabs(sourceTabIds, targetGroupId)
      return
    }

    const stageIndex = Math.min(initialBounds.end + 1, initialTabs.length)
    let resolvedTargetGroupOffset = targetGroupOffset
    if (typeof targetTabId === 'number') {
      const actualTargetIndex = initialTabs.findIndex(
        (tab) => tab.id === targetTabId,
      )
      if (actualTargetIndex > -1) {
        const groupSize = initialBounds.end - initialBounds.start + 1
        resolvedTargetGroupOffset = Math.max(
          0,
          Math.min(
            actualTargetIndex - initialBounds.start + (before ? 0 : 1),
            groupSize,
          ),
        )
      }
    }
    await moveTabs(sources, windowId, stageIndex)
    await this.store.tabGroupStore.groupTabs(sourceTabIds, targetGroupId)

    const groupedTabs = await this.getWindowTabsFromBrowser(windowId)
    const groupedBounds = this.getGroupBounds(groupedTabs, targetGroupId)
    if (!groupedBounds) {
      return
    }

    const finalIndex = Math.max(
      groupedBounds.start,
      Math.min(
        groupedBounds.start + resolvedTargetGroupOffset,
        groupedBounds.end + 1,
      ),
    )
    await moveTabs(sources, windowId, finalIndex)
  }

  drop = async (tab: Tab, before = true) => {
    return this.dropAt({
      windowId: tab.windowId,
      index: tab.index + (before ? 0 : 1),
      targetGroupId: tab.groupId,
      targetTabId: tab.id,
      before,
      source: 'tab-row',
    })
  }

  private get treeDropBranch(): TreeDropPlan {
    const treeStore = this.store.treeStyleTabStore
    if (!treeStore?.active)
      return { blockedHint: 'Tree Style Tab is unavailable' }
    if (this.dragSource === 'group-header') {
      return { blockedHint: 'Drag a tab or branch to nest it' }
    }
    const sources = this.store.tabStore.sources
    const selectedIds = new Set(sources.map((source) => source.id))
    const roots: Tab[] = []
    for (const source of sources) {
      const info = treeStore.getTreeInfo(source.id)
      if (!info)
        return {
          blockedHint:
            'Tree Style Tab has no hierarchy information for these tabs',
        }
      if (!info.ancestorIds.some((id) => selectedIds.has(id)))
        roots.push(source)
    }
    if (roots.length !== 1) {
      return { blockedHint: 'Select one tab or branch to nest' }
    }
    const [root] = roots
    const descendants = root.win.tabs.filter((tab) =>
      treeStore.getTreeInfo(tab.id)?.ancestorIds.includes(root.id),
    )
    const branch = [root, ...descendants]
    const branchIds = new Set(branch.map((tab) => tab.id))
    if (sources.some((source) => !branchIds.has(source.id))) {
      return {
        blockedHint:
          'Tree Style Tab has no hierarchy information for these tabs',
      }
    }
    return { branch }
  }

  private getTreeDropBlockedHint = (
    target: TreeDropTab,
    branch: TreeDropTab[],
  ) => {
    if (target.pinned || branch.some((source) => source.pinned)) {
      return 'Pinned tabs cannot be part of a tree drop'
    }
    if (branch.some((source) => source.id === target.id)) {
      return 'Choose a tab outside the dragged tree'
    }
    if (branch.some((source) => source.windowId !== target.windowId)) {
      return 'Nest tabs within the same window'
    }
    const noGroup = this.getNoGroupId()
    const targetGroup = target.groupId ?? noGroup
    if (branch.some((source) => (source.groupId ?? noGroup) !== targetGroup)) {
      return 'The source and destination tabs must share a Firefox tab group or all be ungrouped'
    }
  }

  getTreeDropPlan = (target: Tab): TreeDropPlan => {
    if (this.pendingWindowEdgeDrop) {
      return { blockedHint: 'A tab move is already in progress' }
    }
    const plan = this.treeDropBranch
    if ('blockedHint' in plan) return plan
    if (!target.treeInfo) {
      return {
        blockedHint:
          'Tree Style Tab has no hierarchy information for these tabs',
      }
    }
    const blockedHint =
      this.getTreeDropBlockedHint(target, plan.branch) ||
      getTabMoveDestinationHint(target.win, plan.branch)
    return blockedHint ? { blockedHint } : plan
  }

  dropIntoTreeTab = async (target: Tab) => {
    const plan = this.getTreeDropPlan(target)
    if ('blockedHint' in plan) return plan.blockedHint
    const treeStore = this.store.treeStyleTabStore
    const branchIds = plan.branch.map((tab) => tab.id)
    const [rootId] = branchIds
    this.pendingWindowEdgeDrop = true
    try {
      // The branch may have changed since it was shown in the drag preview.
      const liveBranch = await treeStore.getBranchIds(rootId)
      if (!liveBranch) return 'Tree Style Tab could not read the branch'
      const liveIds = new Set(liveBranch)
      if (
        liveIds.size !== branchIds.length ||
        branchIds.some((id) => !liveIds.has(id))
      ) {
        return 'The branch changed. Try the drop again'
      }
      const tabs = await this.getWindowTabsFromBrowser(target.windowId)
      const tabsById = new Map<number, TreeDropTab>(
        tabs.map((tab: TreeDropTab) => [tab.id, tab]),
      )
      const liveTarget = tabsById.get(target.id)
      const liveTabs = branchIds.map((id) => tabsById.get(id))
      if (!liveTarget || liveTabs.some((tab) => !tab)) {
        return 'Tabs changed windows or were closed. Try the drop again'
      }
      const blockedHint = this.getTreeDropBlockedHint(liveTarget, liveTabs)
      if (blockedHint) return blockedHint

      // The companion makes the single attachment and carries the descendants.
      if (!(await treeStore.attachBranch(target.id, branchIds))) {
        return 'Tree Style Tab could not attach the branch'
      }
      this.dropped = true
      for (const id of branchIds) this.store.tabStore.selection.delete(id)
    } catch (error) {
      log.warn('Could not prepare the Tree Style Tab drop', error)
      return 'Could not check the drag destination. Try the drop again'
    } finally {
      this.pendingWindowEdgeDrop = false
    }
  }

  moveSelectedTabsToWindowEdge = async (
    windowId: number,
    position: WindowEdge,
  ) => {
    if (this.pendingWindowEdgeDrop || !this.store.tabStore.selection.size) {
      return
    }
    const win = this.store.windowStore.getTargetWindow(windowId)
    const hint = getTabMoveDestinationHint(
      win,
      this.store.tabStore.selection.values(),
    )
    if (hint) {
      return hint
    }
    // HTML5 drag end fires before the asynchronous browser move settles.
    // Keep its selection until dropAt clears it on success or retains it on failure.
    this.pendingWindowEdgeDrop = true
    try {
      return await this.dropAt({
        windowId,
        index: position === 'beginning' ? 0 : win.tabs.length,
        windowEdge: position,
        forceUngroup: this.dragSource !== 'group-header',
        source: 'window-zone',
      })
    } finally {
      this.pendingWindowEdgeDrop = false
    }
  }

  getGroupMoveHint = (
    groupId: number,
    intent: 'join' | 'reorder' | 'beside' = 'join',
  ): string | undefined => {
    const { tabGroupStore, tabStore, windowStore } = this.store
    if (!tabStore.selection.size) return 'Select tabs first'
    if (!tabGroupStore.canMutateGroups()) {
      return 'Group editing is unavailable in this browser'
    }
    const group = tabGroupStore.getTabGroup(groupId)
    const win =
      group && windowStore.windows.find((win) => win.id === group.windowId)
    if (!group || !win || !tabGroupStore.getTabsForGroup(groupId).length) {
      return 'This group is no longer available'
    }
    const sources = tabStore.sources
    const hint = getTabMoveDestinationHint(win, sources)
    if (hint) return hint
    // Whole groups move beside the target. Their companion pins stay in
    // the pinned section and are never added to the target group.
    if (intent !== 'beside' && sources.some((tab) => tab.pinned)) {
      return unpinGroupHint
    }
    if (intent === 'join' && sources.every((tab) => tab.groupId === groupId)) {
      return 'Selected tabs are already in this group'
    }
  }

  get wholeSelectedGroupIds() {
    return this.getWholeSelectedGroupIds(this.store.tabStore.sources)
  }

  get movingWholeGroups() {
    return this.wholeSelectedGroupIds.size > 0
  }

  getGroupEdgeMoveHint = (groupId: number): string | undefined => {
    if (this.pendingWindowEdgeDrop) return 'A tab move is already in progress'
    const hint = this.getGroupMoveHint(
      groupId,
      this.movingWholeGroups ? 'beside' : 'reorder',
    )
    if (hint) return hint
    if (this.movingWholeGroups) {
      if (!this.canMoveGroups())
        return 'Moving groups is unavailable in this browser'
      if (this.store.tabStore.sources.some((tab) => tab.groupId === groupId))
        return 'Choose another group to move beside'
    }
  }

  moveSelectedTabsToGroupEdge = async (
    groupId: number,
    position: WindowEdge,
  ) => {
    const hint = this.getGroupEdgeMoveHint(groupId)
    if (hint) return hint
    const group = this.store.tabGroupStore.getTabGroup(groupId)
    const win = this.store.windowStore.getTargetWindow(group.windowId)
    const bounds = this.getGroupBounds(win.tabs, groupId)
    if (!bounds) return 'This group is no longer available'
    // Capture the intent before HTML5 drag end resets the drag source.
    const moveGroups = this.movingWholeGroups
    this.pendingWindowEdgeDrop = true
    try {
      return await this.dropAt({
        windowId: win.id,
        index: position === 'beginning' ? bounds.start : bounds.end + 1,
        ...(moveGroups
          ? { source: 'tab-relative' as const }
          : {
              source: 'group-edge' as const,
              targetGroupId: groupId,
              groupEdge: position,
            }),
      })
    } finally {
      this.pendingWindowEdgeDrop = false
    }
  }

  moveSelectedTabsToGroup = async (groupId: number) => {
    if (this.pendingWindowEdgeDrop) return 'A tab move is already in progress'
    const hint = this.getGroupMoveHint(groupId)
    if (hint) return hint
    const group = this.store.tabGroupStore.getTabGroup(groupId)
    const win = this.store.windowStore.getTargetWindow(group.windowId)
    const bounds = this.getGroupBounds(win.tabs, groupId)
    if (!bounds) return 'This group is no longer available'
    this.pendingWindowEdgeDrop = true
    try {
      return await this.dropAt({
        windowId: win.id,
        index: bounds.end + 1,
        targetGroupId: groupId,
        source: 'group-destination',
      })
    } finally {
      this.pendingWindowEdgeDrop = false
    }
  }

  getRelativeTabMoveHint = (tab: Tab): string | undefined => {
    if (!this.store.tabStore.selection.size) {
      return 'Select tabs to move'
    }
    if (this.store.tabStore.selection.has(tab.id)) {
      return 'Choose an unselected destination tab'
    }
    const hint = getTabMoveDestinationHint(
      tab.win,
      this.store.tabStore.selection.values(),
    )
    if (hint) return hint
    if (!this.isNoGroupId(tab.groupId))
      return this.getGroupEdgeMoveHint(tab.groupId)
  }

  moveSelectedTabsRelativeToTab = async (tab: Tab, before: boolean) => {
    if (this.pendingWindowEdgeDrop) return
    const hint = this.getRelativeTabMoveHint(tab)
    if (hint) return hint
    // Serialize keyboard and menu moves with header drops.
    this.pendingWindowEdgeDrop = true
    try {
      const preserveWholeGroups =
        this.canMoveGroups() &&
        this.getWholeSelectedGroupIds(this.store.tabStore.sources).size > 0
      if (preserveWholeGroups) {
        // Intact groups cannot be nested inside the destination's group.
        // Move blocks around its boundary, using the group API so transfers
        // keep IDs and metadata even when the source window becomes empty.
        return await this.dropAt({
          windowId: tab.windowId,
          index: this.getTargetIndex(tab.win.tabs, tab, before),
          forceUngroup: true,
          source: 'tab-relative',
        })
      } else {
        return await this.drop(tab, before)
      }
    } finally {
      this.pendingWindowEdgeDrop = false
    }
  }

  dropAt = async (options: DropAtOptions) => {
    const { moveTabs, getTargetWindow, suspend, resume } =
      this.store.windowStore
    let suspended = false
    // Raw row and bottom-edge moves also outlive the native dragend event.
    const ownsPendingDrop = this.dragging && !this.pendingWindowEdgeDrop
    if (ownsPendingDrop) this.pendingWindowEdgeDrop = true
    try {
      const sources = this.store.tabStore.sources
      if (!sources.length) {
        return
      }
      const { windowId } = options
      const win = getTargetWindow(windowId)
      // Check the entire selection before ungrouping or moving any source tabs.
      const hint = getTabMoveDestinationHint(win, sources)
      if (hint) {
        return hint
      }
      if (
        options.source === 'tab-row' &&
        options.targetGroupId != null &&
        !this.isNoGroupId(options.targetGroupId) &&
        sources.some((tab) => tab.pinned)
      ) {
        return unpinGroupHint
      }
      if (
        options.source === 'group-destination' ||
        options.source === 'group-edge'
      ) {
        const groupHint = this.getGroupMoveHint(
          options.targetGroupId,
          options.source === 'group-edge' ? 'reorder' : 'join',
        )
        if (groupHint) return groupHint
      }
      suspend([windowId, ...sources.map((tab) => tab.windowId)])
      suspended = true
      const sourceGroupId = this.getSingleGroupId(sources)
      const wholeGroupSelection = this.isWholeGroupSelection(
        sourceGroupId,
        sources,
      )
      const preserveGroupsAtBoundary =
        options.source === 'window-zone' || options.source === 'tab-relative'
      const preserveWholeGroupOnBlankSpace =
        preserveGroupsAtBoundary && wholeGroupSelection
      const wholeSelectedGroupIds = this.getWholeSelectedGroupIds(sources)
      const wholeGroupOnlySelection =
        sources.length > 0 &&
        sources.every((tab) => !this.isNoGroupId(tab.groupId)) &&
        sources.every((tab) => wholeSelectedGroupIds.has(tab.groupId))
      const shouldPreserveWholeGroupsOnBlankSpace =
        preserveGroupsAtBoundary && wholeSelectedGroupIds.size > 0
      const shouldMovePreservedWholeGroupsWithGroupApi =
        shouldPreserveWholeGroupsOnBlankSpace &&
        this.canMoveGroups() &&
        (options.source === 'tab-relative' ||
          options.windowEdge != null ||
          (sources.some((tab) => tab.windowId !== options.windowId) &&
            sources.some((tab) => this.isNoGroupId(tab.groupId))))
      const sourceTabIds = sources.map((x) => x.id)
      // Blank-space drops detach only the selected tabs that are still partial
      // group fragments; fully selected groups stay intact.
      const groupedSourceTabs = sources.filter(
        (x) => !this.isNoGroupId(x.groupId),
      )
      const groupedSourceTabIds = groupedSourceTabs.map((x) => x.id)
      const detachableGroupedSourceTabIds = groupedSourceTabs
        .filter((tab) => !wholeSelectedGroupIds.has(tab.groupId))
        .map((tab) => tab.id)
      const targetGroupId = options.targetGroupId ?? this.getNoGroupId()
      const targetTab =
        typeof options.targetTabId === 'number'
          ? win.tabs.find((tab) => tab.id === options.targetTabId)
          : null
      const targetIndex = Math.max(
        0,
        Math.min(
          options.source === 'tab-row' &&
            wholeGroupOnlySelection &&
            targetTab &&
            !this.isNoGroupId(targetGroupId)
            ? this.getTargetIndex(win.tabs, targetTab, !!options.before)
            : this.getResolvedTargetIndex(win.tabs, options),
          win.tabs.length,
        ),
      )
      // Append each source in order; a fixed index can leave gaps when moving
      // nonadjacent tabs to the end of their own window.
      const index =
        options.windowEdge === 'end'
          ? -1
          : this.getUnselectedTabs(win.tabs.slice(0, targetIndex)).length
      const hasTabGroupFlow =
        this.hasTabGroupsApi() && !!this.store.tabGroupStore
      const hasTargetGroup = !this.isNoGroupId(targetGroupId)
      const targetGroupOffset = this.getTargetGroupOffset(
        win.tabs,
        targetGroupId,
        targetIndex,
      )
      const canMoveGroup =
        hasTabGroupFlow &&
        this.canMoveGroups() &&
        !hasTargetGroup &&
        !this.isNoGroupId(sourceGroupId) &&
        sourceGroupId !== targetGroupId &&
        wholeGroupSelection &&
        (!options.forceUngroup || preserveWholeGroupOnBlankSpace)
      const shouldJoinTargetGroup =
        hasTabGroupFlow &&
        this.canMutateGroups() &&
        hasTargetGroup &&
        (sourceGroupId !== targetGroupId || options.source === 'group-edge') &&
        (options.source === 'group-header' ||
          options.source === 'group-edge' ||
          options.source === 'group-destination' ||
          !wholeGroupOnlySelection) &&
        !options.forceUngroup
      const shouldPreserveWholeGroupsOnTargetGroup =
        hasTabGroupFlow &&
        this.canMutateGroups() &&
        hasTargetGroup &&
        options.source === 'tab-row' &&
        wholeGroupOnlySelection
      const shouldDetachFromSourceGroup =
        hasTabGroupFlow &&
        this.canMutateGroups() &&
        detachableGroupedSourceTabIds.length > 0 &&
        (!!options.forceUngroup || !hasTargetGroup)
      let movedByGroupApi = false
      if (canMoveGroup) {
        // Chrome rejects a group index inside the pinned section, including
        // a row-relative move onto the first pin. Keep -1 as the end sentinel.
        const groupIndex =
          options.windowEdge === 'beginning' ||
          options.source === 'tab-relative'
            ? getTabInsertIndex(
                (await this.getWindowTabsFromBrowser(windowId)).filter(
                  (tab) => tab.groupId !== sourceGroupId,
                ),
                { pinned: false },
                index,
              )
            : index
        await this.store.tabGroupStore.moveGroup(
          sourceGroupId,
          {
            windowId,
            index: groupIndex,
          },
          sourceTabIds,
        )
        movedByGroupApi = true
      }
      if (!movedByGroupApi) {
        if (shouldDetachFromSourceGroup) {
          await this.store.tabGroupStore.ungroupTabs(
            detachableGroupedSourceTabIds,
          )
        }
        if (shouldPreserveWholeGroupsOnTargetGroup) {
          await moveTabs(sources, windowId, index)
          for (const groupId of wholeSelectedGroupIds) {
            const preservedTabIds = sources
              .filter((tab) => tab.groupId === groupId)
              .map((tab) => tab.id)
            if (preservedTabIds.length) {
              await this.store.tabGroupStore.groupTabs(preservedTabIds, groupId)
            }
          }
        } else if (shouldJoinTargetGroup) {
          const isUngroupedJoin =
            this.isNoGroupId(sourceGroupId) && groupedSourceTabIds.length === 0
          if (isUngroupedJoin) {
            await this.joinUngroupedTabsToTargetGroup({
              sources,
              sourceTabIds,
              windowId,
              targetGroupId,
              targetGroupOffset,
              targetTabId: options.targetTabId,
              before: options.before,
              fallbackIndex: index,
            })
          } else {
            const inSameWindow = sources.every(
              (tab) => tab.windowId === windowId,
            )
            if (!inSameWindow) {
              await moveTabs(sources, windowId, index)
            }
            const targetGroupTabIds = await this.getGroupTabIdsFromBrowser(
              windowId,
              targetGroupId,
            )
            const sourceTabIdSet = new Set(sourceTabIds)
            const preservedTargetTabIds = targetGroupTabIds.filter(
              (tabId) => !sourceTabIdSet.has(tabId),
            )
            const insertOffset = Math.max(
              0,
              Math.min(targetGroupOffset, preservedTargetTabIds.length),
            )
            const orderedTabIds = [
              ...preservedTargetTabIds.slice(0, insertOffset),
              ...sourceTabIds,
              ...preservedTargetTabIds.slice(insertOffset),
            ]
            await this.store.tabGroupStore.groupTabs(
              orderedTabIds,
              targetGroupId,
            )
            if (
              options.source === 'group-destination' ||
              options.source === 'group-edge'
            ) {
              // Grouping changes membership, but does not promise the order
              // of tabIds. Place the selection at the requested group edge.
              const groupedTabs = await this.getWindowTabsFromBrowser(windowId)
              const bounds = this.getGroupBounds(groupedTabs, targetGroupId)
              if (!bounds) return 'This group is no longer available'
              const appendIndex = groupedTabs
                .slice(
                  0,
                  options.groupEdge === 'beginning'
                    ? bounds.start
                    : bounds.end + 1,
                )
                .filter((tab) => !sourceTabIdSet.has(tab.id)).length
              await moveTabs(sources, windowId, appendIndex)
            }
          }
        } else {
          if (shouldMovePreservedWholeGroupsWithGroupApi) {
            await this.moveBlankSpaceBlocks(
              sources,
              wholeSelectedGroupIds,
              windowId,
              index,
            )
          } else {
            await moveTabs(sources, windowId, index)
            if (hasTabGroupFlow && this.canMutateGroups()) {
              if (shouldPreserveWholeGroupsOnBlankSpace) {
                for (const groupId of wholeSelectedGroupIds) {
                  const preservedTabIds = sources
                    .filter((tab) => tab.groupId === groupId)
                    .map((tab) => tab.id)
                  if (preservedTabIds.length) {
                    await this.store.tabGroupStore.groupTabs(
                      preservedTabIds,
                      groupId,
                    )
                  }
                }
              } else if (
                !this.isNoGroupId(sourceGroupId) &&
                wholeGroupSelection &&
                sourceGroupId !== targetGroupId &&
                !options.forceUngroup
              ) {
                await this.store.tabGroupStore.groupTabs(
                  sourceTabIds,
                  sourceGroupId,
                )
              }
            }
          }
        }
      }
      this.dropped = true
      for (const source of sources)
        this.store.tabStore.selection.delete(source.id)
      this.store.windowStore.markLayoutDirtyIfNeeded('drag-drop')
    } catch (error) {
      if (error instanceof GroupMembershipChangedError) {
        return 'The tabs in this group changed. Check your selection.'
      }
      log.error('DragStore.drop failed', {
        error,
      })
      return 'Could not move tabs. Please try again.'
    } finally {
      try {
        if (suspended) {
          await resume({
            repackPolicy: 'never',
            reason: 'drag-drop',
          })
        }
      } finally {
        if (ownsPendingDrop) this.pendingWindowEdgeDrop = false
      }
    }
  }

  dropToNewWindow = async (inlineError = false) => {
    const { sources } = this.store.tabStore
    if (this.pendingWindowEdgeDrop || !sources.length) return
    this.pendingWindowEdgeDrop = true
    try {
      if (await this.store.windowStore.createNewWindow(sources, inlineError)) {
        this.dropped = true
        this.store.tabStore.unselectAll(sources)
      } else if (inlineError) {
        return 'Could not move tabs. Please try again.'
      }
    } finally {
      this.pendingWindowEdgeDrop = false
    }
  }
}
