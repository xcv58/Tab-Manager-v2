import React, { useId, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { useStore } from 'components/hooks/useStore'
import Dialog, { DialogContent, DialogTitle } from 'components/ui/Dialog'
import { browser } from 'libs'
import actions from 'libs/actions'
import { useAppTheme } from 'libs/appTheme'
import { isImeKey } from 'libs/ime'
import log from 'libs/log'
import {
  createSelectedTabGroup,
  getMissingSplitPanes,
  groupStillExists,
  type GroupCreationFailure,
  type GroupCreationRequest,
  type GroupCreationResult,
  type SavedGroupCreationFailure,
  type TabLocation,
} from 'libs/groupCreation'
import { isPopupMode } from 'libs/popupMode'
import { plural, t } from 'libs/translation'
import GroupColorPicker from './GroupColorPicker'

const getMoveFeedback = (movedCount: GroupCreationFailure['movedCount']) => {
  if (movedCount === undefined) return ''
  if (movedCount === null)
    return t(
      'Could not verify which tabs moved. Check your tabs before retrying.',
    )
  if (movedCount === 0)
    return t('No selected tabs moved to the destination window.')
  return plural(movedCount, {
    one: '{count} selected tab moved to the destination window.',
    other: '{count} selected tabs moved to the destination window.',
  })
}

export default observer(function GroupCreateDialog({
  tabs,
  windowId: initialWindowId,
  destinations,
  busy,
  incognito,
  recovery,
}: {
  tabs: TabLocation[]
  windowId: number
  destinations?: Array<{ id: number; label: string }>
  busy: boolean
  incognito: boolean
  recovery?: SavedGroupCreationFailure
}) {
  const { actionStore, tabGroupStore, tabStore, windowStore } = useStore()
  const theme = useAppTheme()
  const headingId = useId()
  const nameId = useId()
  const destinationId = useId()
  const usesBackground = isPopupMode() && !('isDemoBrowser' in browser)
  const [id] = useState(
    () =>
      recovery?.id ??
      Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
  )
  const [name, setName] = useState(recovery?.failure.draft.title ?? '')
  const [color, setColor] = useState(recovery?.failure.draft.color)
  const [windowId, setWindowId] = useState(initialWindowId)
  const [tabLocations, setTabLocations] = useState(tabs)
  const [groupId, setGroupId] = useState(recovery?.failure.draft.groupId)
  const [pendingMove, setPendingMove] = useState(
    recovery?.failure.draft.pendingMove,
  )
  const [error, setError] = useState(recovery?.failure)
  const [separateSplitView, setSeparateSplitView] = useState(false)
  const destinationUnavailable =
    destinations != null && !destinations.some(({ id }) => id === windowId)
  const currentLocations = tabLocations.map(({ id }) => {
    const tab = tabStore.selection.get(id)
    return typeof tab?.windowId === 'number'
      ? { id, windowId: tab.windowId }
      : null
  })
  const availableTabs = currentLocations.filter((tab) => tab != null)
  const tabsUnavailable = availableTabs.length !== tabLocations.length
  const tabsMoved = currentLocations.some(
    (tab, index) =>
      tab != null &&
      tab.windowId !== tabLocations[index].windowId &&
      tab.windowId !== pendingMove,
  )
  const selectionChanged =
    !busy && groupId == null && (tabsUnavailable || tabsMoved)
  const canUpdateSelection = selectionChanged && availableTabs.length >= 2
  const selectionError = tabsUnavailable
    ? canUpdateSelection
      ? 'Some selected tabs are no longer available.'
      : 'Some selected tabs moved or closed. Select the tabs again.'
    : 'Some selected tabs moved to another window.'
  const errorMessage = destinationUnavailable
    ? 'That destination is no longer available.'
    : selectionChanged
      ? selectionError
      : error?.error
  const splitViewMove =
    destinationUnavailable || selectionChanged
      ? undefined
      : error?.splitViewMove
  const canAddSplitPanes = !selectionChanged && !!error?.missingSplitPanes
  const canSubmit =
    (groupId != null || !destinationUnavailable) &&
    !selectionChanged &&
    !canAddSplitPanes &&
    (!splitViewMove || separateSplitView)
  const canAct = canSubmit || canUpdateSelection || canAddSplitPanes
  const moveCount =
    destinationUnavailable || selectionChanged
      ? 0
      : tabLocations.filter((tab) => tab.windowId !== windowId).length
  const moveFeedback = getMoveFeedback(error?.movedCount)

  const updateSelection = (nextTabs: TabLocation[]) => {
    const suggestedDestination = actionStore.updateGroupCreationTabs(nextTabs)
    if (suggestedDestination != null) setWindowId(suggestedDestination)
    setTabLocations(nextTabs)
    setError(undefined)
    setSeparateSplitView(false)
    document
      .getElementById(destinationUnavailable ? destinationId : nameId)
      ?.focus()
  }

  const addSplitPanes = async () => {
    if (actionStore.groupCreation?.busy || !error?.missingSplitPanes) return
    actionStore.setGroupCreationBusy(true)
    try {
      const liveTabs: chrome.tabs.Tab[] = await browser.tabs.query({})
      const expectedWindows = new Map(
        tabLocations.map(({ id, windowId }) => [id, windowId]),
      )
      const selected = liveTabs.filter(
        (tab) => expectedWindows.get(tab.id) === tab.windowId,
      )
      if (selected.length !== tabLocations.length) {
        setError({
          ...error,
          error: 'Some selected tabs moved or closed. Select the tabs again.',
        })
        return
      }

      const missing = getMissingSplitPanes(selected, liveTabs)
      const tabModels = new Map(windowStore.tabs.map((tab) => [tab.id, tab]))
      const additionalTabs = missing
        .map(({ id, windowId }) => {
          const tab = tabModels.get(id)
          return tab?.windowId === windowId &&
            Boolean(tab.incognito) === incognito
            ? tab
            : undefined
        })
        .filter((tab) => tab != null)
      if (additionalTabs.length !== missing.length) {
        setError({
          ...error,
          error: 'Some selected tabs are no longer available.',
        })
        return
      }
      tabStore.selectAll(additionalTabs)
      updateSelection([
        ...tabLocations,
        ...additionalTabs.map(({ id, windowId }) => ({ id, windowId })),
      ])
    } catch (cause) {
      log.warn('Could not add missing Split View tabs', cause)
      setError({
        ...error,
        error: 'Could not complete this action. Please try again.',
      })
    } finally {
      actionStore.setGroupCreationBusy(false)
    }
  }

  const recoverSelection = (event: React.MouseEvent<HTMLButtonElement>) => {
    // Updating the draft can turn this button into a submit button during the click.
    event.preventDefault()
    if (canUpdateSelection) updateSelection(availableTabs)
    else void addSplitPanes()
  }

  const close = async () => {
    if (actionStore.groupCreation?.busy) return
    actionStore.setGroupCreationBusy(true)
    if (usesBackground) {
      try {
        const toolbar = await browser.windows.getCurrent()
        await browser.runtime.sendMessage({
          action: actions.dismissGroupCreationFailure,
          id,
          incognito: Boolean(toolbar.incognito),
        })
      } catch (cause) {
        log.warn('Could not dismiss toolbar group creation error', cause)
      }
    }
    actionStore.closeGroupCreation(
      groupId != null && (await groupStillExists(groupId)) === true,
    )
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (actionStore.groupCreation?.busy || !canSubmit) return
    actionStore.setGroupCreationBusy(true)
    setError(undefined)
    setSeparateSplitView(false)
    const draft: GroupCreationRequest = {
      tabs: tabLocations,
      windowId,
      chooseDestination: destinations != null,
      title: name.trim(),
      color,
      groupId,
      pendingMove,
      ...(separateSplitView && splitViewMove
        ? { confirmedSplitViewMove: splitViewMove }
        : {}),
    }

    // Keep the workspace selection attached to its tab IDs during transfers.
    // The browser operation and its retry state are independent of this refresh.
    if (destinations) windowStore.suspend()
    let result: GroupCreationResult
    try {
      let response: GroupCreationResult | undefined
      if (usesBackground) {
        const toolbar = await browser.windows.getCurrent()
        response = await browser.runtime.sendMessage({
          action: actions.createTabGroup,
          id,
          toolbar: {
            windowId: toolbar.id,
            incognito: Boolean(toolbar.incognito),
          },
          tabsIncognito: incognito,
          draft,
        })
      } else {
        response = await createSelectedTabGroup(draft)
      }
      if (!response)
        throw new Error('The group creation request received no reply')
      result = response
    } catch (cause) {
      log.warn('Could not send the group creation request', cause)
      result = {
        ok: false,
        draft,
        error: 'Could not complete this action. Please try again.',
      }
    } finally {
      if (destinations) {
        await windowStore
          .resume({ repackPolicy: 'never', reason: 'window-change' })
          .catch((cause) =>
            log.warn('Could not refresh tabs after group creation', cause),
          )
      }
      actionStore.setGroupCreationBusy(false)
    }

    if (result.ok) {
      if (result.group) tabGroupStore.onTabGroup(result.group)
      actionStore.closeGroupCreation(true)
      return
    }
    setTabLocations(result.draft.tabs)
    setGroupId(result.draft.groupId)
    setPendingMove(result.draft.pendingMove)
    setError(result)
  }

  return (
    <Dialog
      open
      onClose={() => void close()}
      aria-labelledby={headingId}
      data-testid="create-group-dialog"
      fullWidth
      style={{ width: 'min(380px, calc(100vw - 32px))', margin: 16 }}
    >
      <DialogTitle>
        <h2 id={headingId}>{t('Create group')}</h2>
      </DialogTitle>
      <DialogContent>
        <form
          onSubmit={(event) => void submit(event)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              event.repeat &&
              !isImeKey(event.nativeEvent)
            )
              event.preventDefault()
          }}
        >
          <label className="mb-1 block text-sm font-medium" htmlFor={nameId}>
            {t('Group name')}
          </label>
          <input
            id={nameId}
            className="w-full rounded-lg border px-3 py-2 outline-offset-2"
            style={{
              backgroundColor: 'transparent',
              borderColor: theme.palette.divider,
              outlineColor: theme.palette.primary.main,
            }}
            placeholder={t('Optional')}
            value={name}
            readOnly={busy}
            onChange={(event) => setName(event.target.value)}
          />
          {destinations && (
            <div className="mt-4">
              <label
                className="mb-1 block text-sm font-medium"
                htmlFor={destinationId}
              >
                {t('Destination window')}
              </label>
              <select
                id={destinationId}
                className="w-full rounded-lg border px-3 py-2"
                style={{
                  backgroundColor: theme.palette.background.paper,
                  color: theme.palette.text.primary,
                  borderColor: theme.palette.divider,
                  colorScheme: theme.mode,
                }}
                value={destinationUnavailable ? '' : windowId}
                disabled={
                  busy ||
                  groupId != null ||
                  (pendingMove != null && !destinationUnavailable)
                }
                onChange={(event) => {
                  setWindowId(Number(event.target.value))
                  setSeparateSplitView(false)
                  if (!error?.missingSplitPanes) setError(undefined)
                }}
              >
                {destinationUnavailable && (
                  <option value="" disabled>
                    {groupId == null
                      ? t('Choose a destination')
                      : t('That destination is no longer available.')}
                  </option>
                )}
                {destinations.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{t('Group color')}</span>
            <button
              type="button"
              className="rounded-full px-2 py-1 text-sm aria-pressed:font-semibold"
              aria-pressed={color == null}
              disabled={busy}
              onClick={() => setColor(undefined)}
              style={{
                border: `1px solid ${theme.palette.divider}`,
                backgroundColor:
                  color == null ? theme.palette.action.selected : undefined,
              }}
            >
              {t('Automatic')}
            </button>
          </div>
          <GroupColorPicker
            selectedColor={color}
            onSelect={setColor}
            disabled={busy}
          />
          {errorMessage && (
            <p
              role="alert"
              className="mt-4 text-sm"
              style={{ color: theme.palette.danger.activeColor }}
            >
              {t(errorMessage)}
              {moveFeedback && <span className="block">{moveFeedback}</span>}
            </p>
          )}
          {splitViewMove && (
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={separateSplitView}
                disabled={busy}
                onChange={(event) => setSeparateSplitView(event.target.checked)}
              />
              {t('Separate Split View when moving these tabs')}
            </label>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="rounded-lg px-3 py-2 text-sm"
              disabled={busy}
              onClick={() => void close()}
            >
              {t(groupId == null ? 'Cancel' : 'Close')}
            </button>
            <button
              type={
                canUpdateSelection || canAddSplitPanes ? 'button' : 'submit'
              }
              className="rounded-lg px-3 py-2 text-sm font-semibold aria-disabled:opacity-60"
              aria-disabled={busy || !canAct}
              disabled={!canAct}
              onClick={
                canUpdateSelection || canAddSplitPanes
                  ? recoverSelection
                  : undefined
              }
              style={{
                backgroundColor: theme.palette.primary.main,
                color: theme.palette.background.paper,
              }}
            >
              {canUpdateSelection
                ? tabsUnavailable
                  ? t('Use remaining tabs')
                  : t('Use current tab locations')
                : canAddSplitPanes
                  ? t('Add missing Split View tabs')
                  : groupId != null || pendingMove != null
                    ? t('Try again')
                    : moveCount > 0
                      ? plural(moveCount, {
                          one: 'Move {count} tab and create group',
                          other: 'Move {count} tabs and create group',
                        })
                      : t('Create group')}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
})
