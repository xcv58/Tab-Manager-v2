import FocusStore from 'stores/FocusStore'
import Tab from 'stores/Tab'
import TabGroupRow from 'stores/TabGroupRow'
import Window from 'stores/Window'
import WindowStore from 'stores/WindowStore'

describe('FocusStore', () => {
  it('retains an explicit search-result target without expanding its collapsed group', () => {
    const store = createStore(true)
    const win = new Window(
      { id: 1, tabs: [{ id: 1, windowId: 1, groupId: 100 }] },
      store,
    )
    store.windowStore.windows = [win]
    store.windowStore.tabs = win.tabs
    const tab = win.tabs[0]
    expect(tab.isVisible).toBe(false)

    store.focusStore.focus(tab, {
      surface: 'search',
      reveal: false,
      moveDomFocus: false,
    })
    store.focusStore.reconcileFocusedItem()
    expect(store.focusStore.focusedTab).toBe(tab)
    expect(store.focusStore.focusedWindow).toBe(win)
    expect(store.tabGroupStore.getTabGroup(100).collapsed).toBe(true)

    store.focusStore.focus(tab, { moveDomFocus: false })
    expect(store.focusStore.focusedTab).toBe(tab)
    store.focusStore.focus(tab, { surface: 'list', moveDomFocus: false })
    expect(store.focusStore.focusedTab).toBeNull()
    store.focusStore.focus(tab, { surface: 'search', moveDomFocus: false })
    tab.removing = true
    store.focusStore.reconcileFocusedItem()
    expect(store.focusStore.focusedTabId).toBeNull()
  })
  const createStore = (collapsed = true) => {
    const store: any = {
      arrangeStore: {
        getTabsForDomain: () => [],
      },
      hiddenWindowStore: {
        hiddenWindows: {},
      },
      hoverStore: {
        hoveredTabId: null,
      },
      searchStore: {
        _query: '',
        matchedSet: new Set([1, 2, 3]),
      },
      tabGroupStore: {
        getTabGroup: (groupId: number) =>
          groupId === 100
            ? {
                id: 100,
                collapsed,
                color: 'blue',
                title: 'Collapsed',
                windowId: 1,
              }
            : null,
        getTabsForGroup: (groupId: number) =>
          store.windowStore.tabs.filter((tab) => tab.groupId === groupId),
        getRowsForWindow: (win) => {
          const rows = []
          const seenGroupIds = new Set<number>()
          win.tabs.forEach((tab) => {
            if (tab.groupId === -1) {
              rows.push({
                kind: 'tab',
                tabId: tab.id,
                windowId: tab.windowId,
                groupId: tab.groupId,
                hiddenByCollapse: false,
              })
              return
            }
            if (seenGroupIds.has(tab.groupId)) {
              if (!collapsed) {
                rows.push({
                  kind: 'tab',
                  tabId: tab.id,
                  windowId: tab.windowId,
                  groupId: tab.groupId,
                  hiddenByCollapse: false,
                })
              }
              return
            }
            seenGroupIds.add(tab.groupId)
            const groupTabs = win.tabs.filter(
              (candidate) => candidate.groupId === tab.groupId,
            )
            rows.push({
              kind: 'group',
              groupId: tab.groupId,
              windowId: tab.windowId,
              title: 'Collapsed',
              color: 'blue',
              collapsed,
              tabIds: groupTabs.map((groupTab) => groupTab.id),
              matchedCount: groupTabs.length,
            })
            if (!collapsed) {
              rows.push({
                kind: 'tab',
                tabId: tab.id,
                windowId: tab.windowId,
                groupId: tab.groupId,
                hiddenByCollapse: false,
              })
            }
          })
          return rows
        },
        hasTabGroupsApi: () => true,
        isNoGroupId: (groupId: number) => groupId === -1,
        toggleSelectGroup: (groupId: number) => {
          const tabs = store.windowStore.tabs.filter(
            (tab) => tab.groupId === groupId,
          )
          const allSelected = tabs.every((tab) =>
            store.tabStore.selection.has(tab.id),
          )
          if (allSelected) {
            tabs.forEach((tab) => store.tabStore.selection.delete(tab.id))
            return
          }
          tabs.forEach((tab) => store.tabStore.selection.set(tab.id, tab))
        },
      },
      tabStore: {
        isTabSelected: ({ id }: { id: number }) =>
          store.tabStore.selection.has(id),
        selectAll: (tabs) => {
          tabs.forEach((tab) => store.tabStore.selection.set(tab.id, tab))
        },
        unselectAll: (tabs) => {
          if (!tabs) {
            store.tabStore.selection.clear()
            return
          }
          tabs.forEach((tab) => store.tabStore.selection.delete(tab.id))
        },
        selection: new Map(),
      },
      userStore: {
        ignoreHash: false,
        showUnmatchedTab: true,
      },
      windowStore: {
        initialLoading: false,
        lastFocusedWindowId: 1,
        rowHeight: 40,
        columnWidthPx: 320,
        width: 320,
        height: 160,
        scrollTop: 0,
        scrollLeft: 0,
        tabs: [],
        windows: [],
        get visibleWindows() {
          return this.windows.filter((win) => win.visibleLength > 0)
        },
        get windowsByColumn() {
          return [this.visibleWindows]
        },
        updateScroll(scrollTop: number, scrollLeft: number) {
          this.scrollTop = scrollTop
          this.scrollLeft = scrollLeft
        },
        getItemLayout(item) {
          let win = null
          let rowIndex = -1
          if (item instanceof Window) {
            win = item
          } else if (item instanceof Tab) {
            win = item.win
            rowIndex = win.rows.findIndex(
              (row) => row.kind === 'tab' && row.tabId === item.id,
            )
          } else if (item instanceof TabGroupRow) {
            win = this.windows.find(
              (candidate) => candidate.id === item.windowId,
            )
            rowIndex =
              win?.rows.findIndex(
                (row) => row.kind === 'group' && row.groupId === item.groupId,
              ) ?? -1
          }
          if (!win) {
            return null
          }
          let windowTop = 0
          for (const candidate of this.visibleWindows) {
            if (candidate.id === win.id) {
              break
            }
            windowTop += candidate.visibleLength * this.rowHeight
          }
          const top =
            rowIndex === -1
              ? windowTop
              : windowTop + this.rowHeight * (rowIndex + 1)
          return {
            columnIndex: 0,
            left: 0,
            right: this.columnWidthPx,
            top,
            bottom: top + this.rowHeight,
            windowId: win.id,
          }
        },
      },
    }
    store.focusStore = new FocusStore(store)
    return store
  }

  it('falls back to the visible group row when the active tab is hidden in a collapsed group', () => {
    const store = createStore(true)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: true,
            groupId: 100,
            index: 0,
            title: 'Hidden active tab',
            url: 'https://example.com/hidden',
            windowId: 1,
          },
          {
            id: 2,
            active: false,
            groupId: -1,
            index: 1,
            title: 'Visible tab',
            url: 'https://example.com/visible',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]
    store.windowStore.lastFocusedWindow = win

    store.focusStore.setDefaultFocusedTab()

    expect(store.focusStore.focusedGroupId).toBe(100)
    expect(store.focusStore.focusedTabId).toBeNull()
  })

  it('does not auto-jump when the active tab is hidden and fallback is disabled', () => {
    const store = createStore(true)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: true,
            groupId: 100,
            index: 0,
            title: 'Hidden active tab',
            url: 'https://example.com/hidden',
            windowId: 1,
          },
          {
            id: 2,
            active: false,
            groupId: -1,
            index: 1,
            title: 'Visible tab',
            url: 'https://example.com/visible',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]
    store.windowStore.lastFocusedWindow = win

    store.focusStore.setDefaultFocusedTabWithOptions({
      reveal: true,
      fallbackWhenActiveHidden: false,
    })

    expect(store.focusStore.focusedGroupId).toBeNull()
    expect(store.focusStore.focusedTabId).toBeNull()
    expect(store.focusStore.focusedWindowId).toBeNull()
  })

  it('moves focus through visible group rows with vertical navigation', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: 100,
            index: 0,
            title: 'Grouped A',
            url: 'https://example.com/a',
            windowId: 1,
          },
          {
            id: 2,
            active: false,
            groupId: 100,
            index: 1,
            title: 'Grouped B',
            url: 'https://example.com/b',
            windowId: 1,
          },
          {
            id: 3,
            active: false,
            groupId: -1,
            index: 2,
            title: 'Ungrouped',
            url: 'https://example.com/c',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]
    store.focusStore.setContainerRef({
      current: {
        scrollTop: 0,
        scrollLeft: 0,
        clientHeight: 160,
        clientWidth: 320,
      },
    })
    const groupRow = win.getGroupRow(100)

    store.focusStore.focus(groupRow)
    store.focusStore.down()
    expect(store.focusStore.focusedTabId).toBe(1)

    store.focusStore.up()
    expect(store.focusStore.focusedGroupId).toBe(100)
  })

  it('keeps the first equally close row and remembers the source height when moving back across columns', () => {
    const store = createStore(true)
    const windows = new WindowStore(store)
    store.windowStore = windows
    const makeWindow = (id: number, tabIds: number[], groupId = -1) =>
      new Window(
        {
          id,
          tabs: tabIds.map((tabId, index) => ({
            id: tabId,
            index,
            groupId,
            windowId: id,
          })),
        },
        store,
      )
    const source = makeWindow(1, [1, 2, 3])
    const groupWindow = makeWindow(2, [4], 100)
    const collapsedWindow = makeWindow(3, [5])
    store.hiddenWindowStore.hiddenWindows[3] = true
    windows.windows = [source, groupWindow, collapsedWindow]
    windows.columnCount = 2
    windows.columnLayout = [[1], [2, 3]]

    // The source's second tab is halfway between the group header and window title.
    store.focusStore.focus(source.tabs[1], { moveDomFocus: false })
    store.focusStore.right()
    expect(store.focusStore.focusedItem).toBe(groupWindow.getGroupRow(100))
    store.focusStore.right()
    expect(store.focusStore.focusedItem).toBe(source.tabs[1])

    store.focusStore.focus(source.tabs[2], { moveDomFocus: false })
    store.focusStore.left()
    expect(store.focusStore.focusedItem).toBe(collapsedWindow)
  })

  it('keeps the window title visible when jumping to its first row', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: -1,
            index: 0,
            title: 'First',
            url: 'https://example.com/first',
            windowId: 1,
          },
          {
            id: 2,
            active: false,
            groupId: -1,
            index: 1,
            title: 'Second',
            url: 'https://example.com/second',
            windowId: 1,
          },
          {
            id: 3,
            active: false,
            groupId: -1,
            index: 2,
            title: 'Third',
            url: 'https://example.com/third',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]
    const container = document.createElement('div')
    Object.defineProperties(container, {
      clientHeight: { configurable: true, value: 160 },
      clientWidth: { configurable: true, value: 320 },
    })
    container.scrollTop = 40
    store.focusStore.setContainerRef({ current: container })
    store.focusStore.focus(win.tabs[2])

    store.focusStore.firstTab()

    expect(store.focusStore.focusedTabId).toBe(1)
    expect(container.scrollTop).toBe(0)

    container.scrollTop = 40
    store.focusStore.focus(win.tabs[0], {
      origin: 'search',
      reveal: true,
    })

    expect(container.scrollTop).toBe(40)
  })

  it('skips collapsed rows from hidden windows during keyboard navigation', () => {
    const store = createStore(false)
    store.hiddenWindowStore.hiddenWindows[1] = true

    const hiddenWin = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: -1,
            index: 0,
            title: 'Hidden tab',
            url: 'https://example.com/hidden',
            windowId: 1,
          },
        ],
      },
      store,
    )
    const visibleWin = new Window(
      {
        id: 2,
        tabs: [
          {
            id: 2,
            active: false,
            groupId: -1,
            index: 0,
            title: 'Visible tab',
            url: 'https://example.com/visible',
            windowId: 2,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = [...hiddenWin.tabs, ...visibleWin.tabs]
    store.windowStore.windows = [hiddenWin, visibleWin]
    store.focusStore.setContainerRef({
      current: {
        scrollTop: 0,
        scrollLeft: 0,
        clientHeight: 160,
        clientWidth: 320,
      },
    })

    store.focusStore.focus(hiddenWin)
    store.focusStore.down()

    expect(store.focusStore.focusedWindowId).toBeNull()
    expect(store.focusStore.focusedTabId).toBe(2)
  })

  it('only keeps focus state on the current item and carries reveal requests', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: 100,
            index: 0,
            title: 'Grouped A',
            url: 'https://example.com/a',
            windowId: 1,
          },
          {
            id: 2,
            active: false,
            groupId: -1,
            index: 1,
            title: 'Ungrouped',
            url: 'https://example.com/b',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]

    const groupRow = win.getGroupRow(100)
    store.focusStore.focus(groupRow)
    expect(groupRow.isFocused).toBe(true)
    expect(groupRow.shouldRevealOnFocus).toBe(false)

    store.focusStore.focus(win.tabs[1], {
      origin: 'keyboard',
      reveal: true,
    })
    expect(groupRow.isFocused).toBe(false)
    expect(win.tabs[1].isFocused).toBe(true)
    expect(win.tabs[1].focusOrigin).toBe('keyboard')
    expect(win.tabs[1].shouldRevealOnFocus).toBe(true)
    expect(win.tabs[1].focusRequestId).toBe(1)
  })

  it('lets tab activation carry search-origin reveal requests', () => {
    const store = createStore(false)
    store.tabStore.activate = jest.fn()
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: -1,
            index: 0,
            title: 'Alpha',
            url: 'https://example.com/a',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]

    win.tabs[0].activate({ origin: 'search', reveal: true })

    expect(store.tabStore.activate).toHaveBeenCalledWith(win.tabs[0])
    expect(store.focusStore.focusedTabId).toBe(1)
    expect(win.tabs[0].focusOrigin).toBe('search')
    expect(win.tabs[0].shouldRevealOnFocus).toBe(true)
  })

  it('allows callers to keep native DOM focus while updating logical focus', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: -1,
            index: 0,
            title: 'Alpha',
            url: 'https://example.com/a',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]

    const focused = store.focusStore.focus(win.tabs[0], {
      origin: 'keyboard',
      reveal: false,
      moveDomFocus: false,
    })

    expect(focused).toBe(true)
    expect(store.focusStore.focusedTabId).toBe(1)
    expect(win.tabs[0].shouldMoveDomFocus).toBe(false)
    expect(win.tabs[0].shouldRevealOnFocus).toBe(false)
  })

  it('returns whether native DOM focus moved to the requested item', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: true,
            groupId: -1,
            index: 0,
            title: 'Alpha',
            url: 'https://example.com/a',
            windowId: 1,
          },
        ],
      },
      store,
    )
    const tabNode = document.createElement('div')
    tabNode.tabIndex = 0
    document.body.appendChild(tabNode)
    win.tabs[0].setNodeRef({ current: tabNode })

    const focused = store.focusStore.focus(win.tabs[0], {
      origin: 'keyboard',
    })

    expect(focused).toBe(true)
    expect(document.activeElement).toBe(tabNode)
    tabNode.remove()
  })

  it('returns false when the requested item cannot receive native focus', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: true,
            groupId: -1,
            index: 0,
            title: 'Alpha',
            url: 'https://example.com/a',
            windowId: 1,
          },
        ],
      },
      store,
    )

    expect(store.focusStore.focus(win.tabs[0], { origin: 'keyboard' })).toBe(
      false,
    )
  })

  it('lets group activation carry mouse-origin focus', () => {
    const store = createStore(false)
    store.tabGroupStore.toggleCollapsed = jest.fn()
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: 100,
            index: 0,
            title: 'Alpha',
            url: 'https://example.com/a',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]
    const groupRow = win.getGroupRow(100)

    groupRow.activate({ origin: 'mouse', reveal: false })

    expect(store.tabGroupStore.toggleCollapsed).toHaveBeenCalledWith(100)
    expect(store.focusStore.focusedGroupId).toBe(100)
    expect(groupRow.focusOrigin).toBe('mouse')
    expect(groupRow.shouldRevealOnFocus).toBe(false)
  })

  it('selects the whole group for group-focused x and shift+x behavior', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: 100,
            index: 0,
            title: 'Grouped A',
            url: 'https://example.com/a',
            windowId: 1,
          },
          {
            id: 2,
            active: false,
            groupId: 100,
            index: 1,
            title: 'Grouped B',
            url: 'https://example.com/b',
            windowId: 1,
          },
          {
            id: 3,
            active: false,
            groupId: -1,
            index: 2,
            title: 'Ungrouped',
            url: 'https://example.com/c',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]
    const groupRow = win.getGroupRow(100)

    store.focusStore.focus(groupRow)
    store.focusStore.select()
    expect(Array.from(store.tabStore.selection.keys())).toEqual([1, 2])

    store.tabStore.selection.clear()
    store.focusStore.selectWindow()
    expect(Array.from(store.tabStore.selection.keys())).toEqual([1, 2])
  })

  it('selects the whole group for shift+x when a grouped tab is focused', () => {
    const store = createStore(false)
    const win = new Window(
      {
        id: 1,
        tabs: [
          {
            id: 1,
            active: false,
            groupId: 100,
            index: 0,
            title: 'Grouped A',
            url: 'https://example.com/a',
            windowId: 1,
          },
          {
            id: 2,
            active: false,
            groupId: 100,
            index: 1,
            title: 'Grouped B',
            url: 'https://example.com/b',
            windowId: 1,
          },
          {
            id: 3,
            active: false,
            groupId: -1,
            index: 2,
            title: 'Ungrouped',
            url: 'https://example.com/c',
            windowId: 1,
          },
        ],
      },
      store,
    )
    store.windowStore.tabs = win.tabs
    store.windowStore.windows = [win]

    store.focusStore.focus(win.tabs[0])
    store.focusStore.selectWindow()
    expect(Array.from(store.tabStore.selection.keys())).toEqual([1, 2])
  })
})
