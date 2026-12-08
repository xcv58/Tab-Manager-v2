import React, { useId, useState } from 'react'
import { useStore } from 'components/hooks/useStore'
import Dialog, { DialogContent, DialogTitle } from 'components/ui/Dialog'
import { browser } from 'libs'
import actions from 'libs/actions'
import { useAppTheme } from 'libs/appTheme'
import { isImeKey } from 'libs/ime'
import log from 'libs/log'
import {
  createSelectedTabGroup,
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

export default function GroupCreateDialog({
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
  const { actionStore, tabGroupStore, windowStore } = useStore()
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
  const moveCount = tabLocations.filter(
    (tab) => tab.windowId !== windowId,
  ).length
  const moveFeedback = getMoveFeedback(error?.movedCount)

  const close = async () => {
    if (actionStore.groupCreation?.busy) return
    actionStore.setGroupCreationBusy(true)
    if (usesBackground && (error || recovery)) {
      try {
        await browser.runtime.sendMessage({
          action: actions.dismissGroupCreationFailure,
          id,
          incognito,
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
    if (actionStore.groupCreation?.busy) return
    actionStore.setGroupCreationBusy(true)
    setError(undefined)
    const draft: GroupCreationRequest = {
      tabs: tabLocations,
      windowId,
      title: name.trim(),
      color,
      groupId,
      pendingMove,
    }

    // Keep the workspace selection attached to its tab IDs during transfers.
    // The browser operation and its retry state are independent of this refresh.
    if (destinations) windowStore.suspend()
    let result: GroupCreationResult
    try {
      const response: GroupCreationResult | undefined = usesBackground
        ? await browser.runtime.sendMessage({
            action: actions.createTabGroup,
            id,
            incognito,
            draft,
          })
        : await createSelectedTabGroup(draft)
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
                value={windowId}
                disabled={busy || groupId != null || pendingMove != null}
                onChange={(event) => {
                  setWindowId(Number(event.target.value))
                  setError(undefined)
                }}
              >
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
          {error && (
            <p
              role="alert"
              className="mt-4 text-sm"
              style={{ color: theme.palette.danger.activeColor }}
            >
              {t(error.error)}
              {moveFeedback && <span className="block">{moveFeedback}</span>}
            </p>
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
              type="submit"
              className="rounded-lg px-3 py-2 text-sm font-semibold aria-disabled:opacity-60"
              aria-disabled={busy}
              style={{
                backgroundColor: theme.palette.primary.main,
                color: theme.palette.background.paper,
              }}
            >
              {groupId != null || pendingMove != null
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
}
