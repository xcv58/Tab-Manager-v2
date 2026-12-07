import React, { useId, useState } from 'react'
import { useStore } from 'components/hooks/useStore'
import Dialog, { DialogContent, DialogTitle } from 'components/ui/Dialog'
import { browser, moveTabs } from 'libs'
import { useAppTheme } from 'libs/appTheme'
import { isImeKey } from 'libs/ime'
import log from 'libs/log'
import { getTabMoveDestinationHint } from 'libs/tabMovePlan'
import { plural, t } from 'libs/translation'
import GroupColorPicker from './GroupColorPicker'

type CreateError = {
  message: string
  movedCount?: number | null
}

const getMoveFeedback = (movedCount: CreateError['movedCount']) => {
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
}: {
  tabs: Array<{ id: number; windowId: number }>
  windowId: number
  destinations?: Array<{ id: number; label: string }>
  busy: boolean
}) {
  const { actionStore, tabGroupStore, windowStore } = useStore()
  const theme = useAppTheme()
  const headingId = useId()
  const nameId = useId()
  const destinationId = useId()
  const [name, setName] = useState('')
  const [color, setColor] = useState<chrome.tabGroups.ColorEnum>()
  const [windowId, setWindowId] = useState(initialWindowId)
  const [tabLocations, setTabLocations] = useState(tabs)
  const [groupId, setGroupId] = useState<number | null>(null)
  const [error, setError] = useState<CreateError | null>(null)
  const moveCount = tabLocations.filter(
    (tab) => tab.windowId !== windowId,
  ).length
  const moveFeedback = getMoveFeedback(error?.movedCount)

  const groupStillExists = async (id: number) => {
    const members: chrome.tabs.Tab[] | null = await browser.tabs
      .query({ groupId: id })
      .catch(() => null)
    return members == null ? null : members.length > 0
  }

  const resetMissingGroup = async (id: number) => {
    if ((await groupStillExists(id)) !== false) return false
    setGroupId(null)
    setError({ message: t('This group is no longer available') })
    return true
  }

  const moveIntoWindow = async (moving: chrome.tabs.Tab[]) => {
    let moveFailed = false
    windowStore.suspend()
    try {
      await moveTabs(moving, windowId, -1)
    } catch (cause) {
      log.warn('Could not move tabs for group creation', cause)
      moveFailed = true
    } finally {
      await windowStore.resume({
        repackPolicy: 'never',
        reason: 'window-change',
      })
    }

    const arrived: chrome.tabs.Tab[] | null = await browser.tabs
      .query({ windowId })
      .catch(() => null)
    if (!arrived) return { complete: false, movedCount: null }

    const arrivedIds = new Set(arrived.map((tab) => tab.id))
    // Retry starts from the actual result of the previous move. Keep the
    // original location of tabs that have not reached the chosen window.
    setTabLocations(
      tabLocations.map((tab) =>
        arrivedIds.has(tab.id) ? { id: tab.id, windowId } : tab,
      ),
    )
    return {
      complete: !moveFailed && tabs.every((tab) => arrivedIds.has(tab.id)),
      movedCount: moving.filter((tab) => arrivedIds.has(tab.id)).length,
    }
  }

  const close = async () => {
    if (actionStore.groupCreation?.busy) return
    if (groupId == null) {
      actionStore.closeGroupCreation(false)
      return
    }

    actionStore.setGroupCreationBusy(true)
    actionStore.closeGroupCreation((await groupStillExists(groupId)) === true)
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (actionStore.groupCreation?.busy) return
    actionStore.setGroupCreationBusy(true)
    setError(null)
    let createdId = groupId
    let movedCount: CreateError['movedCount']
    try {
      if (createdId == null) {
        const liveTabs: chrome.tabs.Tab[] = await browser.tabs.query(
          destinations ? {} : { windowId },
        )
        const liveById = new Map(liveTabs.map((tab) => [tab.id, tab]))
        const selected: chrome.tabs.Tab[] = []
        for (const { id, windowId: expectedWindowId } of tabLocations) {
          const tab = liveById.get(id)
          if (!tab || tab.windowId !== expectedWindowId) {
            setError({
              message: t(
                'Some selected tabs moved or closed. Select the tabs again.',
              ),
            })
            return
          }
          selected.push(tab)
        }

        const moving = selected.filter((tab) => tab.windowId !== windowId)
        if (moving.length) {
          const destination = await browser.windows
            .get(windowId)
            .catch(() => null)
          if (!destination) {
            setError({ message: t('That destination is no longer available.') })
            return
          }
          const hint = getTabMoveDestinationHint(
            {
              canDrop: destination.type === 'normal',
              incognito: destination.incognito,
            },
            selected,
          )
          if (hint) {
            setError({ message: t(hint) })
            return
          }
          // A failed browser read after the transfer leaves the result unknown.
          movedCount = null
          const result = await moveIntoWindow(moving)
          movedCount = result.movedCount
          if (!result.complete) {
            setError({ message: t('Couldn’t move these tabs.'), movedCount })
            return
          }
        }

        createdId = await tabGroupStore.createGroup(
          tabs.map((tab) => tab.id),
          {
            windowId,
          },
        )
        if (tabGroupStore.isNoGroupId(createdId)) {
          createdId = null
          throw new Error('Browser did not return a tab group')
        }
        setGroupId(createdId)
      } else if (await resetMissingGroup(createdId)) {
        return
      }

      // Reuse the native group if saving its properties needs a retry.
      const title = name.trim()
      if (title || color) {
        const updated = await tabGroupStore.updateTabGroup(createdId, {
          ...(title && { title }),
          ...(color && { color }),
        })
        if (updated) tabGroupStore.onTabGroup(updated)
      }

      actionStore.closeGroupCreation(true)
    } catch (cause) {
      log.warn('Could not finish creating a tab group', cause)
      if (createdId != null && (await resetMissingGroup(createdId))) return
      setError({
        message:
          createdId == null
            ? t('Could not complete this action. Please try again.')
            : t('Group created. Could not save its name or color.'),
        movedCount,
      })
    } finally {
      actionStore.setGroupCreationBusy(false)
    }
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
                disabled={busy || groupId != null}
                onChange={(event) => {
                  setWindowId(Number(event.target.value))
                  setError(null)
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
              {error.message}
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
              {groupId != null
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
