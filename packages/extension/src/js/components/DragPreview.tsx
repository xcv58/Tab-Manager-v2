import React from 'react'
import { observer } from 'mobx-react-lite'
import { useDragDropManager, useDragLayer } from 'react-dnd'
import { useStore } from './hooks/useStore'
import { useAppTheme } from 'libs/appTheme'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { getDragPreviewLabel } from 'libs/dragPreview'
import { BlockedDropIcon } from 'icons/actionIcons'
import { t } from 'libs/translation'

export default observer(() => {
  const theme = useAppTheme()
  const manager = useDragDropManager()
  const { targetId } = useDragLayer(() => {
    const ids = manager.getMonitor().getTargetIds()
    return { targetId: ids[ids.length - 1] ?? null }
  })
  const { tabStore, dragStore, userStore } = useStore()
  const colors = getUiColorTokens(
    theme.mode === 'dark',
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  const count = tabStore.selection.size
  // Check the live innermost target so leaving a zone restores the count,
  // even before another drop target receives a hover event.
  const target = dragStore.mixedSelection ? null : dragStore.dropPreviewTarget
  React.useLayoutEffect(() => {
    // During hover the store can update before the monitor publishes the
    // new ID. Only clear the target when the pointer actually leaves a zone.
    const previous = dragStore.dropPreviewTarget
    if (!targetId && previous)
      dragStore.clearDropPreviewTarget(previous.targetId)
  }, [dragStore, targetId])
  React.useLayoutEffect(() => {
    // The HTML5 backend retains the last target on frame exit. A rejected
    // release also fires dragleave, but still has an element under the pointer.
    const leave = (event: DragEvent) => {
      if (
        event.relatedTarget ||
        document.elementFromPoint(event.clientX, event.clientY)
      )
        return
      const previous = dragStore.dropPreviewTarget
      if (previous) dragStore.clearDropPreviewTarget(previous.targetId)
    }
    document.addEventListener('dragleave', leave, true)
    return () => document.removeEventListener('dragleave', leave, true)
  }, [dragStore])
  const blocked = target?.targetId === targetId && !!target?.blockedHint
  const boundary = target?.targetId === targetId && dragStore.pinDropBoundary
  const label =
    boundary && !boundary.split
      ? t(boundary.label)
      : getDragPreviewLabel(count, targetId, target)
  const parts =
    target?.targetId === targetId && label === target?.label
      ? target?.labelParts
      : undefined
  const { danger } = theme.palette
  return (
    <div
      data-testid="drag-action-preview"
      className="drag-action-preview rounded-md border px-3 py-2 text-sm font-medium text-center shadow-lg"
      style={{
        maxWidth: 'min(24rem, calc(100vw - 16px))',
        backgroundColor: colors.toolbarShellBackground,
        borderColor: blocked
          ? danger.hoverColor
          : colors.toolbarShellBorderColor,
        color: blocked ? danger.activeColor : colors.primaryText,
        overflowWrap: 'anywhere',
      }}
    >
      {blocked && (
        <BlockedDropIcon
          fontSize={16}
          className="mr-1 inline-block align-text-bottom"
        />
      )}
      {parts ? (
        // Let the action wrap around the name instead of squeezing it to zero.
        <span className="block text-balance">
          {parts.prefix && <span>{parts.prefix}</span>}
          <span
            className="inline-flex align-bottom"
            style={{ maxWidth: 'min(100%, 18rem, 70vw)' }}
          >
            {parts.opening}
            <bdi className="truncate">{parts.name}</bdi>
            {parts.closing}
          </span>
          {parts.suffix && <span>{parts.suffix}</span>}
        </span>
      ) : (
        <span dir="auto">{label}</span>
      )}
      {boundary && boundary.split && (
        <span className="block text-xs font-normal">{t(boundary.label)}</span>
      )}
    </div>
  )
})
