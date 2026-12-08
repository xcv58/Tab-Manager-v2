import { browser } from 'libs'
import {
  createSelectedTabGroup,
  groupCreationFailureKey,
} from 'libs/groupCreation'
import {
  createToolbarTabGroup,
  discardOrphanedPrivateGroupFailure,
  dismissToolbarGroupFailure,
} from '../groupCreation'

jest.mock('libs', () => ({
  browser: {
    tabs: { query: jest.fn() },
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
const request = { id: 'private-attempt', incognito: true, draft }

describe('saved toolbar grouping errors', () => {
  const records = new Map<string, unknown>()
  const session = browser.storage.session
  const query = browser.tabs.query as jest.Mock
  const create = createSelectedTabGroup as jest.Mock

  beforeEach(() => {
    records.clear()
    query.mockReset()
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
    await discardOrphanedPrivateGroupFailure()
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
    await dismissToolbarGroupFailure({ ...request, id: 'older-attempt' })
    expect(records.has(privateKey)).toBe(true)
    await dismissToolbarGroupFailure(request)
    expect(records.has(privateKey)).toBe(false)
  })
})
