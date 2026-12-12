import React from 'react'
import { observer } from 'mobx-react-lite'
import { useDrop } from 'react-dnd'
import Tab from './Tab'
import { ItemTypes } from 'libs/react-dnd'
import DropIndicator from 'components/DropIndicator'
import { useStore } from 'components/hooks/useStore'
import { useAppTheme } from 'libs/appTheme'
import { TabProps } from 'components/types'
import { plural, t } from 'libs/translation'
import { namedDragLabel } from 'libs/dragPreview'
import type { DropPreviewTarget } from 'stores/DragStore'

type DropPosition = 'before' | 'after' | 'into'

export default observer((props: TabProps) => {
  const { tab } = props
  const { dragStore, tabStore } = useStore()
  const theme = useAppTheme()
  const dropRef = React.useRef<HTMLDivElement | null>(null)
  const [dropPosition, setDropPosition] = React.useState<DropPosition>('before')
  // React DnD publishes the new monitor offset *after* hover callbacks.
  // Read this event's position even if the pointer stops in a new row.
  const pointerY = React.useRef<number | undefined>(undefined)
  const trackPointer = (event: React.DragEvent) => {
    pointerY.current = event.clientY
  }
  const grouped = dragStore.dragging && !dragStore.isNoGroupId(tab.groupId)
  const blockedHint = () => {
    if (tab.win.dropBlockedHint) return tab.win.dropBlockedHint
    if (dragStore.isNoGroupId(tab.groupId)) return
    return dragStore.getGroupEdgeMoveHint(tab.groupId)
  }

  const treeDropEnabled = () => {
    if (process.env.TARGET_BROWSER !== 'firefox') return false
    // Keep the advertised middle band through release. A disconnected
    // companion must revalidate nesting instead of silently moving the root.
    const last = dragStore.dropPreviewTarget
    return (
      !!tab.treeInfo || (last?.destination === 'tree' && last.tabId === tab.id)
    )
  }

  const getDropPosition = (y: number | undefined): DropPosition | undefined => {
    if (y == null || !dropRef.current) return
    // An insertion line can change the wrapper's midpoint. Measure the same
    // tab surface on hover and release, even as the indicator switches sides.
    const { top, height } =
      tab.getBoundingClientRect() ?? dropRef.current.getBoundingClientRect()
    const offset = y - top
    if (treeDropEnabled()) {
      if (offset < height / 4) return 'before'
      if (offset > (height * 3) / 4) return 'after'
      return 'into'
    }
    return offset <= height / 2 ? 'before' : 'after'
  }

  const getTarget = (
    position: DropPosition,
  ): Omit<DropPreviewTarget, 'targetId'> => {
    if (tab.isSelected) return { destination: 'tab' }
    if (tab.win.dropBlockedHint) {
      return { destination: 'tab', blockedHint: tab.win.dropBlockedHint }
    }
    if (position === 'into') {
      const plan = dragStore.getTreeDropPlan(tab)
      return {
        destination: 'tree',
        tabId: tab.id,
        ...('blockedHint' in plan
          ? plan
          : plan.branch.length === 1 && tab.title
            ? namedDragLabel(t('Nest under {tab}'), tab.title)
            : {
                label: plural(plan.branch.length, {
                  one: 'Nest {count} tab',
                  other: 'Nest branch · {count} tabs',
                }),
              }),
      }
    }
    const before = position === 'before'
    const hint = blockedHint()
    if (hint) return { destination: 'tab', blockedHint: hint }
    if (!dragStore.isNoGroupId(tab.groupId)) {
      const group = tab.groupTitle || t('Unnamed group')
      if (dragStore.movingWholeGroups) {
        return {
          destination: before ? 'beginning' : 'end',
          windowId: tab.windowId,
          groupId: tab.groupId,
          ...namedDragLabel(
            t(before ? 'Before {group}' : 'After {group}'),
            group,
          ),
        }
      }
      if (dragStore.getSingleGroupId(tabStore.sources) !== tab.groupId) {
        return {
          destination: 'tab',
          groupId: tab.groupId,
          ...namedDragLabel(t('Add to {group}'), group),
        }
      }
    }
    return {
      destination: 'tab',
      windowId: tab.windowId,
      tabId: tab.id,
      before,
      ...(tab.title
        ? namedDragLabel(t(before ? 'Before {tab}' : 'After {tab}'), tab.title)
        : { label: t(before ? 'Before this tab' : 'After this tab') }),
    }
  }

  const [dropProps, drop] = useDrop({
    accept: ItemTypes.TAB,
    drop: (_, monitor) => {
      // The final hover and drop can arrive before React rerenders.
      const position =
        getDropPosition(monitor.getClientOffset()?.y) ?? dropPosition
      const before = position === 'before'
      void dragStore.handleDrop(
        position === 'into'
          ? dragStore.dropIntoTreeTab(tab)
          : dragStore.movingWholeGroups
            ? dragStore.moveSelectedTabsRelativeToTab(tab, before)
            : dragStore.drop(tab, before),
      )
    },
    hover: (_, monitor) => {
      const position = getDropPosition(
        pointerY.current ?? monitor.getClientOffset()?.y,
      )
      const targetId = monitor.getHandlerId()
      if (!position || !targetId) return
      setDropPosition(position)
      dragStore.setDropPreviewTarget({ targetId, ...getTarget(position) })
    },
    canDrop: (_, monitor) => {
      if (tab.isSelected || !tab.win.canDrop || tab.win.dropBlockedHint)
        return false
      if (
        treeDropEnabled() &&
        getDropPosition(pointerY.current ?? monitor.getClientOffset()?.y) ===
          'into'
      ) {
        return !('blockedHint' in dragStore.getTreeDropPlan(tab))
      }
      return !blockedHint()
    },
    collect: (monitor) => ({ isOver: monitor.isOver({ shallow: true }) }),
  })
  const { isOver } = dropProps
  const active = isOver && !tab.isSelected
  const rejected = active && !!dragStore.dropPreviewTarget?.blockedHint
  const setDropRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      dropRef.current = node
      drop(node)
    },
    [drop],
  )
  const edge = grouped && dragStore.groupDropEdge
  const groupEnd =
    edge && edge.destination === 'end' && edge.lastTabId === tab.id
  const boundary =
    dragStore.dragging && (active || tab.pinned) && dragStore.pinDropBoundary
  const pinEnd = boundary && boundary.afterTabId === tab.id
  const rowTarget =
    active &&
    !rejected &&
    !(grouped && dragStore.movingWholeGroups) &&
    (!boundary || boundary.split)
  const previewInto = active && !rejected && dropPosition === 'into'
  // Keep the line between adjacent rows. At the outer edges it needs to
  // sit inside the target so the window's overflow doesn't clip it.
  const rows = rowTarget ? tab.win.rows : undefined
  const edgeRow =
    dropPosition === 'before' ? rows?.[0] : rows?.[rows.length - 1]
  const betweenRows =
    !!edgeRow && (edgeRow.kind !== 'tab' || edgeRow.tabId !== tab.id)
  return (
    <div
      ref={setDropRef}
      onDragEnter={trackPointer}
      onDragOver={trackPointer}
      className={
        dragStore.dragging || process.env.TARGET_BROWSER === 'firefox'
          ? 'relative'
          : undefined
      }
      data-drop-muted={
        (dragStore.dragging && !tab.isSelected && !!blockedHint()) || undefined
      }
      data-blocked-hover={rejected || undefined}
      data-tree-drop-into={previewInto ? 'true' : undefined}
    >
      {(previewInto || rejected) && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-20 pointer-events-none rounded-sm"
          style={{
            backgroundColor: rejected
              ? theme.palette.danger.hoverBg
              : undefined,
            boxShadow: `inset 0 0 0 2px ${rejected ? theme.palette.danger.hoverColor : theme.palette.primary.main}`,
          }}
        />
      )}
      {rowTarget && dropPosition === 'before' && (
        <DropIndicator position="before" betweenRows={betweenRows} />
      )}
      <Tab {...props} />
      {(groupEnd || pinEnd || (rowTarget && dropPosition === 'after')) && (
        <DropIndicator
          position="after"
          betweenRows={betweenRows && !groupEnd && !pinEnd}
        />
      )}
    </div>
  )
})
