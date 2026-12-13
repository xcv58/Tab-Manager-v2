import React, { useEffect, useId, useRef } from 'react'
import classNames from 'classnames'
import { observer } from 'mobx-react-lite'
import { matchPaletteCommands } from 'libs/paletteSearch'
import Dialog from 'components/ui/Dialog'
import ControlIconButton from 'components/ControlIconButton'
import { useCombobox } from 'components/ui/Combobox'
import { useAppTheme } from 'libs/appTheme'
import { usePaletteListScroll } from './hooks/usePaletteListScroll'
import { useStore } from './hooks/useStore'
import { CloseIcon, KeyboardArrowLeftIcon } from 'icons/materialIcons'
import { SearchIcon } from 'icons/actionIcons'
import { getCommandPaletteShortcutLabel } from 'libs/commandPaletteShortcut'
import { getTabLabel, getWindowLabel } from 'libs/windowLabel'
import type { PaletteCommand } from 'stores/ActionStore'
import TabGroupRow from 'stores/TabGroupRow'
import CommandPaletteIcon from './CommandPaletteIcon'
import { isImeKey } from 'libs/ime'
import { getTranslation, plural, t } from 'libs/translation'

const isDisabled = (command: PaletteCommand) => Boolean(command.disabledReason)

// The same real stores and menu actions power both extension and website demo.
const PaletteDialog = observer(function PaletteDialog() {
  const { actionStore, focusStore, tabStore, tabGroupStore } = useStore()
  const theme = useAppTheme()
  const titleId = useId()
  const contextId = useId()
  const recoveryRef = useRef<HTMLButtonElement>(null)
  const escapeStartedHere = useRef(false)
  const { failedMove, failedSync } = actionStore
  const recovery = failedMove || failedSync
  const commands = actionStore.commands
  const formatAction = actionStore.formatAction
  const choosingStep = actionStore.choosingDestination || Boolean(formatAction)
  const title = t(
    actionStore.choosingDestination
      ? 'Choose a destination'
      : formatAction === 'copy'
        ? 'Choose a copy format'
        : formatAction === 'export'
          ? 'Choose an export format'
          : 'Command palette',
  )
  const searchLabel = t(
    actionStore.choosingDestination
      ? 'Search destinations'
      : formatAction
        ? 'Search formats'
        : 'Search commands',
  )
  const listLabel = t(
    actionStore.choosingDestination
      ? 'Destinations'
      : formatAction
        ? 'Formats'
        : 'Commands',
  )
  const query = actionStore.query.trim()
  const matches = matchPaletteCommands(commands, query, {
    choosingStep,
    english:
      query && getTranslation().language !== 'en'
        ? actionStore.englishCommandsById
        : undefined,
  })
  const items = actionStore.choosingDestination
    ? ['group', 'window'].flatMap((icon) =>
        matches.filter((command) => command.icon === icon),
      )
    : matches
  const step = actionStore.choosingDestination
    ? 'destinations'
    : formatAction || 'commands'
  const resultKey = `${step}:${items.map((command) => command.id).join(',')}`
  const { highlightedIndex, getInputProps, getListboxProps, getItemProps } =
    useCombobox({
      items,
      inputValue: actionStore.query,
      onInputValueChange: actionStore.setQuery,
      onSelect: actionStore.execute,
      isItemDisabled: isDisabled,
      isOpen: actionStore.paletteOpen,
      autoHighlight: Boolean(formatAction) || (!choosingStep && Boolean(query)),
      highlightOnHover: false,
      highlightResetKey: resultKey,
    })
  const listRef = usePaletteListScroll(query, step, highlightedIndex, resultKey)
  const inputProps = getInputProps()
  const listboxProps = getListboxProps()
  const tab = focusStore.focusedTab
  const win = focusStore.focusedWindow
  const focusedItem = focusStore.focusedItem
  const groupTitle =
    focusedItem instanceof TabGroupRow
      ? tabGroupStore?.getTabGroup(focusedItem.groupId)?.title ||
        t('Unnamed group')
      : ''
  const context =
    [
      tabStore.selection.size
        ? plural(tabStore.selection.size, {
            one: '{count} selected tab',
            other: '{count} selected tabs',
          })
        : '',
      tab
        ? t('Focused tab: {title}', { title: getTabLabel(tab) })
        : groupTitle
          ? t('Focused group: {title}', { title: groupTitle })
          : win
            ? t('Focused window: {title}', { title: getWindowLabel(win) })
            : '',
    ]
      .filter(Boolean)
      .join(' · ') || t('Commands for your workspace')

  useEffect(() => {
    if (!actionStore.paletteOpen || actionStore.busy) return
    const frame = requestAnimationFrame(() =>
      (recovery ? recoveryRef.current : inputProps.ref.current)?.focus({
        preventScroll: true,
      }),
    )
    return () => cancelAnimationFrame(frame)
  }, [actionStore.paletteOpen, actionStore.busy, recovery])

  return (
    <Dialog
      open={actionStore.paletteOpen}
      onClose={() => actionStore.closePalette()}
      disableRestoreFocus
      aria-labelledby={titleId}
      data-testid="command-palette"
      transitionDuration={100}
      style={{
        width: 580,
        maxWidth: 'calc(100vw - 24px)',
        maxHeight: 'calc(100dvh - 24px)',
        margin: 12,
        border: `1px solid ${theme.palette.divider}`,
        borderRadius: 12,
      }}
    >
      <div
        className="command-palette-layout flex min-h-0 flex-col overflow-hidden"
        data-destination-picker={actionStore.choosingDestination || undefined}
        onKeyDown={(event) => {
          if (isImeKey(event.nativeEvent)) {
            escapeStartedHere.current = false
            return
          }
          if (event.key !== 'Escape') return
          escapeStartedHere.current = true
          event.preventDefault()
          event.stopPropagation()
        }}
        onKeyUp={(event) => {
          if (event.key !== 'Escape') return
          const startedHere = escapeStartedHere.current
          escapeStartedHere.current = false
          // An IME can finish composition before releasing Escape.
          if (!startedHere || isImeKey(event.nativeEvent)) return
          event.preventDefault()
          event.stopPropagation()
          if (recovery) actionStore.closePalette()
          else if (choosingStep) actionStore.back()
          else actionStore.closePalette()
        }}
      >
        <div className="command-palette-heading flex items-center gap-2 px-4 pt-3 pb-2">
          <h2 id={titleId} className="flex-1 text-sm font-semibold">
            {title}
          </h2>
          <kbd className="text-xs opacity-60">
            {getCommandPaletteShortcutLabel()}
          </kbd>
          <ControlIconButton
            aria-label={t('Close command palette')}
            controlSize="compact"
            onClick={() => actionStore.closePalette()}
            disabled={actionStore.busy}
          >
            <CloseIcon fontSize={16} />
          </ControlIconButton>
        </div>
        <div
          className="command-palette-search flex items-center gap-2 mx-4 rounded-lg px-3 py-2"
          style={{ backgroundColor: theme.palette.action.hover }}
        >
          <SearchIcon fontSize={18} />
          <input
            {...inputProps}
            aria-label={searchLabel}
            aria-describedby={contextId}
            aria-controls={listboxProps.id}
            placeholder={t(
              actionStore.choosingDestination
                ? 'Find a window or group…'
                : formatAction
                  ? 'Find a format…'
                  : 'What would you like to do?',
            )}
            disabled={actionStore.busy}
            onKeyDown={(event) => {
              if (
                formatAction &&
                event.key === 'Enter' &&
                event.repeat &&
                !isImeKey(event.nativeEvent)
              ) {
                event.preventDefault()
                return
              }
              if (event.key !== 'Escape') inputProps.onKeyDown(event)
            }}
            style={{
              border: 0,
              outline: 'none',
              background: 'transparent',
              color: 'inherit',
              width: '100%',
              minWidth: 0,
              fontSize: 'var(--palette-input-size, 1rem)',
            }}
          />
        </div>
        <p
          id={contextId}
          title={context}
          className="command-palette-context line-clamp-2 px-4 py-2 text-xs break-words"
          style={{ color: theme.palette.text.secondary }}
        >
          {context}
        </p>
        {choosingStep && (
          <button
            type="button"
            className="command-palette-back flex items-center px-4 py-2 text-xs text-left"
            aria-label={t('Back to commands')}
            onClick={actionStore.back}
            disabled={actionStore.busy}
          >
            <KeyboardArrowLeftIcon fontSize={16} />
            <span>{t('Back to commands')}</span>
          </button>
        )}
        {actionStore.choosingDestination && (
          <div className="command-palette-position flex items-center gap-2 px-4 pb-2 text-xs">
            <span>{t('Window position')}</span>
            {(['beginning', 'end'] as const).map((edge) => (
              <button
                type="button"
                key={edge}
                aria-pressed={actionStore.destinationEdge === edge}
                onClick={() => {
                  actionStore.setDestinationEdge(edge)
                }}
                className="rounded border px-2 py-1"
                style={{
                  borderColor: theme.palette.divider,
                  backgroundColor:
                    actionStore.destinationEdge === edge
                      ? theme.palette.action.selected
                      : 'transparent',
                }}
              >
                {t(edge === 'beginning' ? 'Beginning' : 'End')}
              </button>
            ))}
          </div>
        )}
        <ul
          {...listboxProps}
          ref={listRef}
          aria-label={listLabel}
          aria-busy={actionStore.busy}
          style={{
            overflowY: 'auto',
            flex: '1 1 auto',
            minHeight: 0,
            maxHeight: 420,
            margin: 0,
            padding: '0 6px 6px',
            listStyle: 'none',
          }}
        >
          {items.map((command, index) => (
            <React.Fragment key={command.id}>
              {(!index || items[index - 1].section !== command.section) && (
                <li
                  role="presentation"
                  className="px-3 pt-3 pb-1 text-xs font-semibold"
                  style={{ color: theme.palette.text.secondary }}
                >
                  {t(command.section)}
                </li>
              )}
              <li
                {...getItemProps({ index, item: command })}
                className="flex items-center gap-3 rounded-lg text-sm"
                style={{
                  padding: '10px 12px',
                  minHeight: 40,
                  backgroundColor:
                    highlightedIndex === index
                      ? theme.palette.action.hover
                      : undefined,
                  cursor:
                    command.disabledReason || actionStore.busy
                      ? 'default'
                      : 'pointer',
                  color: command.danger
                    ? theme.mode === 'dark'
                      ? theme.palette.danger.hoverColor
                      : theme.palette.danger.activeColor
                    : undefined,
                  opacity: command.disabledReason ? 0.55 : 1,
                  boxShadow:
                    highlightedIndex === index
                      ? `inset 0 0 0 1px ${theme.palette.divider}`
                      : undefined,
                }}
              >
                <CommandPaletteIcon
                  name={command.icon}
                  danger={command.danger}
                  groupColor={command.groupColor}
                />
                <span className="min-w-0 flex-1 break-words">
                  <span className="line-clamp-2" title={command.label}>
                    {command.label}
                  </span>
                  {command.detail && (
                    <span
                      className="block text-xs"
                      style={{ color: theme.palette.text.secondary }}
                    >
                      {command.detail}
                    </span>
                  )}
                  {command.disabledReason && (
                    <span
                      className="block mt-0.5 text-xs"
                      style={{ color: theme.palette.text.secondary }}
                    >
                      {t(command.disabledReason)}
                    </span>
                  )}
                </span>
                {command.shortcut && (
                  <kbd
                    className={classNames('shrink-0 text-xs', {
                      'opacity-60': !command.danger,
                    })}
                  >
                    {command.shortcut}
                  </kbd>
                )}
              </li>
            </React.Fragment>
          ))}
          {!items.length && (
            <li
              role="status"
              className="px-3 py-6 text-sm"
              style={{ color: theme.palette.text.secondary }}
            >
              {t(
                actionStore.choosingDestination
                  ? 'No matching destinations'
                  : formatAction
                    ? 'No matching formats'
                    : 'No matching commands',
              )}
            </li>
          )}
        </ul>
        {actionStore.feedback && (
          <p
            role="status"
            className="px-4 py-2 text-xs"
            style={{ color: theme.palette.text.secondary }}
          >
            {t(actionStore.feedback)}
          </p>
        )}
        {actionStore.error && (
          <div
            className="command-palette-error px-4 py-3 text-sm"
            data-testid="palette-action-error"
          >
            <p role="alert">{t(actionStore.error)}</p>
            <div className="mt-2 flex gap-2">
              {recovery && (
                <button
                  ref={recoveryRef}
                  type="button"
                  className="shortcut-run-button"
                  disabled={actionStore.busy}
                  onClick={
                    failedSync
                      ? actionStore.retrySync
                      : actionStore.moveDestinationAvailable
                        ? actionStore.retryMove
                        : actionStore.chooseAnotherMoveDestination
                  }
                >
                  {t(
                    failedSync || actionStore.moveDestinationAvailable
                      ? 'Retry'
                      : 'Choose another destination',
                  )}
                </button>
              )}
              <button
                type="button"
                className="shortcut-run-button"
                disabled={actionStore.busy}
                onClick={() => actionStore.closePalette()}
              >
                {t('Cancel')}
              </button>
            </div>
          </div>
        )}
        <div
          className="command-palette-hints flex items-center justify-between gap-2 border-t px-4 py-2 text-xs"
          style={{
            borderColor: theme.palette.divider,
            color: theme.palette.text.secondary,
          }}
        >
          <span>
            {t(actionStore.busy ? 'Working…' : '↑ ↓ navigate · Enter run')}
          </span>
          <span>
            {t(
              recovery ? 'Esc cancel' : choosingStep ? 'Esc back' : 'Esc close',
            )}
          </span>
        </div>
      </div>
    </Dialog>
  )
})

export default observer(function CommandPalette() {
  const { actionStore } = useStore()
  return actionStore.paletteOpen ? <PaletteDialog /> : null
})
