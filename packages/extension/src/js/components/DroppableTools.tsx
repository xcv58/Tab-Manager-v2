import { canMoveTabs } from 'libs/browserCapabilities'
import React from 'react'
import { observer } from 'mobx-react-lite'
import { useDrop } from 'react-dnd'
import { useAppTheme } from 'libs/appTheme'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { OpenInNewIcon } from 'icons/materialIcons'
import { ItemTypes } from 'libs/react-dnd'
import { BlockedDropIcon } from 'icons/actionIcons'
import CloseButton from './CloseButton'
import { useStore } from './hooks/useStore'
import Tools from './Tools'
import { plural, t } from 'libs/translation'

type Props = {
  showSearchResultMenu: boolean
}

export default observer(({ showSearchResultMenu }: Props) => {
  const { dragStore, tabStore, userStore, actionStore } = useStore()
  const theme = useAppTheme()
  const dark = theme.mode === 'dark'
  const highContrast = userStore.increaseContrast
  const colors = getUiColorTokens(dark, userStore.uiPreset, highContrast)
  const accent = dark ? '129, 140, 248' : '79, 70, 229'
  const mixedHint = 'Move regular and private tabs separately.'
  const blockedHint = dragStore.mixedSelection ? mixedHint : undefined
  const privateLabel =
    dragStore.dragging && tabStore.sources[0]?.incognito
      ? t('Create a new private window')
      : undefined
  const failure = dragStore.dropFailure
  React.useEffect(() => {
    // Once a different selection is made, reselecting the same IDs should
    // never bring back an old error.
    if (!failure) dragStore.dismissDropFailure()
  }, [dragStore, failure])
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
  // Removing the alert during dragstart shifts the source out from under the
  // pointer and Chrome cancels the drag. Give its space to the drop target
  // until dragend, including any extra lines in a narrow popup.
  const alertRef = React.useRef<HTMLDivElement>(null)
  const [alertHeight, setAlertHeight] = React.useState(0)
  const dragging = draggingTab || dragStore.dragging
  React.useLayoutEffect(() => {
    if (dragging) return
    const alert = alertRef.current
    if (!alert) {
      setAlertHeight(0)
      return
    }
    // The fixed summary and selection panel also need to clear any notice
    // above the alert. The drag target replaces only the alert itself.
    const workspace = alert.closest('main')
    const measure = () => {
      const { height, bottom } = alert.getBoundingClientRect()
      setAlertHeight(height)
      workspace?.style.setProperty('--drop-alert-bottom', `${bottom}px`)
    }
    measure()
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(alert)
    // The saved-search notice can move the alert without resizing it.
    if (alert.parentElement)
      observer?.observe(alert.parentElement, { box: 'border-box' })
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      workspace?.style.removeProperty('--drop-alert-bottom')
    }
  }, [dragging, failure])
  // A retry drag replaces the alert but keeps its space. The list must
  // discount that space for column packing until the drag also ends.
  React.useLayoutEffect(() => {
    if (!alertHeight) return
    const workspace = alertRef.current?.closest('main')
    workspace?.style.setProperty('--drop-alert-height', `${alertHeight}px`)
    return () => {
      workspace?.style.removeProperty('--drop-alert-height')
    }
  }, [alertHeight])
  const tintOpacity =
    isOver && !blockedHint
      ? highContrast
        ? 0.25
        : 0.16
      : highContrast
        ? 0.08
        : 0.03
  if (canMoveTabs && dragging) {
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
        aria-label={label}
        aria-disabled={blockedHint ? true : undefined}
        className="flex items-center justify-center gap-2 h-12 px-3 text-sm font-medium shrink-0 z-10"
        style={{
          height: alertHeight ? `calc(3rem + ${alertHeight}px)` : undefined,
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
        <span className="min-w-0">{label}</span>
        {!blockedHint && (count > 1 || groups > 0) && (
          <span
            className="border-l pl-2 text-xs"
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
  // A move may fail after the user has started typing. Keep the focused
  // field mounted so subsequent keystrokes cannot become global shortcuts.
  return (
    <>
      {failure && (
        <div
          ref={alertRef}
          className="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1 text-sm"
          style={{ backgroundColor: colors.toolbarShellBackground }}
        >
          <div
            role="alert"
            className="flex min-w-0 flex-1 items-center gap-2"
            style={{ flexBasis: 'min(100%, 14rem)' }}
          >
            <BlockedDropIcon
              fontSize={18}
              className="shrink-0"
              style={{ color: theme.palette.danger.activeColor }}
            />
            <div className="min-w-0" style={{ overflowWrap: 'anywhere' }}>
              <span style={{ color: theme.palette.danger.activeColor }}>
                {t(failure)}
              </span>{' '}
              <span
                className="inline-block max-w-full"
                style={{ color: colors.mutedText }}
              >
                <span aria-hidden="true">· </span>
                {plural(tabStore.selection.size, {
                  one: '{count} tab selected',
                  other: '{count} tabs selected',
                })}
              </span>
            </div>
          </div>
          <div className="ml-auto flex min-w-0 max-w-full items-center gap-2">
            {failure !== mixedHint && (
              <button
                className="min-w-0 font-medium underline disabled:cursor-not-allowed"
                disabled={actionStore.busy}
                style={{
                  overflowWrap: 'anywhere',
                  color: actionStore.busy
                    ? colors.mutedText
                    : colors.primaryText,
                }}
                onClick={() => {
                  actionStore.openPalette()
                  if (!actionStore.paletteOpen) return
                  actionStore.chooseAnotherMoveDestination()
                  if (actionStore.choosingDestination)
                    dragStore.dismissDropFailure()
                }}
              >
                {t('Try again')}
              </button>
            )}
            <CloseButton
              size="compact"
              aria-label={t('Dismiss')}
              onClick={dragStore.dismissDropFailure}
            />
          </div>
        </div>
      )}
      <Tools showSearchResultMenu={showSearchResultMenu} />
    </>
  )
})
