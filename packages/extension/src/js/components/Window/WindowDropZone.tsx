import React from 'react'
import classNames from 'classnames'
import { observer } from 'mobx-react-lite'
import { useAppTheme } from 'libs/appTheme'
import { useDrop } from 'react-dnd'
import DropIndicator from 'components/DropIndicator'
import { ItemTypes } from 'libs/react-dnd'
import { useStore } from 'components/hooks/useStore'
import { WinProps } from 'components/types'
import { t } from 'libs/translation'
import { namedDragLabel } from 'libs/dragPreview'

type Props = WinProps & {
  position: 'top' | 'bottom'
}

export default observer((props: Props) => {
  const theme = useAppTheme()
  const { position, win } = props
  const { dragStore } = useStore()
  const [dropProps, drop] = useDrop({
    accept: ItemTypes.TAB,
    canDrop: () => win.canDrop && !win.dropBlockedHint,
    hover: (_, monitor) => {
      const targetId = monitor.getHandlerId()
      if (!targetId) return
      // Describe the group that will border the insertion, excluding the
      // tabs being moved, including a whole group already at the end.
      let index = position === 'bottom' ? win.tabs.length - 1 : -1
      while (index >= 0 && win.tabs[index].isSelected) index--
      const last = win.tabs[index]
      dragStore.setDropPreviewTarget({
        targetId,
        windowId: win.id,
        destination: position === 'bottom' ? 'end' : 'tab',
        blockedHint: win.dropBlockedHint,
        ...(last && !dragStore.isNoGroupId(last.groupId)
          ? namedDragLabel(
              t('End of window, outside {group}'),
              last.groupTitle || t('Unnamed group'),
            )
          : { label: undefined }),
      })
    },
    drop: (_, monitor) => {
      if (monitor.didDrop()) {
        return
      }
      void dragStore.handleDrop(
        dragStore.moveSelectedTabsToWindowEdge(
          win.id,
          position === 'top' ? 'beginning' : 'end',
        ),
      )
    },
    collect: (monitor) => {
      return {
        canDrop: monitor.canDrop(),
        isOver: monitor.isOver({ shallow: true }),
      }
    },
  })
  const { canDrop, isOver } = dropProps
  const target = dragStore.dragging && dragStore.dropPreviewTarget
  const boundary = dragStore.pinDropBoundary
  const showBoundary =
    position === 'top' &&
    boundary?.windowId === win.id &&
    boundary.afterTabId == null
  const requested = !boundary || boundary.split
  const showEdge =
    requested &&
    target &&
    target.windowId === win.id &&
    target.groupId == null &&
    !target.blockedHint &&
    target.destination === (position === 'top' ? 'beginning' : 'end')
  const strip = canDrop && isOver && requested
  return (
    <>
      <div
        ref={drop}
        className={classNames({
          'absolute inset-x-0 top-0 z-20 h-2': position === 'top',
          'absolute inset-x-0 bottom-0 z-20 h-2': position === 'bottom',
        })}
        aria-disabled={!!win.dropBlockedHint || undefined}
        data-blocked-hover={(isOver && !canDrop) || undefined}
        style={{
          backgroundColor:
            isOver && !canDrop ? theme.palette.danger.hoverColor : undefined,
        }}
        data-testid={`window-drop-zone-${position}-${win.id}`}
      >
        {/* The narrow hit strips mark their inward-facing edges. */}
        {strip && (
          <DropIndicator position={position === 'top' ? 'below' : 'before'} />
        )}
      </div>
      {(showBoundary || (showEdge && !strip)) && (
        <DropIndicator position="after" />
      )}
    </>
  )
})
