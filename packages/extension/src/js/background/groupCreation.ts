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
const privateFailureKey = groupCreationFailureKey(true)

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

export const discardOrphanedPrivateGroupFailure = () => {
  const session = browser.storage.session
  if (!session) return

  return updateSavedFailures(async () => {
    const saved: SavedGroupCreationFailure | undefined = (
      await session.get(privateFailureKey)
    )[privateFailureKey]
    if (saved && !(await hasLivePrivateTabs(saved.failure.draft.tabs)))
      await session.remove(privateFailureKey)
  })
}

export const createToolbarTabGroup = async ({
  id,
  incognito,
  draft,
}: {
  id: string
  incognito: boolean
  draft: GroupCreationRequest
}): Promise<GroupCreationResult> => {
  const key = groupCreationFailureKey(incognito)
  if (activeGroupCreations.has(key))
    return { ok: false, draft, error: 'An action is already in progress' }

  // Hold the operation in this context even if moving the active tab destroys
  // the toolbar popup. Keep errors available when the user opens it again.
  activeGroupCreations.add(key)
  try {
    const result = await createSelectedTabGroup(draft)
    const session = browser.storage.session
    if (session) {
      await updateSavedFailures(async () => {
        if (
          result.ok ||
          (incognito && !(await hasLivePrivateTabs(result.draft.tabs)))
        ) {
          await session.remove(key)
          return
        }
        await session.set({ [key]: { id, failure: result } })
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
