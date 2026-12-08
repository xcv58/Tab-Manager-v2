import { browser, moveTabs } from 'libs'
import { createSelectedTabGroup } from '../groupCreation'

jest.mock('libs', () => ({
  browser: {
    windows: { get: jest.fn() },
    tabs: { query: jest.fn(), group: jest.fn() },
    tabGroups: { update: jest.fn() },
  },
  moveTabs: jest.fn(),
}))

const draft = {
  tabs: [
    { id: 10, windowId: 1 },
    { id: 20, windowId: 2 },
  ],
  windowId: 2,
  title: 'Work',
  color: 'blue' as const,
}

const sourceTab = { id: 10, windowId: 1 }
const destinationTab = { id: 20, windowId: 2 }
const movedTab = { ...sourceTab, windowId: 2 }

describe('createSelectedTabGroup', () => {
  beforeEach(() => {
    jest.resetAllMocks()
    ;(browser.windows.get as jest.Mock).mockResolvedValue({ type: 'normal' })
  })

  it('asks for both Split View panes before attempting a move', async () => {
    ;(browser.tabs.query as jest.Mock).mockResolvedValue([
      { ...sourceTab, splitViewId: 38 },
      { id: 11, windowId: 1, splitViewId: 38 },
      destinationTab,
    ])

    expect(await createSelectedTabGroup(draft)).toMatchObject({
      ok: false,
      error: 'Select both tabs in Split View before creating a group.',
    })
    expect(moveTabs).not.toHaveBeenCalled()
    expect(browser.tabs.group).not.toHaveBeenCalled()
  })

  it('reconciles a confirmed transfer after the destination read fails', async () => {
    const query = browser.tabs.query as jest.Mock
    query.mockResolvedValueOnce([sourceTab, destinationTab])
    query.mockRejectedValueOnce(new Error('Could not read destination'))
    query.mockResolvedValueOnce([movedTab, destinationTab])
    ;(browser.tabs.group as jest.Mock).mockResolvedValue(123)
    ;(browser.tabGroups.update as jest.Mock).mockResolvedValue({
      id: 123,
      title: 'Work',
      color: 'blue',
      windowId: 2,
    })

    const failed = await createSelectedTabGroup(draft)
    if (failed.ok) throw new Error('Expected the destination read to fail')
    expect(failed).toMatchObject({
      draft: { pendingMove: 2 },
      movedCount: null,
    })

    expect(await createSelectedTabGroup(failed.draft)).toMatchObject({
      ok: true,
      group: { id: 123, title: 'Work', color: 'blue' },
    })
    expect(moveTabs).toHaveBeenCalledTimes(1)
    expect(browser.tabs.group).toHaveBeenCalledWith({
      tabIds: [10, 20],
      createProperties: { windowId: 2 },
    })
  })
})
