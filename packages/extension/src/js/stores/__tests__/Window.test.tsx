import Window from 'stores/Window'
import { observable } from 'mobx'

jest.mock('libs', () => {
  const actual = jest.requireActual('libs')
  return {
    ...actual,
    browser: {
      ...actual.browser,
      windows: {
        remove: jest.fn(),
        update: jest.fn(),
      },
      tabs: {
        get: jest.fn(),
      },
    },
  }
})

const createStore = () =>
  ({
    windowStore: {
      initialLoading: false,
      lastFocusedWindowId: 99,
    },
    hiddenWindowStore: {
      hiddenWindows: {},
    },
    tabStore: {
      selection: new Map(),
      selectAll: jest.fn(),
      unselectAll: jest.fn(),
    },
    userStore: observable({
      showUnmatchedTab: true,
      highlightActiveTabsInAllWindows: false,
    }),
    searchStore: {
      matchedSet: new Set([1, 2, 3, 4]),
      _query: '',
    },
    hoverStore: {
      hover: jest.fn(),
      unhover: jest.fn(),
    },
    tabGroupStore: {
      hasTabGroupsApi: () => false,
    },
  }) as any

describe('Window', () => {
  it('updates surviving browser positions after removing multiple tabs', () => {
    const win = new Window(
      {
        id: 1,
        tabs: [11, 12, 13, 14].map((id, index) => ({
          id,
          index,
          windowId: 1,
          url: 'about:blank',
        })),
      },
      createStore(),
    )
    const ids = new Set([11, 13, 99])
    win.removeTabs(ids)
    expect(win.tabs.map(({ id, index }) => [id, index])).toEqual([
      [12, 0],
      [14, 1],
    ])
    expect([...ids]).toEqual([99])
    const survivors = win.tabs
    const acknowledged = new Set([11])
    const checkMembership = jest.spyOn(acknowledged, 'has')
    expect(win.removeTabs(acknowledged)).toBe(false)
    expect(checkMembership).not.toHaveBeenCalled()
    expect([...acknowledged]).toEqual([11])
    expect(win.tabs).toBe(survivors)
    expect(win.getTabById(11)).toBeNull()
    expect(win.getTabById(12)).toBe(survivors[0])
  })

  it('reorders a moved tab and updates affected indices', () => {
    const win = new Window(
      {
        id: 1,
        tabs: [
          { id: 1, index: 0, windowId: 1, title: 'A', url: 'https://a.test' },
          { id: 2, index: 1, windowId: 1, title: 'B', url: 'https://b.test' },
          { id: 3, index: 2, windowId: 1, title: 'C', url: 'https://c.test' },
          { id: 4, index: 3, windowId: 1, title: 'D', url: 'https://d.test' },
        ],
      },
      createStore(),
    )

    const result = win.onMoved(1, {
      fromIndex: 0,
      toIndex: 2,
    })

    expect(result).toBe(true)
    expect(win.tabs.map((tab) => tab.id)).toEqual([2, 3, 1, 4])
    expect(win.tabs.map((tab) => tab.index)).toEqual([0, 1, 2, 3])
  })

  it('highlights active tabs outside the last-focused window when enabled', () => {
    const store = createStore()
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: true,
            index: 0,
            windowId: 1,
            title: 'Discarded Window',
            url: 'https://example.test',
          },
        ],
      },
      store,
    )

    expect(win.tabs[0].shouldHighlight).toBe(false)

    store.userStore.highlightActiveTabsInAllWindows = true

    expect(win.tabs[0].shouldHighlight).toBe(true)
  })
})
