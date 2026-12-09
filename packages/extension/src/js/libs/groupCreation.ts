import { browser, moveTabs } from 'libs'
import log from 'libs/log'
import {
  groupTabsInBrowser,
  tabGroupsApi,
  updateTabGroupInBrowser,
  type TabGroup,
} from './tabGroupsApi'
import { getTabMoveDestinationHint } from './tabMovePlan'

export type TabLocation = { id: number; windowId: number }

type SplitViewMove = {
  windowId: number
  panes: string[]
}

export type GroupCreationRequest = {
  tabs: TabLocation[]
  windowId: number
  chooseDestination?: boolean
  title: string
  color?: chrome.tabGroups.ColorEnum
  groupId?: number
  pendingMove?: number
  confirmedSplitViewMove?: SplitViewMove
}

export type GroupCreationFailure = {
  ok: false
  draft: GroupCreationRequest
  error: string
  movedCount?: number | null
  splitViewMove?: SplitViewMove
  missingSplitPanes?: true
}

export type GroupCreationResult =
  | { ok: true; group: TabGroup | null }
  | GroupCreationFailure

export type SavedGroupCreationFailure = {
  id: string
  failure: GroupCreationFailure
  tabsIncognito?: boolean
  privateToolbarWindowId?: number
}

export const groupCreationFailureKey = (incognito: boolean) =>
  `groupCreationFailure:${incognito ? 'private' : 'regular'}`

const isSplitPane = (tab: chrome.tabs.Tab) =>
  tab.splitViewId != null && tab.splitViewId >= 0

const splitKey = (tab: chrome.tabs.Tab) => `${tab.windowId}:${tab.splitViewId}`

export const getMissingSplitPanes = (
  selected: chrome.tabs.Tab[],
  openTabs: chrome.tabs.Tab[],
) => {
  const splits = new Set(selected.filter(isSplitPane).map(splitKey))
  const selectedIds = new Set(selected.map((tab) => tab.id))
  return openTabs.filter(
    (tab) => !selectedIds.has(tab.id) && splits.has(splitKey(tab)),
  )
}

const changedTabs = 'Some selected tabs moved or closed. Select the tabs again.'
const missingSplitPane =
  'Select both tabs in Split View before creating a group.'
const inactiveSplitView =
  'Activate the Split View before moving it to another window, or keep it in its current window.'
const unavailableGroup = 'This group is no longer available'

export const groupStillExists = async (groupId: number) => {
  const members: chrome.tabs.Tab[] | null = await browser.tabs
    .query({ groupId })
    .catch(() => null)
  return members == null ? null : members.length > 0
}

