import React, { useRef, useEffect, useLayoutEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { useAppTheme } from 'libs/appTheme'
import { contextMenuHandlers } from 'components/hooks/useActionMenu'
import SelectAll from 'components/Window/SelectAll'
import CloseButton from 'components/CloseButton'
import RowActionSlot from 'components/RowActionSlot'
import RowActionRail from 'components/RowActionRail'
import { plural, t } from 'libs/translation'
import classNames from 'classnames'
import HideToggle from './HideToggle'
import WindowActionsMenu from './WindowActionsMenu'
import WindowLabelEditor from './WindowLabelEditor'
import { WinProps } from 'components/types'
import { useTheme } from 'components/hooks/useTheme'
import { useStore } from 'components/hooks/useStore'
import Tooltip from 'components/ui/Tooltip'
import { MIN_INTERACTIVE_ROW_HEIGHT } from 'libs/layoutMetrics'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { formatShortcutLabel, isAltOnlyClick } from 'libs/shortcutLabel'
import { PrivateWindowIcon } from 'icons/actionIcons'

type Props = WinProps & { className: string; dropOverlay?: boolean }
type RenameOrigin = 'title' | 'menu'

export default observer((props: Props) => {
  const nodeRef = useRef(null)
  const titleSlotRef = useRef<HTMLDivElement>(null)
  const titleButtonRef = useRef<HTMLButtonElement | null>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const renameFocusReturn = useRef<RenameOrigin | null>(null)
  const [renameOrigin, setRenameOrigin] = useState<RenameOrigin | null>(null)
  const { focusStore, userStore, actionStore, windowStore } = useStore()
  const theme = useAppTheme()
  const isDarkTheme = useTheme()
  const uiColors = getUiColorTokens(
    theme.mode === 'dark',
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  const isClassicUi = userStore.uiPreset === 'classic'
  const { className, win, dropOverlay = false } = props
  const { tabs, activate, invisibleTabs, hide, toggleHide, isFocused } = win
  const label = win.label
  const destinationIdentifier = actionStore?.groupCreationDestinations?.find(
    (destination) => destination.id === win.id,
  )?.identifier
  const canRename = windowStore?.canLabelWindows && !dropOverlay
  const isRenaming = canRename && renameOrigin !== null
  const { length } = tabs
  const text = plural(length, { one: '{count} tab', other: '{count} tabs' })
  const invisibleLength = invisibleTabs.length
  const [titleDisplayMode, setTitleDisplayMode] = useState<
    'full' | 'compact' | 'minimal'
  >('full')
  const hasHiddenTabs = !hide && invisibleLength > 0
  const fullHiddenText = hasHiddenTabs
    ? t(' / {count} hidden', { count: invisibleLength })
    : ''
  const hiddenText =
    titleDisplayMode === 'full'
      ? fullHiddenText
      : titleDisplayMode === 'compact' && hasHiddenTabs
        ? t(' · {count}h', { count: invisibleLength })
        : ''
  const fullTitleText = label
    ? `${label} · ${text}${fullHiddenText}`
    : text + fullHiddenText
  const privateWindow = win.incognito ? t('Private window') : ''
  const renameHint = canRename
    ? t('{modifier}-click to edit the window label', {
        modifier: formatShortcutLabel('alt'),
      })
    : ''
  const titleTooltip =
    renameHint ||
    label ||
    privateWindow ||
    (hasHiddenTabs && titleDisplayMode !== 'full')
      ? [fullTitleText, privateWindow, renameHint].filter(Boolean).join(' · ')
      : ''
  useEffect(() => {
    if (isFocused && nodeRef.current) {
      if (win.shouldMoveDomFocus) {
        nodeRef.current.focus({ preventScroll: true })
      }
      if (
        win.shouldMoveDomFocus &&
        win.shouldRevealOnFocus &&
        focusStore.shouldRevealNode(nodeRef.current)
      ) {
        nodeRef.current.scrollIntoView({
          behavior: 'auto',
          block: 'nearest',
          inline: 'nearest',
        })
      }
    }
  }, [
    focusStore,
    isFocused,
    win.focusRequestId,
    win.shouldMoveDomFocus,
    win.shouldRevealOnFocus,
  ])
  useEffect(() => {
    win.setNodeRef(nodeRef)
  }, [win])
  useLayoutEffect(() => {
    if (dropOverlay && renameOrigin !== null) setRenameOrigin(null)
    if (isRenaming || !renameFocusReturn.current) return
    const target =
      renameFocusReturn.current === 'menu' ? menuButtonRef : titleButtonRef
    renameFocusReturn.current = null
    target.current?.focus({ preventScroll: true })
  }, [dropOverlay, isRenaming, renameOrigin])
  useEffect(() => {
    const updateTitleMode = () => {
      const width = titleSlotRef.current?.clientWidth ?? 0
      if (width <= 0) {
        return
      }
      if (width < 170) {
        setTitleDisplayMode('minimal')
        return
      }
      if (width < 235) {
        setTitleDisplayMode('compact')
        return
      }
      setTitleDisplayMode('full')
    }
    updateTitleMode()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateTitleMode)
      if (titleSlotRef.current) {
        observer.observe(titleSlotRef.current)
      }
      return () => observer.disconnect()
    }
    window.addEventListener('resize', updateTitleMode)
    return () => window.removeEventListener('resize', updateTitleMode)
  }, [])
  const headerSurface = uiColors.headerSurface
  // Wrap the count out of the visible line when there is only room for the label.
  const titleTextNode = label ? (
    <div className="flex h-5 w-full min-w-0 flex-wrap content-start items-baseline gap-x-2 overflow-clip whitespace-nowrap">
      <bdi className="window-title-label max-w-full flex-none truncate text-lg leading-5">
        {label}
      </bdi>
      <span className="window-title-tab-count flex-none text-xs font-normal">
        {text}
        {hiddenText}
      </span>
    </div>
  ) : (
    <div className="flex-auto overflow-hidden text-2xl leading-none whitespace-nowrap">
      {text}
      {hiddenText}
    </div>
  )
  const onHeaderFocus = React.useCallback(() => {
    if (win.isFocused) {
      return
    }
    focusStore.focus(win, {
      origin: 'keyboard',
      reveal: false,
      moveDomFocus: false,
    })
  }, [focusStore, win])
  const saveLabel = async (value: string) =>
    windowStore.saveWindowLabel(win.id, value)
  const dismissRename = React.useCallback(
    (restoreFocus: boolean) => {
      renameFocusReturn.current = restoreFocus ? renameOrigin : null
      setRenameOrigin(null)
    },
    [renameOrigin],
  )
  const onTitleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (canRename && isAltOnlyClick(event)) {
      event.preventDefault()
      setRenameOrigin('title')
      return
    }
    activate({ origin: 'mouse', reveal: false })
  }
  return (
    <div
      {...(dropOverlay ? { inert: '' } : {})}
      aria-hidden={dropOverlay || undefined}
      tabIndex={-1}
      ref={nodeRef}
      onFocusCapture={onHeaderFocus}
      {...contextMenuHandlers(
        actionStore,
        `window-${win.id}`,
        win,
        dropOverlay,
      )}
      data-testid={`window-title-${win.id}`}
      className={classNames(
        'flex min-h-10 items-center justify-between font-bold border-0 border-b',
        { 'text-gray-100': isDarkTheme, 'text-gray-900': !isDarkTheme },
        className,
      )}
      style={{
        backgroundColor: dropOverlay ? 'transparent' : headerSurface,
        borderColor: dropOverlay ? 'transparent' : theme.palette.divider,
        borderBottom: isClassicUi ? 'none' : undefined,
        minHeight: MIN_INTERACTIVE_ROW_HEIGHT,
        // Retain the exact normal header geometry while the drag overlay owns
        // its appearance and interactions, including keyboard focus.
        opacity: dropOverlay ? 0 : undefined,
      }}
    >
      <div
        className="relative flex min-h-10 w-full items-center justify-between"
        style={{ minHeight: MIN_INTERACTIVE_ROW_HEIGHT }}
        data-window-label-editing={isRenaming ? '' : undefined}
      >
        <SelectAll {...props} />
        <div
          ref={titleSlotRef}
          className={classNames('flex h-10 min-w-0 flex-1 items-center', {
            'window-title-slot-private': privateWindow,
          })}
          style={{ minHeight: MIN_INTERACTIVE_ROW_HEIGHT }}
          data-window-title-slot=""
        >
          {isRenaming ? (
            <WindowLabelEditor
              label={label}
              onSave={saveLabel}
              onDismiss={dismissRename}
            />
          ) : (
            <Tooltip title={titleTooltip}>
              <button
                ref={titleButtonRef}
                type="button"
                onClick={onTitleClick}
                aria-label={
                  label || privateWindow
                    ? [destinationIdentifier, fullTitleText, privateWindow]
                        .filter(Boolean)
                        .join(' · ')
                    : undefined
                }
                className="window-title-button flex h-full w-full min-w-0 items-center overflow-hidden rounded-sm pl-1 text-left text-base"
              >
                {destinationIdentifier && (
                  <span className="mr-2 shrink-0 whitespace-nowrap text-xs font-normal">
                    {destinationIdentifier}
                  </span>
                )}
                {titleTextNode}
              </button>
            </Tooltip>
          )}
          {privateWindow && (
            <Tooltip title={privateWindow}>
              <span
                aria-hidden="true"
                className="window-private-badge"
                data-testid={`window-private-badge-${win.id}`}
                style={{
                  backgroundColor: isDarkTheme ? '#4a4167' : '#eee9fb',
                  color: isDarkTheme ? '#eee6ff' : '#51418f',
                }}
              >
                <PrivateWindowIcon fontSize={13} />
                <span className="window-private-badge-text">
                  {t('Private')}
                </span>
              </span>
            </Tooltip>
          )}
        </div>
        <RowActionRail className="window-header-actions">
          <RowActionSlot visible className="window-header-secondary-action">
            <HideToggle
              {...{
                hide,
                toggleHide,
              }}
            />
          </RowActionSlot>
          <RowActionSlot visible>
            <WindowActionsMenu
              win={win}
              buttonRef={menuButtonRef}
              isRenaming={isRenaming}
              onRename={canRename ? () => setRenameOrigin('menu') : undefined}
            />
          </RowActionSlot>
          <RowActionSlot visible className="window-header-secondary-action">
            <Tooltip title={t('Close window')}>
              <span className="inline-flex">
                <CloseButton
                  onClick={() => props.win.close()}
                  aria-label={t('Close window')}
                  size="compact"
                  tone="danger"
                />
              </span>
            </Tooltip>
          </RowActionSlot>
        </RowActionRail>
      </div>
    </div>
  )
})
