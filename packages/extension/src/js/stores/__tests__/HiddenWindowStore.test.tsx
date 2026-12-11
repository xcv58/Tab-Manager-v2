import HiddenWindowStore from 'stores/HiddenWindowStore'
import { browser } from 'libs'
import actions from 'libs/actions'

jest.mock('libs', () => ({
  browser: {
    runtime: { sendMessage: jest.fn(() => Promise.resolve()) },
    storage: {
      local: {
        get: jest.fn(() => Promise.resolve({ hiddenWindows: {} })),
      },
    },
  },
}))

describe('HiddenWindowStore', () => {
  it('persists a plain snapshot only when a removed tab reveals a collapsed window', async () => {
    const store = new HiddenWindowStore({
      windowStore: { windows: [{ id: 7 }, { id: 8, incognito: true }] },
    } as any)
    await Promise.resolve()
    const save = browser.runtime.sendMessage as jest.Mock
    save.mockClear()
    store.hideWindow(7)
    store.hideWindow(8)
    store.showWindow(7)
    store.showWindow(7)
    expect(save.mock.calls.map(([message]) => message)).toEqual([
      {
        action: actions.updateWindowVisibility,
        visibility: { hiddenWindows: { 7: true }, privateHiddenWindows: {} },
      },
      {
        action: actions.updateWindowVisibility,
        visibility: {
          hiddenWindows: { 7: true },
          privateHiddenWindows: { 8: true },
        },
      },
      {
        action: actions.updateWindowVisibility,
        visibility: {
          hiddenWindows: { 7: false },
          privateHiddenWindows: { 8: true },
        },
      },
    ])
    expect(store.hiddenWindows[8]).toBe(true)
  })

  it('should mark layout dirty on toggleHideForAllWindows', () => {
    const markLayoutDirtyIfNeeded = jest.fn()
    const store = new HiddenWindowStore({
      windowStore: {
        markLayoutDirtyIfNeeded,
        windows: [{ id: 1 }, { id: 2 }],
      },
    } as any)

    store.toggleHideForAllWindows()

    expect(markLayoutDirtyIfNeeded).toHaveBeenCalledWith('window-toggle')
  })

  it('should mark layout dirty on updateHideForAllWindows', () => {
    const markLayoutDirtyIfNeeded = jest.fn()
    const store = new HiddenWindowStore({
      windowStore: {
        markLayoutDirtyIfNeeded,
        windows: [{ id: 1 }, { id: 2 }],
      },
    } as any)

    store.updateHideForAllWindows(true)
    store.updateHideForAllWindows(false)

    expect(markLayoutDirtyIfNeeded).toHaveBeenCalledTimes(2)
    expect(markLayoutDirtyIfNeeded).toHaveBeenNthCalledWith(1, 'window-toggle')
    expect(markLayoutDirtyIfNeeded).toHaveBeenNthCalledWith(2, 'window-toggle')
  })
})
