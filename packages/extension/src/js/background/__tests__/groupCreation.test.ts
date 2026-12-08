import { browser } from 'libs'
import {
  createSelectedTabGroup,
  groupCreationFailureKey,
} from 'libs/groupCreation'
import {
  createToolbarTabGroup,
  discardOrphanedGroupFailures,
  dismissToolbarGroupFailure,
} from '../groupCreation'

jest.mock('libs', () => ({
  browser: {
    tabs: { query: jest.fn() },
    windows: { get: jest.fn() },
    storage: {
      session: { get: jest.fn(), set: jest.fn(), remove: jest.fn() },
    },
  },
}))

jest.mock('libs/groupCreation', () => ({
  ...jest.requireActual('libs/groupCreation'),
  createSelectedTabGroup: jest.fn(),
}))

const privateKey = groupCreationFailureKey(true)
const regularKey = groupCreationFailureKey(false)
const draft = {
  tabs: [
    { id: 1, windowId: 10 },
    { id: 2, windowId: 10 },
  ],
  windowId: 10,
  title: 'Private fixture',
}
const failure = { ok: false, draft, error: 'Could not group the tabs.' }
const request = {
  id: 'private-attempt',
  tabsIncognito: true,
  toolbar: { windowId: 10, incognito: true },
  draft,
}

describe('saved toolbar grouping errors', () => {
  const records = new Map<string, unknown>()
  const session = browser.storage.session
  const query = browser.tabs.query as jest.Mock
  const getWindow = browser.windows.get as jest.Mock
  const create = createSelectedTabGroup as jest.Mock

  beforeEach(() => {
    records.clear()
    query.mockReset()
    getWindow.mockReset()
    create.mockResolvedValue(failure)
    ;(session.get as jest.Mock).mockImplementation(async (key) => ({
      [key]: records.get(key),
    }))
    ;(session.set as jest.Mock).mockImplementation(async (entries) => {
      for (const [key, value] of Object.entries(entries))
        records.set(key, value)
    })
    ;(session.remove as jest.Mock).mockImplementation(async (key) => {
      records.delete(key)
    })
  })

  it('clears the private draft after its private tabs close, even if a new private window opens', async () => {
    query.mockResolvedValueOnce([{ id: 1, incognito: true }])
    await createToolbarTabGroup(request)
    expect(records.get(privateKey)).toMatchObject({ id: request.id, failure })

    records.set(regularKey, { id: 'regular-attempt' })
    query.mockResolvedValueOnce([{ id: 3, incognito: true }])
    await discardOrphanedGroupFailures()
    expect(records.has(privateKey)).toBe(false)
    expect(records.has(regularKey)).toBe(true)
  })

  it('does not save a private error if its windows closed before the request finished', async () => {
    query.mockResolvedValue([{ id: 3, incognito: false }])
    expect(await createToolbarTabGroup(request)).toEqual(failure)
    expect(records.has(privateKey)).toBe(false)
  })

  it('dismisses only the draft whose ID was cancelled', async () => {
    query.mockResolvedValue([{ id: 1, incognito: true }])
    await createToolbarTabGroup(request)
    await dismissToolbarGroupFailure({ id: 'older-attempt', incognito: true })
    expect(records.has(privateKey)).toBe(true)
    await dismissToolbarGroupFailure({ id: request.id, incognito: true })
    expect(records.has(privateKey)).toBe(false)
  })

  it('removes the previous failure before running a retry', async () => {
    query.mockResolvedValue([{ id: 1, incognito: true }])
    await createToolbarTabGroup(request)
    expect(records.has(privateKey)).toBe(true)

    const retryFailure = { ...failure, error: 'The destination closed.' }
    create.mockImplementationOnce(async () => {
      expect(records.has(privateKey)).toBe(false)
      return retryFailure
    })
    await expect(createToolbarTabGroup(request)).resolves.toEqual(retryFailure)
    expect(records.get(privateKey)).toMatchObject({
      id: request.id,
      failure: retryFailure,
    })
  })

  it('keeps a regular-tab failure in the private toolbar until its window closes', async () => {
    getWindow.mockResolvedValue({ id: 20, incognito: true })
    await createToolbarTabGroup({
      ...request,
      tabsIncognito: false,
      toolbar: { windowId: 20, incognito: true },
    })
    expect(records.get(privateKey)).toMatchObject({
      id: request.id,
      failure,
      tabsIncognito: false,
      privateToolbarWindowId: 20,
    })
    expect(records.has(regularKey)).toBe(false)

    getWindow.mockRejectedValue(new Error('Window closed'))
    await discardOrphanedGroupFailures()
    expect(getWindow).toHaveBeenLastCalledWith(20)
    expect(records.has(privateKey)).toBe(false)
  })

  it('clears a regular toolbar draft when its selected private tabs close', async () => {
    query.mockResolvedValueOnce([{ id: 1, incognito: true }])
    await createToolbarTabGroup({
      ...request,
      toolbar: { windowId: 20, incognito: false },
    })
    expect(records.get(regularKey)).toMatchObject({ tabsIncognito: true })
    expect(records.has(privateKey)).toBe(false)

    query.mockResolvedValueOnce([{ id: 3, incognito: true }])
    await discardOrphanedGroupFailures()
    expect(records.has(regularKey)).toBe(false)
  })
})
