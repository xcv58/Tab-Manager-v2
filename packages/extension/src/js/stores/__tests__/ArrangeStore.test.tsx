import ArrangeStore from 'stores/ArrangeStore'
import { browser, getDomain, moveTabs } from 'libs'

jest.mock('libs', () => {
  const actual = jest.requireActual('libs')
  return {
    ...actual,
    browser: { windows: { get: jest.fn(), getAll: jest.fn() } },
    getDomain: jest.fn(actual.getDomain),
    moveTabs: jest.fn(),
  }
})

describe('ArrangeStore', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('domainTabsMap should skip grouped tabs', () => {
    const arrangeStore = new ArrangeStore({
      windowStore: {
        tabs: [
          {
            id: 1,
            domain: 'https://a.com',
            groupId: -1,
          },
          {
            id: 2,
            domain: 'https://a.com',
            groupId: 999,
          },
          {
            id: 3,
            domain: 'https://b.com',
            groupId: -1,
          },
        ],
      },
    } as any)

    expect(Object.keys(arrangeStore.domainTabsMap).sort()).toEqual([
      'https://a.com',
      'https://b.com',
    ])
    expect(
      arrangeStore.domainTabsMap['https://a.com'].map((x) => x.id),
    ).toEqual([1])
  })

  it('prepares sort keys once and keeps pinned tabs, group boundaries and native tie order', async () => {
    const markLayoutDirtyIfNeeded = jest.fn()
    const store = new ArrangeStore({
      windowStore: { markLayoutDirtyIfNeeded },
    } as any)
    const tabs = [
      { id: 1, index: 0, url: 'https://z.test', pinned: true },
      { id: 2, index: 1, url: 'https://c.test' },
      { id: 3, index: 2, url: 'https://a.test' },
      { id: 4, index: 3, groupId: 7, url: 'https://b.test', title: 'B' },
      { id: 5, index: 4, groupId: 7, url: 'https://b.test', title: 'A' },
      { id: 6, index: 5, groupId: 7, url: 'https://b.test', title: 'A' },
    ].reverse()
    ;(browser.windows.get as jest.Mock).mockResolvedValueOnce({ id: 7, tabs })

    await store.sortTabs(7)

    expect(browser.windows.get).toHaveBeenCalledWith(7, { populate: true })
    expect(browser.windows.getAll).not.toHaveBeenCalled()
    expect(getDomain).toHaveBeenCalledTimes(tabs.length)
    expect(
      jest
        .mocked(moveTabs)
        .mock.calls.map(([block, id, start]) => [
          id,
          start,
          block.map((tab) => tab.id),
        ]),
    ).toEqual([
      [7, 0, [1, 3, 2]],
      [7, 3, [5, 6, 4]],
    ])
    expect(tabs.map((tab) => tab.id)).toEqual([6, 5, 4, 3, 2, 1])
    expect(markLayoutDirtyIfNeeded).toHaveBeenCalledWith('arrange-change')
  })

  it('sorts each populated window independently and skips unchanged blocks', async () => {
    const store = new ArrangeStore({
      windowStore: { markLayoutDirtyIfNeeded: jest.fn() },
    } as any)
    ;(browser.windows.getAll as jest.Mock).mockResolvedValueOnce([
      {
        id: 1,
        tabs: [
          { id: 11, index: 0 },
          { id: 12, index: 1, url: 'about:blank' },
        ],
      },
      {
        id: 2,
        incognito: true,
        tabs: [
          { id: 21, index: 0, url: 'https://z.test' },
          { id: 22, index: 1, url: 'https://a.test' },
        ],
      },
      { id: 3 },
    ])

    await store.sortTabs()

    expect(browser.windows.getAll).toHaveBeenCalledWith({ populate: true })
    expect(moveTabs).toHaveBeenCalledTimes(1)
    expect(moveTabs).toHaveBeenCalledWith(
      [
        expect.objectContaining({ id: 22 }),
        expect.objectContaining({ id: 21 }),
      ],
      2,
      0,
    )
  })

  it('sortInWindow should not reorder across group boundaries', async () => {
    const arrangeStore = new ArrangeStore({} as any)
    const win = {
      id: 1,
      tabs: [
        {
          id: 10,
          groupId: 100,
          pinned: false,
          domain: 'https://b.com',
          url: 'https://b.com',
          title: 'b',
          index: 1,
        },
        {
          id: 11,
          groupId: 100,
          pinned: false,
          domain: 'https://a.com',
          url: 'https://a.com',
          title: 'a',
          index: 2,
        },
        {
          id: 20,
          groupId: -1,
          pinned: false,
          domain: 'https://d.com',
          url: 'https://d.com',
          title: 'd',
          index: 3,
        },
        {
          id: 21,
          groupId: -1,
          pinned: false,
          domain: 'https://c.com',
          url: 'https://c.com',
          title: 'c',
          index: 4,
        },
      ],
    }

    await arrangeStore.sortInWindow([win as any])

    expect(moveTabs).toHaveBeenCalledTimes(2)
    expect((moveTabs as jest.Mock).mock.calls[0][0].map((x) => x.id)).toEqual([
      11, 10,
    ])
    expect((moveTabs as jest.Mock).mock.calls[1][0].map((x) => x.id)).toEqual([
      21, 20,
    ])
  })
})
