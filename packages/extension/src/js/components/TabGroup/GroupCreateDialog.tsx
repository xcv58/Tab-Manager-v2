import React, { useId, useState } from 'react'
import { useStore } from 'components/hooks/useStore'
import Dialog, { DialogContent, DialogTitle } from 'components/ui/Dialog'
import { browser } from 'libs'
import { useAppTheme } from 'libs/appTheme'
import { isImeKey } from 'libs/ime'
import log from 'libs/log'
import { t } from 'libs/translation'
import GroupColorPicker from './GroupColorPicker'

export default function GroupCreateDialog({
  tabIds,
  windowId,
}: {
  tabIds: number[]
  windowId: number
}) {
  const { actionStore, tabGroupStore } = useStore()
  const theme = useAppTheme()
  const headingId = useId()
  const nameId = useId()
  const [name, setName] = useState('')
  const [color, setColor] = useState<chrome.tabGroups.ColorEnum>()
  const [groupId, setGroupId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const close = () => {
    if (!busy) actionStore.closeGroupCreation(groupId != null)
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    let createdId = groupId
    try {
      if (createdId == null) {
        const tabs: chrome.tabs.Tab[] = await browser.tabs.query({ windowId })
        const currentIds = new Set(tabs.map((tab) => tab.id))
        if (!tabIds.every((id) => currentIds.has(id))) {
          setError('Some selected tabs moved or closed. Select the tabs again.')
          return
        }
        createdId = await tabGroupStore.createGroup(tabIds, { windowId })
        if (tabGroupStore.isNoGroupId(createdId)) {
          createdId = null
          throw new Error('Browser did not return a tab group')
        }
        setGroupId(createdId)
      }

      // Native group creation and metadata updates are separate operations.
      // A retry after an update failure must reuse the group already created.
      const title = name.trim()
      if (title || color) {
        await tabGroupStore.updateTabGroup(createdId, {
          ...(title && { title }),
          ...(color && { color }),
        })
      }

      actionStore.closeGroupCreation(true)
    } catch (cause) {
      log.warn('Could not finish creating a tab group', cause)
      setError(
        createdId == null
          ? 'Could not complete this action. Please try again.'
          : 'Group created. Could not save its name or color.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={close}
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
              {t(error)}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              className="rounded-lg px-3 py-2 text-sm"
              disabled={busy}
              onClick={close}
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
              {t(groupId == null ? 'Create group' : 'Try again')}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
