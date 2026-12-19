import Store from 'stores'
import TabGroupStore from 'stores/TabGroupStore'
import Window from 'stores/Window'

function createGroupedWindow(collapsed = true, groupIds = [7]) {
  const store = new Store()
  store.tabGroupStore ??= new TabGroupStore(store)
  store.tabGroupStore.hasTabGroupsApi = () => true
  store.tabGroupStore.tabGroupMap.set(7, {
    id: 7,
    windowId: 1,
    color: 'blue',
    collapsed,
  })
  const win = new Window(
    {
      id: 1,
      tabs: groupIds.map((groupId, index) => ({
        id: 11 + index,
        index,
        windowId: 1,
        groupId,
      })),
    },
    store,
  )
  store.windowStore.windows = [win]
  return { store, win }
}

it.each([false, true])(
  'keeps a partially closed group focused and skips all its removed members (collapsed=%s)',
  (collapsed) => {
    const { store, win } = createGroupedWindow(collapsed, [7, 7, -1])
    const group = win.getGroupRow(7)
    const [first, second, survivor] = win.tabs
    store.focusStore.focus(group, { moveDomFocus: false })

    store.prepareFocusForRemovedTabs([first])
    expect(store.focusStore.focusedItem).toBe(group)
    store.prepareFocusForRemovedTabs([first, second])
    expect(store.focusStore.focusedItem).toBe(survivor)
  },
)

it('skips removed rows when finding the nearest survivor in another column', () => {
  const { store, win } = createGroupedWindow(false)
  const other = new Window(
    { id: 2, tabs: [21, 22].map((id, index) => ({ id, index, windowId: 2 })) },
    store,
  )
  store.windowStore.windows = [win, other]
  store.windowStore.columnCount = 2
  store.windowStore.columnLayout = [[1], [2]]
  store.focusStore.focus(win.getGroupRow(7), { moveDomFocus: false })

  store.prepareFocusForRemovedTabs([win.tabs[0], other.tabs[0]])
  expect(store.focusStore.focusedItem).toBe(other.tabs[1])
})

it('clears focus when a palette closes a search result inside a collapsed group', () => {
  const { store, win } = createGroupedWindow()
  const tab = win.tabs[0]
  store.tabStore.select(tab)
  store.focusStore.focus(tab, { surface: 'search', moveDomFocus: false })
  store.searchStore.resultFocusController = {
    hasFocus: () => false,
    focusTab: () => false,
  }
  expect(store.focusStore.focusedTab).toBe(tab)
  expect(win.focusableRows).toEqual([win.getGroupRow(7)])
  store.windowStore.onRemoved(tab.id, { windowId: 1, isWindowClosing: false })
  expect(store.focusStore.focusedTabId).toBeNull()
  expect(store.tabStore.selection.has(tab.id)).toBe(false)
  expect(win.tabs).toHaveLength(0)
})

it('keeps the search caret when a group header would receive deferred focus', async () => {
  const { store, win } = createGroupedWindow()
  const group = win.getGroupRow(7)
  const node = document.createElement('div')
  node.tabIndex = -1
  const input = document.createElement('input')
  document.body.append(node, input)
  try {
    group.setNodeRef({ current: node })
    store.focusStore.focus(group, { moveDomFocus: false })
    store.restoreDomFocusAfterRemoval({ item: group, previousRow: null })
    input.focus()
    store.searchStore.startType()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(input).toHaveFocus()
    expect(group.shouldMoveDomFocus).toBe(false)
  } finally {
    input.remove()
    node.remove()
  }
})

it.each(['row', 'input before removal', 'input after removal'])(
  'preserves keyboard focus ownership on browser removal with focus on %s',
  async (focusOwner) => {
    const store = new Store()
    const win = new Window(
      { id: 1, tabs: [11, 12].map((id) => ({ id, windowId: 1 })) },
      store,
    )
    store.windowStore.windows = [win]
    const [closing, next] = win.tabs
    const row = document.createElement('div')
    const nextRow = document.createElement('div')
    row.tabIndex = nextRow.tabIndex = -1
    const input = document.createElement('input')
    document.body.append(row, nextRow, input)
    try {
      closing.setNodeRef({ current: row })
      next.setNodeRef({ current: nextRow })
      store.focusStore.focus(closing)
      if (focusOwner === 'input before removal') input.focus()
      store.windowStore.onRemoved(closing.id, {
        windowId: win.id,
        isWindowClosing: false,
      })
      row.remove()
      if (focusOwner === 'input after removal') input.focus()
      await new Promise((resolve) => requestAnimationFrame(resolve))

      expect(store.focusStore.focusedTab).toBe(next)
      expect(focusOwner === 'row' ? nextRow : input).toHaveFocus()
    } finally {
      row.remove()
      nextRow.remove()
      input.remove()
    }
  },
)
