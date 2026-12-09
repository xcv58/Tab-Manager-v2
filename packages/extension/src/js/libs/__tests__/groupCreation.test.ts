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
      missingSplitPanes: true,
    })
    expect(moveTabs).not.toHaveBeenCalled()
    expect(browser.tabs.group).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'blocks a background Firefox split with an earlier transfer: %s',
    async (afterTransfer) => {
      const env = jest.replaceProperty(process, 'env', {
        ...process.env,
        TARGET_BROWSER: 'firefox',
      })
      try {
        const left = { ...sourceTab, splitViewId: 38, active: afterTransfer }
        const right = { id: 11, windowId: 1, splitViewId: 38 }
        const ordinary = { id: 30, windowId: 3 }
        const home = { id: 12, windowId: 1, active: true }
        const moved = { ...ordinary, windowId: 2 }
        const request = { ...draft, tabs: [...draft.tabs, right, ordinary] }
        const query = browser.tabs.query as jest.Mock
        query.mockResolvedValueOnce([
          left,
          right,
          ordinary,
          destinationTab,
          ...(afterTransfer ? [] : [home]),
        ])

        if (afterTransfer) {
          query.mockResolvedValueOnce([home])
          query.mockResolvedValueOnce([moved, destinationTab])
          ;(moveTabs as jest.Mock).mockImplementation(
            async (_tabs, _windowId, _from, checkBeforeMove) => {
              await checkBeforeMove(right, right)
            },
          )
        }

        expect(await createSelectedTabGroup(request)).toMatchObject({
          ok: false,
          error:
            'Activate the Split View before moving it to another window, or keep it in its current window.',
          movedCount: afterTransfer ? 1 : undefined,
          draft: {
            tabs: [...draft.tabs, right, afterTransfer ? moved : ordinary],
          },
        })
        expect(moveTabs).toHaveBeenCalledTimes(afterTransfer ? 1 : 0)
        expect(browser.tabs.group).not.toHaveBeenCalled()
        if (afterTransfer)
          expect(query).toHaveBeenCalledWith({ windowId: 1, active: true })
      } finally {
        env.restore()
      }
    },
  )

  it('requires consent before separating a complete Chromium split', async () => {
    const env = jest.replaceProperty(process, 'env', {
      ...process.env,
      TARGET_BROWSER: 'chrome',
    })
    try {
      const splitTabs = [
        { ...sourceTab, splitViewId: 38 },
        { id: 11, windowId: 1, splitViewId: 38 },
      ]
      const request = { ...draft, tabs: [...draft.tabs, splitTabs[1]] }
      const query = browser.tabs.query as jest.Mock
      query.mockResolvedValueOnce([...splitTabs, destinationTab])

      const warning = await createSelectedTabGroup(request)
      if (warning.ok) throw new Error('Expected a Split View warning')
      expect(warning.splitViewMove).toEqual({
        windowId: 2,
        panes: ['1:38:10', '1:38:11'],
      })
      expect(moveTabs).not.toHaveBeenCalled()
      expect(browser.tabs.group).not.toHaveBeenCalled()

      query.mockResolvedValueOnce([...splitTabs, destinationTab])
      query.mockResolvedValueOnce([
        movedTab,
        { id: 11, windowId: 2 },
        destinationTab,
      ])
      ;(browser.tabs.group as jest.Mock).mockResolvedValue(123)
      ;(browser.tabGroups.update as jest.Mock).mockResolvedValue({ id: 123 })

      expect(
        await createSelectedTabGroup({
          ...warning.draft,
          confirmedSplitViewMove: warning.splitViewMove,
        }),
      ).toMatchObject({ ok: true })
      expect(moveTabs).toHaveBeenCalledWith(
        splitTabs,
        2,
        -1,
        expect.any(Function),
      )
    } finally {
      env.restore()
    }
  })

  it.each([
    ['moves to another window', { windowId: 3 }],
    ['joins a new Split View', { splitViewId: 39 }],
  ])('keeps partial progress when a pending tab %s', async (_, change) => {
    const pending = { id: 11, windowId: 1 }
    const query = browser.tabs.query as jest.Mock
    query.mockResolvedValueOnce([sourceTab, pending, destinationTab])
    query.mockResolvedValueOnce([movedTab, destinationTab])
    ;(moveTabs as jest.Mock).mockImplementation(
      async (_tabs, _windowId, _from, checkBeforeMove) => {
        await checkBeforeMove({ ...pending, ...change }, pending)
      },
    )

    expect(
      await createSelectedTabGroup({
        ...draft,
        tabs: [...draft.tabs, pending],
      }),
    ).toMatchObject({
      ok: false,
      error: 'Some selected tabs moved or closed. Select the tabs again.',
      movedCount: 1,
      draft: { tabs: [movedTab, destinationTab, pending] },
    })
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
