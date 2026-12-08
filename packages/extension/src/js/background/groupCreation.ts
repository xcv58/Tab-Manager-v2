import { browser } from 'libs'
import {
  createSelectedTabGroup,
  groupCreationFailureKey,
  type GroupCreationRequest,
  type GroupCreationResult,
  type SavedGroupCreationFailure,
  type TabLocation,
} from 'libs/groupCreation'
import log from 'libs/log'

const activeGroupCreations = new Set<string>()

let savedFailureUpdates = Promise.resolve()

// A window can close after the live-tab check but before a failure is saved.
// Serialize writes and cleanup so the close event gets the final say.
const updateSavedFailures = (update: () => Promise<void>) => {
  savedFailureUpdates = savedFailureUpdates
    .then(update)
    .catch((cause) => log.warn('Could not update saved grouping errors', cause))
  return savedFailureUpdates
}

const hasLivePrivateTabs = async (locations: TabLocation[]) => {
  const ids = new Set(locations.map(({ id }) => id))
  const tabs: chrome.tabs.Tab[] = await browser.tabs.query({}).catch(() => [])
  return tabs.some((tab) => tab.incognito && ids.has(tab.id))
}

const canRestoreFailure = async (
  saved: SavedGroupCreationFailure,
  toolbarIncognito: boolean,
) => {
  if (saved.tabsIncognito ?? toolbarIncognito)
    return hasLivePrivateTabs(saved.failure.draft.tabs)
  if (!toolbarIncognito) return true

  // Regular tabs can outlive the private window that opened the dialog.
  if (saved.privateToolbarWindowId == null) return false
  const win = await browser.windows
    .get(saved.privateToolbarWindowId)
    .catch(() => undefined)
  return Boolean(win?.incognito)
}

export const discardOrphanedGroupFailures = () => {
  const session = browser.storage.session
  if (!session) return

  return updateSavedFailures(async () => {
    for (const toolbarIncognito of [false, true]) {
      const key = groupCreationFailureKey(toolbarIncognito)
      const saved: SavedGroupCreationFailure | undefined = (
        await session.get(key)
      )[key]
      if (saved && !(await canRestoreFailure(saved, toolbarIncognito)))
        await session.remove(key)
    }
  })
}

export const createToolbarTabGroup = async ({
  id,
  toolbar,
  tabsIncognito,
  draft,
}: {
  id: string
  toolbar: { windowId?: number; incognito: boolean }
  tabsIncognito: boolean
  draft: GroupCreationRequest
}): Promise<GroupCreationResult> => {
  const key = groupCreationFailureKey(toolbar.incognito)
  if (activeGroupCreations.has(key))
    return { ok: false, draft, error: 'An action is already in progress' }

  // Hold the operation in this context even if moving the active tab destroys
  // the toolbar popup. Keep errors available when the user opens it again.
  activeGroupCreations.add(key)
  try {
    // A popup opened during a retry must not recover the previous error.
    await dismissToolbarGroupFailure({ id, incognito: toolbar.incognito })
    const result = await createSelectedTabGroup(draft)
    const session = browser.storage.session
    if (session) {
      await updateSavedFailures(async () => {
        if (result.ok) {
          await session.remove(key)
          return
        }
        const saved: SavedGroupCreationFailure = {
          id,
          failure: result,
          tabsIncognito,
          ...(toolbar.incognito && !tabsIncognito
            ? { privateToolbarWindowId: toolbar.windowId }
            : {}),
        }
        if (await canRestoreFailure(saved, toolbar.incognito))
          await session.set({ [key]: saved })
        else await session.remove(key)
      })
    }
    return result
  } finally {
    activeGroupCreations.delete(key)
  }
}

export const dismissToolbarGroupFailure = async ({
  id,
  incognito,
}: {
  id: string
  incognito: boolean
}) => {
  const key = groupCreationFailureKey(incognito)
  const session = browser.storage.session
  if (!session) return

  await updateSavedFailures(async () => {
    const record: SavedGroupCreationFailure | undefined = (
      await session.get(key)
    )[key]
    if (record?.id === id) await session.remove(key)
  })
}
