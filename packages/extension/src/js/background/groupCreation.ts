import { browser } from 'libs'
import {
  createSelectedTabGroup,
  groupCreationFailureKey,
  type GroupCreationRequest,
  type GroupCreationResult,
} from 'libs/groupCreation'
import log from 'libs/log'

const activeGroupCreations = new Set<string>()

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
    try {
      if (result.ok) await browser.storage.session?.remove(key)
      else
        await browser.storage.session?.set({ [key]: { id, failure: result } })
    } catch (cause) {
      log.warn('Could not record the result of toolbar group creation', cause)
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
  if (!session || activeGroupCreations.has(key)) return
  const record = (await session.get(key))[key]
  if (record?.id === id && !activeGroupCreations.has(key))
    await session.remove(key)
}
