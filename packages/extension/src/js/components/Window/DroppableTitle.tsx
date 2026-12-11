import React, { CSSProperties } from 'react'
import { observer } from 'mobx-react-lite'
import Title from './Title'
import { WinProps } from 'components/types'
import WindowDropZone from './WindowDropZone'
import HeaderDropTarget from './HeaderDropTarget'
import { useStore } from 'components/hooks/useStore'
import { useAppTheme } from 'libs/appTheme'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { getTranslation } from 'libs/translation'
import { BlockedDropIcon, PrivateWindowIcon } from 'icons/actionIcons'
import { ChevronRightIcon } from 'icons/materialIcons'

export default observer((props: WinProps) => {
  const { win } = props
  const { dragStore, userStore } = useStore()
  const theme = useAppTheme()
  const { headerSurface, toolbarShellBorderColor, primaryText } =
    getUiColorTokens(
      theme.mode === 'dark',
      userStore.uiPreset,
      userStore.increaseContrast,
    )
  // Only subscribe to the count while the overlay is mounted; the normal
  // title already observes it independently.
  const count = dragStore.dragging ? win.tabs.length : 0
  const label = dragStore.dragging ? win.label : ''
  const blocked = dragStore.dragging && !!win.dropBlockedHint
  const messages = { one: '{count} tab', other: '{count} tabs' }
  const translation = dragStore.dragging ? getTranslation() : null
  const fullCount = translation?.plural(count, messages) ?? ''
  const compactCount =
    translation?.plural(count, messages, {
      count: translation.formatCompactNumber(count),
    }) ?? ''
  const overlayStyle = {
    '--window-header-full-count-width': label
      ? 'min(34cqw, 9rem)'
      : `calc(${Math.max(8, fullCount.length)}ch + 1rem)`,
    '--window-header-compact-count-width': label
      ? 'min(34cqw, 9rem)'
      : `calc(${Math.max(8, compactCount.length)}ch + 1rem)`,
  } as CSSProperties
  return (
    <div
      className="window-drop-header relative"
      style={{ backgroundColor: headerSurface }}
    >
      <WindowDropZone win={win} position="top" />
      <Title
        {...props}
        dropOverlay={dragStore.dragging}
        className={
          dragStore.dragging ? 'pointer-events-none relative z-20' : ''
        }
      />
      {dragStore.dragging && (
        <div
          className="window-header-drop-targets absolute inset-0 z-30 flex text-sm"
          style={overlayStyle}
          data-testid={`window-header-drop-targets-${win.id}`}
        >
          <HeaderDropTarget win={win} position="beginning" />
          <HeaderDropTarget win={win} position="end" />
          <span
            data-testid={`window-header-drop-count-${win.id}`}
            className={`window-header-drop-count pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-md border px-2 py-1 font-semibold whitespace-nowrap${win.incognito || win.hide ? ' flex items-center justify-center gap-1' : ''}`}
            style={{
              backgroundColor: headerSurface,
              borderColor: toolbarShellBorderColor,
              color: primaryText,
            }}
          >
            {win.hide && (
              <ChevronRightIcon fontSize={14} className="shrink-0" />
            )}
            {label ? (
              <bdi className="block truncate">{label}</bdi>
            ) : (
              <>
                <span className="sr-only">{fullCount}</span>
                <span aria-hidden="true" className="window-header-full-count">
                  {fullCount}
                </span>
                <span
                  aria-hidden="true"
                  className="window-header-compact-count"
                >
                  {compactCount}
                </span>
              </>
            )}
            {win.incognito && (
              <>
                <PrivateWindowIcon fontSize={13} className="shrink-0" />
                <span className="sr-only">
                  {translation?.t('Private window')}
                </span>
              </>
            )}
          </span>
          {blocked && !dragStore.mixedSelection && (
            <span
              className="pointer-events-none absolute inset-y-0 right-2 flex items-center"
              style={{ color: theme.palette.text.secondary }}
            >
              <BlockedDropIcon fontSize={17} />
            </span>
          )}
          {!blocked && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 z-10"
              style={{
                top: 4,
                bottom: 4,
                width: 1,
                backgroundColor: toolbarShellBorderColor,
              }}
            />
          )}
        </div>
      )}
    </div>
  )
})