// The same operation runs in a workspace page, the demo, or the extension
// background. Refreshing a window model must never interrupt a native move.
export const createSelectedTabGroup = async (
  request: GroupCreationRequest,
): Promise<GroupCreationResult> => {
  // A later attempt must show the warning again if it still needs to separate
  // a split. Keep consent out of the failure draft stored by the toolbar.
  const { confirmedSplitViewMove, ...savedDraft } = request
  let draft = savedDraft
  let movedCount: GroupCreationFailure['movedCount'] =
    request.pendingMove == null ? undefined : null
  const fail = (error: string): GroupCreationFailure => ({
    ok: false,
    draft,
    error,
    movedCount,
  })
  const failMissingSplitPanes = () => ({
    ...fail(missingSplitPane),
    missingSplitPanes: true as const,
  })
  const { windowId, title, color } = savedDraft
  const tabIds = request.tabs.map(({ id }) => id)
  const tabIdSet = new Set(tabIds)

  try {
    if (draft.groupId == null) {
      if (tabIds.length < 2) return fail(changedTabs)
      const allInDestination = draft.tabs.every(
        (tab) => tab.windowId === windowId,
      )
      const liveTabs: chrome.tabs.Tab[] = await browser.tabs.query(
        allInDestination ? { windowId } : {},
      )
      const liveById = new Map(liveTabs.map((tab) => [tab.id, tab]))
      const selected: chrome.tabs.Tab[] = []
      for (const location of draft.tabs) {
        const tab = liveById.get(location.id)
        if (
          !tab ||
          (tab.windowId !== location.windowId &&
            tab.windowId !== draft.pendingMove)
        )
          return fail(changedTabs)
        selected.push(tab)
      }

      if (draft.pendingMove != null) {
        movedCount = selected.filter(
          (tab, index) => tab.windowId !== draft.tabs[index].windowId,
        ).length
        draft = {
          ...draft,
          pendingMove: undefined,
          tabs: draft.tabs.map(({ id }, index) => ({
            id,
            windowId: selected[index].windowId,
          })),
        }
      }

      if (getMissingSplitPanes(selected, liveTabs).length)
        return failMissingSplitPanes()
      const moving = selected.filter((tab) => tab.windowId !== windowId)
      if (moving.length) {
        const destination = await browser.windows
          .get(windowId)
          .catch(() => null)
        if (!destination)
          return fail('That destination is no longer available.')
        const hint = getTabMoveDestinationHint(
          {
            canDrop: destination.type === 'normal',
            incognito: destination.incognito,
          },
          selected,
        )
        if (hint) return fail(hint)

        if (process.env.TARGET_BROWSER === 'firefox') {
          // Firefox can lose the loaded pages when adopting a background split
          // across windows (Mozilla bug 2065127). Check before any tab moves.
          const activeSplits = new Set(
            liveTabs
              .filter((tab) => tab.active && isSplitPane(tab))
              .map(splitKey),
          )
          if (
            moving.some(
              (tab) => isSplitPane(tab) && !activeSplits.has(splitKey(tab)),
            )
          )
            return fail(inactiveSplitView)
        } else {
          // Chromium detaches each pane. Require consent for these exact panes
          // and destination before moving.
          const panes = moving
            .filter(isSplitPane)
            .map((tab) => `${tab.windowId}:${tab.splitViewId}:${tab.id}`)
            .sort()
          if (
            panes.length &&
            (confirmedSplitViewMove?.windowId !== windowId ||
              panes.join(',') !== confirmedSplitViewMove.panes.join(','))
          ) {
            return {
              ...fail(
                'Moving these tabs to another window will separate their Split View.',
              ),
              splitViewMove: { windowId, panes },
            }
          }
        }

        const invalidatedMove = new Error(changedTabs)
        const deactivatedSplit = new Error(inactiveSplitView)
        let moveError: string | undefined
        draft = { ...draft, pendingMove: windowId }
        movedCount = null
        try {
          await moveTabs(moving, windowId, -1, (live, expected) => {
            if (
              !expected ||
              live.windowId !== expected.windowId ||
              (isSplitPane(live) && live.splitViewId !== expected.splitViewId)
            )
              throw invalidatedMove
            if (process.env.TARGET_BROWSER === 'firefox' && isSplitPane(live)) {
              // The user may have switched to an ordinary tab during the moves.
              return browser.tabs
                .query({ windowId: live.windowId, active: true })
                .then(([active]) => {
                  if (active?.splitViewId !== live.splitViewId)
                    throw deactivatedSplit
                })
            }
          })
        } catch (cause) {
          log.warn('Could not move tabs for group creation', cause)
          moveError =
            cause === invalidatedMove || cause === deactivatedSplit
              ? cause.message
              : 'Couldn’t move these tabs.'
        }
        const arrived: chrome.tabs.Tab[] = await browser.tabs.query({
          windowId,
        })
        const arrivedIds = new Set(arrived.map((tab) => tab.id))
        movedCount = moving.filter((tab) => arrivedIds.has(tab.id)).length
        draft = {
          ...draft,
          pendingMove: undefined,
          tabs: draft.tabs.map((tab) =>
            arrivedIds.has(tab.id) ? { id: tab.id, windowId } : tab,
          ),
        }
        if (moveError || !tabIds.every((id) => arrivedIds.has(id)))
          return fail(moveError ?? 'Couldn’t move these tabs.')
        if (
          getMissingSplitPanes(
            arrived.filter((tab) => tabIdSet.has(tab.id)),
            arrived,
          ).length
        )
          return failMissingSplitPanes()
      }

      const groupId = await groupTabsInBrowser({
        tabIds,
        createProperties: { windowId },
      })
      if (
        groupId == null ||
        groupId === -1 ||
        groupId === tabGroupsApi.getNoGroupId()
      )
        throw new Error('Browser did not return a tab group')
      draft = { ...draft, groupId }
    } else if ((await groupStillExists(draft.groupId)) === false) {
      draft = { ...draft, groupId: undefined }
      return fail(unavailableGroup)
    }

    const group =
      title || color
        ? await updateTabGroupInBrowser(draft.groupId, {
            ...(title && { title }),
            ...(color && { color }),
          })
        : await tabGroupsApi.get(draft.groupId)
    return { ok: true, group }
  } catch (cause) {
    log.warn('Could not finish creating a tab group', cause)
    if (draft.groupId != null) {
      if ((await groupStillExists(draft.groupId)) !== false)
        return fail('Group created. Could not save its name or color.')
      draft = { ...draft, groupId: undefined }
      return fail(unavailableGroup)
    }
    return fail('Could not complete this action. Please try again.')
  }
}
