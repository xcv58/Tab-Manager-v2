import Store from 'stores'
import Window from 'stores/Window'

function createGroupedWindow() {
  const store = new Store()
  store.tabGroupStore = {
    isNoGroupId: (id: number) => id === -1,
    getTabGroup: () => ({ collapsed: true }),
    hasTabGroupsApi: () => true,
    getRowsForWindow: () => [{ kind: 'group', groupId: 7 }],
  }
  const win = new Window(
    { id: 1, tabs: [{ id: 11, windowId: 1, groupId: 7 }] },
    store,
  )
  store.windowStore.windows = [win]
  return { store, win }
}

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
  expect(win.focusableRows).not.toContain(tab)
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
    store.restoreDomFocusAfterRemoval(group)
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
