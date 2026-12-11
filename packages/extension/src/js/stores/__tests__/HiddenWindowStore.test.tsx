import HiddenWindowStore from 'stores/HiddenWindowStore'
import { browser } from 'libs'
import actions from 'libs/actions'
import { updateWindowVisibility } from 'background/windowVisibility'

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
  it('saves changed window IDs without resending the other windows', async () => {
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
        visibility: { 7: true },
      },
      {
        action: actions.updateWindowVisibility,
        visibility: { 8: true },
      },
      {
        action: actions.updateWindowVisibility,
        visibility: { 7: false },
      },
    ])
    expect(store.hiddenWindows[8]).toBe(true)
  })

  it('merges simultaneous edits and saves private visibility only in session storage', async () => {
    const local = {
      get: jest.fn().mockResolvedValue({ hiddenWindows: { 6: true } }),
      set: jest.fn().mockResolvedValue(undefined),
    }
    const session = {
      get: jest.fn().mockResolvedValue({ privateHiddenWindows: { 9: true } }),
      set: jest.fn().mockResolvedValue(undefined),
    }
    const visibilityBrowser = {
      storage: { local, session },
      windows: {
        getAll: async () => [
          { id: 6, incognito: false },
          { id: 7, incognito: false },
          { id: 8, incognito: true },
          { id: 9, incognito: true },
        ],
      },
    }

    await Promise.all([
      updateWindowVisibility(visibilityBrowser, { 7: true }),
      updateWindowVisibility(visibilityBrowser, { 8: true }),
    ])

    expect(local.set).toHaveBeenCalledWith({
      hiddenWindows: { 6: true, 7: true },
    })
    expect(local.set).toHaveBeenCalledTimes(1)
    expect(session.set).toHaveBeenCalledWith({
      privateHiddenWindows: { 8: true, 9: true },
    })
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
