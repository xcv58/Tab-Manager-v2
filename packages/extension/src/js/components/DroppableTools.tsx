import { canMoveTabs } from 'libs/browserCapabilities'
import React from 'react'
import { observer } from 'mobx-react-lite'
import { useDrop } from 'react-dnd'
import { useAppTheme } from 'libs/appTheme'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { OpenInNewIcon } from 'icons/materialIcons'
import { ItemTypes } from 'libs/react-dnd'
import { BlockedDropIcon } from 'icons/actionIcons'
import { mixedDropHint } from 'libs/tabMovePlan'
import { useStore } from './hooks/useStore'
import Tools from './Tools'
import { plural, t } from 'libs/translation'

type Props = {
  showSearchResultMenu: boolean
}

export default observer(({ showSearchResultMenu }: Props) => {
  const { dragStore, tabStore, userStore } = useStore()
  const theme = useAppTheme()
  const dark = theme.mode === 'dark'
  const highContrast = userStore.increaseContrast
  const colors = getUiColorTokens(dark, userStore.uiPreset, highContrast)
  const accent = dark ? '129, 140, 248' : '79, 70, 229'
  const blockedHint = dragStore.mixedSelection ? mixedDropHint : undefined
  const privateLabel =
    dragStore.dragging && tabStore.sources[0]?.incognito
      ? t('Create a new private window')
      : undefined
  const [dropProps, drop] = useDrop({
    accept: ItemTypes.TAB,
    drop: () => {
      void dragStore.handleDrop(dragStore.dropToNewWindow(true))
    },
    canDrop: () => canMoveTabs && !dragStore.mixedSelection,
    hover: (_, monitor) => {
      const targetId = monitor.getHandlerId()
      if (targetId) {
        dragStore.setDropPreviewTarget({
          targetId,
          destination: 'new-window',
          blockedHint,
          label: privateLabel,
        })
      }
    },
    collect: (monitor) => {
      return {
        draggingTab: monitor.getItemType() === ItemTypes.TAB,
        targetId: monitor.getHandlerId(),
        isOver: monitor.isOver({ shallow: true }),
      }
    },
  })
  const { draggingTab, isOver, targetId } = dropProps
  const showDropTarget = canMoveTabs && (draggingTab || dragStore.dragging)
  // The search field remounts after a drag. Startup focus would reopen
  // the result list over the drop notification, even for an empty query.
  const [hasDragged, setHasDragged] = React.useState(false)
  React.useLayoutEffect(() => {
    if (showDropTarget) setHasDragged(true)
  }, [showDropTarget])
  const tintOpacity =
    isOver && !blockedHint
      ? highContrast
        ? 0.25
        : 0.16
      : highContrast
        ? 0.08
        : 0.03
  if (showDropTarget) {
    const label = blockedHint
      ? t(blockedHint)
      : privateLabel || t('Drop to create a new window')
    const count = tabStore.selection.size
    const groups = dragStore.wholeSelectedGroupIds.size
    return (
      <div
        ref={drop}
        onDragLeave={(event) => {
          const toolbar = event.currentTarget
          // A rejected drop can fire dragleave while the pointer is still
          // over the toolbar. Use the pointer position if no target is named.
          const next =
            event.relatedTarget ??
            toolbar.ownerDocument.elementFromPoint(event.clientX, event.clientY)
          if (!targetId || (next instanceof Node && toolbar.contains(next))) {
            return
          }
          // React DnD can retain the last hover when the pointer leaves the frame.
          dragStore.clearDropPreviewTarget(targetId)
        }}
        data-testid="new-window-drop-target"
        role="region"
        aria-label={label}
        aria-disabled={blockedHint ? true : undefined}
        className="new-window-drop-target search-header-drop-target flex items-center justify-center gap-2 h-12 px-3 text-sm font-medium shrink-0 z-10"
        style={{
          backgroundColor: colors.toolbarShellBackground,
          backgroundImage: blockedHint
            ? undefined
            : `linear-gradient(rgba(${accent}, ${tintOpacity}), rgba(${accent}, ${tintOpacity}))`,
          boxShadow: blockedHint
            ? undefined
            : `inset 0 0 0 ${isOver ? 2 : 1}px rgba(${accent}, ${isOver ? 1 : highContrast ? 0.6 : 0.35})`,
          color: blockedHint
            ? theme.palette.danger.activeColor
            : colors.primaryText,
          transition: 'box-shadow 140ms ease',
        }}
      >
        {blockedHint ? (
          <BlockedDropIcon fontSize={18} className="shrink-0" />
        ) : (
          <OpenInNewIcon style={{ fontSize: 18, color: `rgb(${accent})` }} />
        )}
        <span className="drop-target-label min-w-0">{label}</span>
        <span
          className="drop-target-compact min-w-0 text-center"
          aria-hidden="true"
        >
          {blockedHint
            ? t(blockedHint)
            : privateLabel
              ? t('New private window')
              : t('New window')}
        </span>
        {!blockedHint && (count > 1 || groups > 0) && (
          <span
            className="drop-target-count border-l pl-2 text-xs"
            data-testid="drag-selection-count"
            style={{
              color: colors.mutedText,
              borderColor: colors.toolbarShellBorderColor,
            }}
          >
            {groups > 0 ? (
              <>
                {plural(groups, {
                  one: '{count} group',
                  other: '{count} groups',
                })}{' '}
                · {plural(count, { one: '{count} tab', other: '{count} tabs' })}
              </>
            ) : (
              plural(count, {
                one: '{count} tab selected',
                other: '{count} tabs selected',
              })
            )}
          </span>
        )}
      </div>
    )
  }
  return (
    <Tools
      showSearchResultMenu={showSearchResultMenu}
      autoFocus={!hasDragged && userStore.autoFocusSearch}
    />
  )
})
