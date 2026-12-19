import { createDemoWindow, createSampleTab } from 'demo/fixtures'
import { IndexedWorkspace } from 'stores/IndexedWorkspace'

function setup() {
  const first = { ...createSampleTab(11, 1, 0), groupId: 7 }
  const second = { ...createSampleTab(12, 1, 1), groupId: 7 }
  const other = createSampleTab(21, 2, 0)
  const windows = [
    createDemoWindow(1, [first, second]),
    createDemoWindow(2, [other]),
  ]
  const workspace = new IndexedWorkspace()
  expect(workspace.beginRead()(windows)).toBe(true)
  return { workspace, windows, first, second, other }
}

it('keeps unchanged snapshots stable and publishes a complete activation once', () => {
  const { workspace, windows, first, second } = setup()
  const order = workspace.order(1)
  const before = workspace.tab(11)
  const read = jest.fn(() => [
    workspace.tab(11)?.active,
    workspace.tab(12)?.active,
  ])
  const changed = jest.fn()
  const unsubscribe = workspace.subscribeTab(11, read)
  workspace.subscribeTab(12, read)
  workspace.subscribeOrder(1, changed)
  workspace.beginRead()([
    createDemoWindow(1, [{ ...second }, { ...first }]),
    windows[1],
  ])
  expect(workspace.tab(11)).toBe(before)
  expect(read).not.toHaveBeenCalled()
  workspace.apply({ type: 'activate', windowId: 1, id: 12 })
  expect(read).toHaveBeenCalledTimes(1)
  expect(read).toHaveReturnedWith([false, true])
  unsubscribe()
  workspace.apply({
    type: 'update',
    tab: { ...first, title: 'Renamed', index: 8 },
  })
  expect(workspace.tab(11)).toMatchObject({
    title: 'Renamed',
    index: 0,
    active: false,
  })
  expect(read).toHaveBeenCalledTimes(1)
  expect(workspace.order(1)).toBe(order)
  expect(changed).not.toHaveBeenCalled()
})

it('updates ordered group membership only in the changed window', () => {
  const { workspace, second } = setup()
  const untouched = workspace.order(2)
  workspace.apply({ type: 'move', windowId: 1, id: 12, from: 1, to: 0 })
  expect(workspace.order(1)?.groups.get(7)).toEqual([12, 11])
  workspace.apply({ type: 'update', tab: { ...second, groupId: -1 } })
  expect(workspace.order(1)?.groups.get(7)).toEqual([11])
  workspace.apply({ type: 'remove', windowId: 1, id: 11 })
  expect(workspace.order(1)?.groups.has(7)).toBe(false)
  expect(workspace.order(2)).toBe(untouched)
})

it('rejects stale full reads and preserves unrelated in-flight window reads', () => {
  const { workspace, windows } = setup()
  const full = workspace.beginRead()
  workspace.apply({ type: 'remove', windowId: 1, id: 12 })
  expect(full(windows)).toBe(false)
  const refresh = workspace.beginRead(2)
  workspace.apply({ type: 'remove', windowId: 1, id: 11 })
  expect(refresh([windows[1]])).toBe(true)
  expect(workspace.tab(12)).toBeUndefined()
  expect(workspace.order(1)?.ids).toEqual([])
})

it('keeps a late attach from restoring a closed tab and ignores stale source events', () => {
  const { workspace, second } = setup()
  const incoming = { ...second, windowId: 2, groupId: -1 }
  workspace.apply({ type: 'detach', id: 12, windowId: 1 })
  const delayed = workspace.beginAttach(2, 12, 1)
  workspace.apply({ type: 'remove', id: 12, windowId: 2 })
  expect(delayed(incoming)).toBe(false)
  expect(workspace.tab(12)).toBeUndefined()
  workspace.apply({ type: 'create', tab: incoming })
  expect(
    workspace.apply({ type: 'update', tab: { ...second, title: 'Stale' } }),
  ).toBe(false)
  expect(workspace.tab(12)).toMatchObject({ windowId: 2, title: second.title })
})

it('requires both owners for a transfer and validates privacy before publishing', () => {
  const { workspace, first, second, other } = setup()
  const incoming = { ...second, windowId: 2, groupId: -1 }
  const destination = createDemoWindow(2, [other, incoming])
  expect(workspace.beginRead(2)([destination])).toBe(false)
  const source = createDemoWindow(1, [first])
  expect(
    workspace.beginRead()([source, { ...destination, incognito: true }]),
  ).toBe(false)
  expect(workspace.order(1)?.ids).toEqual([11, 12])
  expect(workspace.beginRead()([source, destination])).toBe(true)
  expect(workspace.order(1)?.ids).toEqual([11])
  expect(workspace.order(2)?.ids).toEqual([21, 12])
  expect(workspace.tab(12)?.windowId).toBe(2)
})

it('preserves Safari gaps and rejects moves through unknown slots', () => {
  const workspace = new IndexedWorkspace({ sparse: true })
  const a = createSampleTab(1, 1, 1)
  const b = createSampleTab(2, 1, 4)
  workspace.beginRead()([createDemoWindow(1, [a, b])])
  expect(
    workspace.apply({ type: 'move', id: 1, windowId: 1, from: 1, to: 0 }),
  ).toBe(false)
  workspace.apply({ type: 'create', tab: createSampleTab(3, 1, 2) })
  expect(workspace.order(1)?.ids).toEqual([1, 3, 2])
  expect(workspace.tab(2)?.index).toBe(5)
  workspace.apply({ type: 'remove', windowId: 1, id: 1 })
  expect(workspace.tab(2)?.index).toBe(4)
})
