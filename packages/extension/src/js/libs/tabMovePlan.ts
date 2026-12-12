type MoveTab = { id: number; pinned?: boolean }

export class GroupMembershipChangedError extends Error {}

export const mixedDropHint = 'Move regular and private tabs separately.'

export const getTabMoveDestinationHint = (
  destination: { canDrop?: boolean; incognito?: boolean },
  sources: Iterable<{ incognito?: boolean }>,
): string | undefined => {
  if (destination.canDrop === false) {
    return 'Cannot move tabs to this window'
  }
  for (const tab of sources) {
    if (Boolean(tab.incognito) !== Boolean(destination.incognito)) {
      return 'Cannot move tabs between regular and private windows'
    }
  }
}

export const getNewWindowMoveHint = (
  tabs: readonly { incognito?: boolean }[],
) => (tabs.length ? getTabMoveDestinationHint(tabs[0], tabs) : undefined)

// Both gaps are measured before inserting any moving tabs. Processing a
// loose tab first must not advance a later pin past its requested gap.
export const getTabInsertIndices = (
  tabs: readonly { pinned?: boolean }[],
  index: number,
) => {
  const pinnedCount = tabs.filter((item) => item.pinned).length
  const requested = index === -1 ? tabs.length : Math.max(0, index)
  return {
    pinned: Math.min(requested, pinnedCount),
    unpinned: Math.min(tabs.length, Math.max(requested, pinnedCount)),
  }
}

export const getTabInsertIndex = (
  tabs: readonly { pinned?: boolean }[],
  tab: { pinned?: boolean },
  index: number,
) => getTabInsertIndices(tabs, index)[tab.pinned ? 'pinned' : 'unpinned']

export const planTabMove = <T extends MoveTab>(
  tabs: T[],
  destination: T[],
  from: number,
): T[] => {
  const movingIds = new Set(tabs.map((tab) => tab.id))
  // Insertion positions count only tabs that will remain in the destination.
  const remaining = destination.filter((tab) => !movingIds.has(tab.id))
  const { pinned, unpinned } = getTabInsertIndices(remaining, from)
  return [
    ...remaining.slice(0, pinned),
    ...tabs.filter((tab) => tab.pinned),
    ...remaining.slice(pinned, unpinned),
    ...tabs.filter((tab) => !tab.pinned),
    ...remaining.slice(unpinned),
  ]
}
