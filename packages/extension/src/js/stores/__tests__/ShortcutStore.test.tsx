import ShortcutStore from 'stores/ShortcutStore'
import DragStore from 'stores/DragStore'
import Mousetrap from 'mousetrap'

describe('selection palette keyboard isolation', () => {
  afterEach(() => {
    document.body.replaceChildren()
    jest.restoreAllMocks()
  })

  it.each(['ctrl+r', 'ctrl+u', 'ctrl+n', 'ctrl+shift+f', 'ctrl+,', 'ctrl+/'])(
    'allows %s from selection search',
    (combo) => {
      const shortcuts = new ShortcutStore({} as any)
      document.body.innerHTML = '<div data-selection-palette><input></div>'
      expect(
        shortcuts.stopCallback(
          new KeyboardEvent('keydown'),
          document.querySelector('input')!,
          combo,
        ),
      ).toBe(false)
    },
  )

  it.each(['r', 'p', 'd d', 'ctrl+c', 'ctrl+x', 'ctrl+v', 'escape'])(
    'keeps %s local to selection search',
    (combo) => {
      const shortcuts = new ShortcutStore({} as any)
      document.body.innerHTML = '<div data-selection-palette><input></div>'
      expect(
        shortcuts.stopCallback(
          new KeyboardEvent('keydown'),
          document.querySelector('input')!,
          combo,
        ),
      ).toBe(true)
    },
  )

  it.each([
    ['ctrl+r', 'reload-selection'],
    ['ctrl+u', 'invert-selection'],
  ])(
    'routes %s through the root command even in a destination or format step',
    (combo, id) => {
      const command = { id, run: jest.fn() }
      const actionStore = {
        getCommands: jest.fn(() => [command]),
        execute: jest.fn(),
      }
      const shortcuts = new ShortcutStore({ actionStore, userStore: {} } as any)
      const bind = jest
        .spyOn(Mousetrap, 'bind')
        .mockImplementation(() => Mousetrap)
      shortcuts.resume()
      const binding = bind.mock.calls.find(([keys]) =>
        (Array.isArray(keys) ? keys : [keys]).includes(combo),
      )!
      document.body.innerHTML = '<div data-selection-palette><input></div>'
      const event = new KeyboardEvent('keydown', { cancelable: true })
      Object.defineProperty(event, 'target', {
        value: document.querySelector('input'),
      })
      ;(binding[1] as (event: KeyboardEvent, combo: string) => void)(
        event,
        combo,
      )
      expect(event.defaultPrevented).toBe(true)
      expect(actionStore.getCommands).toHaveBeenCalledWith({
        includeSteps: false,
      })
      expect(actionStore.execute).toHaveBeenCalledWith(command)
    },
  )
})

describe('ShortcutStore tab details', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  const setup = (surface: 'search' | 'list') => {
    const openTooltip = jest.fn()
    const shortcuts = new ShortcutStore({
      focusStore: { focusedTab: { id: 7 }, focusedSurface: surface },
      userStore: { showTabTooltip: true },
      hoverStore: { openTooltip },
    } as any)
    const openDetails = shortcuts.shortcuts.find(
      ([key]) => key === 'alt+down',
    )[1]
    return { openTooltip, openDetails }
  }

  const mountAnchor = (surface: 'search' | 'list') => {
    const row = document.createElement('div')
    row.dataset.testid = `${surface === 'search' ? 'search-tab-row' : 'tab-row'}-7`
    const anchor = document.createElement('button')
    anchor.setAttribute('aria-haspopup', 'dialog')
    jest.spyOn(anchor, 'getClientRects').mockReturnValue([{}] as any)
    row.appendChild(anchor)
    document.body.appendChild(row)
  }

  it.each([
    ['search', 'search'],
    ['list', 'list'],
    ['search', 'list'],
    ['list', 'search'],
  ] as const)(
    'opens the mounted %s anchor when focus came from %s',
    (mounted, focused) => {
      const { openTooltip, openDetails } = setup(focused)
      mountAnchor(mounted)
      const event = new KeyboardEvent('keydown', { cancelable: true })
      openDetails(event)
      expect(openTooltip).toHaveBeenCalledWith(7, true, mounted)
      expect(event.defaultPrevented).toBe(true)
    },
  )

  it('prefers the focused surface when both anchors are mounted', () => {
    const { openTooltip, openDetails } = setup('list')
    mountAnchor('search')
    mountAnchor('list')
    openDetails(new KeyboardEvent('keydown'))
    expect(openTooltip).toHaveBeenCalledWith(7, true, 'list')
  })

  it('does not open details when neither anchor is mounted', () => {
    const { openTooltip, openDetails } = setup('search')
    openDetails(new KeyboardEvent('keydown'))
    expect(openTooltip).not.toHaveBeenCalled()
  })
})

describe('ShortcutStore.stopCallback', () => {
  it('blocks stale-tab shortcuts while letting the user sync again', () => {
    const windowStore = { hasStaleWindowSnapshot: true }
    const shortcuts = new ShortcutStore({ windowStore } as any)
    const event = new KeyboardEvent('keypress')
    const target = document.createElement('div') as any

    expect(shortcuts.stopCallback(event, target, 'd', 'd d')).toBe(true)
    expect(shortcuts.stopCallback(event, target, 'ctrl+r')).toBe(true)
    expect(shortcuts.stopCallback(event, target, 's')).toBe(false)

    windowStore.hasStaleWindowSnapshot = false
    expect(shortcuts.stopCallback(event, target, 'd', 'd d')).toBe(false)
    expect(shortcuts.stopCallback(event, target, 'ctrl+r')).toBe(false)
  })

  it.each(['p', 'r', 'x', 'd d', 'ctrl+r', 'alt+down'])(
    'blocks %s from a tab details control',
    (combo) => {
      const shortcuts = new ShortcutStore({} as any)
      const panel = document.createElement('div')
      panel.setAttribute('data-tab-details-panel', '')
      const copy = document.createElement('button')
      panel.appendChild(copy)
      expect(
        shortcuts.stopCallback(
          new KeyboardEvent('keypress'),
          copy as any,
          combo,
        ),
      ).toBe(true)
    },
  )
  it.each([
    'alt+shift+up',
    'alt+shift+down',
    'alt+shift+left',
    'alt+shift+right',
    'm g g',
    'm shift+g',
    'm shift+p',
    'm p',
  ])(
    'restricts %s to window cards and blocks editable/menu contexts',
    (combo) => {
      const shortcutStore = new ShortcutStore({} as any)
      const card = document.createElement('div')
      card.dataset.testid = 'window-card-7'
      const button = document.createElement('button')
      const event = new KeyboardEvent('keydown')

      expect(shortcutStore.stopCallback(event, button as any, combo)).toBe(true)
      card.appendChild(button)
      expect(shortcutStore.stopCallback(event, button as any, combo)).toBe(
        false,
      )

      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      card.appendChild(checkbox)
      expect(shortcutStore.stopCallback(event, checkbox, combo)).toBe(false)

      for (const tag of ['input', 'textarea', 'select']) {
        const editable = document.createElement(tag)
        card.appendChild(editable)
        expect(shortcutStore.stopCallback(event, editable as any, combo)).toBe(
          true,
        )
      }
      for (const attribute of ['contenteditable', 'role']) {
        const container = document.createElement('div')
        container.setAttribute(
          attribute,
          attribute === 'role' ? 'menu' : 'true',
        )
        container.appendChild(button)
        card.appendChild(container)
        expect(shortcutStore.stopCallback(event, button as any, combo)).toBe(
          true,
        )
      }
    },
  )

  it('rechecks a Vim sequence when focus enters a menu or editor between keys', () => {
    const shortcutStore = new ShortcutStore({} as any)
    const card = document.createElement('div')
    card.dataset.testid = 'window-card-7'
    const button = document.createElement('button')
    card.appendChild(button)
    const event = new KeyboardEvent('keypress', { key: 'g' })
    expect(shortcutStore.stopCallback(event, button as any, 'g', 'm g g')).toBe(
      false,
    )

    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    card.appendChild(menu)
    menu.appendChild(button)
    expect(shortcutStore.stopCallback(event, button as any, 'g', 'm g g')).toBe(
      true,
    )

    const editor = document.createElement('div')
    editor.setAttribute('contenteditable', 'true')
    card.appendChild(editor)
    editor.appendChild(button)
    expect(shortcutStore.stopCallback(event, button as any, 'g', 'm g g')).toBe(
      true,
    )
  })

  it.each(['settings', 'help'])(
    'blocks move shortcuts while %s is open',
    (dialog) => {
      const shortcutStore = new ShortcutStore({
        userStore: { dialogOpen: dialog === 'settings' },
      } as any)
      shortcutStore.dialogOpen = dialog === 'help'
      const card = document.createElement('div')
      card.dataset.testid = 'window-card-7'
      const button = document.createElement('button')
      card.appendChild(button)
      expect(
        shortcutStore.stopCallback(
          new KeyboardEvent('keydown'),
          button as any,
          'alt+shift+down',
        ),
      ).toBe(true)
      expect(
        shortcutStore.stopCallback(
          new KeyboardEvent('keypress'),
          button as any,
          'g',
          'm g g',
        ),
      ).toBe(true)
    },
  )

  it('suppresses global shortcuts while focus is inside a menu', () => {
    const shortcutStore = new ShortcutStore({} as any)
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    const menuItem = document.createElement('button')
    menuItem.setAttribute('role', 'menuitem')
    menu.appendChild(menuItem)
    document.body.appendChild(menu)

    expect(
      shortcutStore.stopCallback(
        new KeyboardEvent('keydown', { key: ' ' }),
        menuItem as any,
        'space',
      ),
    ).toBe(true)

    menu.remove()
  })

  it('still allows shortcuts from the focused tab content button', () => {
    const shortcutStore = new ShortcutStore({} as any)
    const tabButton = document.createElement('button')

    expect(
      shortcutStore.stopCallback(
        new KeyboardEvent('keydown', { key: ' ' }),
        tabButton as any,
        'space',
      ),
    ).toBe(false)
  })

  it('suppresses global shortcuts while the settings dialog is open', () => {
    const shortcutStore = new ShortcutStore({
      userStore: { dialogOpen: true },
    } as any)
    const settingsButton = document.createElement('button')

    expect(
      shortcutStore.stopCallback(
        new KeyboardEvent('keydown', { key: 'ArrowDown' }),
        settingsButton as any,
        'down',
      ),
    ).toBe(true)
    expect(
      shortcutStore.stopCallback(
        new KeyboardEvent('keydown', { key: 'Escape' }),
        settingsButton as any,
        'escape',
      ),
    ).toBe(false)
    expect(
      shortcutStore.stopCallback(
        new KeyboardEvent('keydown', { key: '?' }),
        settingsButton as any,
        '?',
      ),
    ).toBe(false)
  })
})

describe('ShortcutStore selected-tab moves', () => {
  const setup = () => {
    const source = { id: 1, incognito: false, groupId: -1 }
    const win = { id: 7, canDrop: true, incognito: false }
    const target = { id: 9, win, groupId: -1 }
    const store = {
      tabStore: { selection: new Map([[source.id, source]]) },
      focusStore: { focusedWindow: win, focusedTab: target },
    } as any
    const mocks = {
      moveSelectedTabsToWindowEdge: jest.fn().mockResolvedValue(undefined),
      drop: jest.fn().mockResolvedValue(undefined),
      showMoveHint: jest.fn(),
    }
    store.dragStore = new DragStore(store)
    // MobX wraps assigned functions; keep the original mocks for assertions.
    store.dragStore.moveSelectedTabsToWindowEdge =
      mocks.moveSelectedTabsToWindowEdge
    store.dragStore.drop = mocks.drop
    const shortcutStore = new ShortcutStore(store)
    shortcutStore.showMoveHint = mocks.showMoveHint
    return { shortcutStore, store, win, target, mocks }
  }

  it.each(['beginning', 'end'] as const)(
    'moves to the focused window %s',
    async (position) => {
      const { shortcutStore, mocks } = setup()
      await shortcutStore.moveSelectedTabs(position)
      expect(mocks.moveSelectedTabsToWindowEdge).toHaveBeenCalledWith(
        7,
        position,
      )
      expect(mocks.showMoveHint).not.toHaveBeenCalled()
    },
  )

  it.each(['beginning', 'end'] as const)(
    'shows the reason when a move to the window %s fails after validation',
    async (position) => {
      const { shortcutStore, mocks } = setup()
      const hint = 'The tabs in this group changed. Check your selection.'
      mocks.moveSelectedTabsToWindowEdge.mockResolvedValueOnce(hint)
      await shortcutStore.moveSelectedTabs(position)
      expect(mocks.showMoveHint).toHaveBeenCalledWith(hint)
    },
  )

  it.each(['before', 'after'] as const)(
    'moves %s the focused unselected tab',
    async (position) => {
      const { shortcutStore, target, mocks } = setup()
      await shortcutStore.moveSelectedTabs(position)
      expect(mocks.drop).toHaveBeenCalledWith(target, position === 'before')
      expect(mocks.showMoveHint).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['beginning', 'empty', 'Select tabs to move'],
    ['beginning', 'no-window', 'Focus a destination window or tab'],
    ['end', 'unsupported', 'Cannot move tabs to this window'],
    ['end', 'private', 'Cannot move tabs between regular and private windows'],
    ['before', 'no-tab', 'Focus a destination tab'],
    ['after', 'selected-target', 'Choose an unselected destination tab'],
  ] as const)(
    'explains %s rejection for %s without moving',
    async (position, scenario, hint) => {
      const { shortcutStore, store, win, target, mocks } = setup()
      if (scenario === 'empty') store.tabStore.selection.clear()
      if (scenario === 'no-window') store.focusStore.focusedWindow = null
      if (scenario === 'unsupported') win.canDrop = false
      if (scenario === 'private') win.incognito = true
      if (scenario === 'no-tab') store.focusStore.focusedTab = null
      if (scenario === 'selected-target') {
        store.tabStore.selection.set(target.id, target)
      }

      await shortcutStore.moveSelectedTabs(position)

      expect(mocks.showMoveHint).toHaveBeenCalledWith(hint)
      expect(mocks.moveSelectedTabsToWindowEdge).not.toHaveBeenCalled()
      expect(mocks.drop).not.toHaveBeenCalled()
    },
  )

  it('ignores repeats while a move is pending', async () => {
    const { shortcutStore, store, mocks } = setup()
    store.dragStore.pendingWindowEdgeDrop = true
    await shortcutStore.moveSelectedTabs('end')
    await shortcutStore.moveSelectedTabs('after')
    expect(mocks.moveSelectedTabsToWindowEdge).not.toHaveBeenCalled()
    expect(mocks.drop).not.toHaveBeenCalled()
    expect(mocks.showMoveHint).not.toHaveBeenCalled()
  })
})

describe('ShortcutStore help actions', () => {
  const makeStore = (command: {
    id: string
    label: string
    run: () => void
    disabledReason?: string
  }) => {
    const tab = { title: 'Focused sample tab' }
    const store = {
      actionStore: { commands: [command], busy: false },
      tabStore: { selection: new Map() },
      focusStore: {
        focusedItem: tab,
        focusedTab: tab,
        focusedWindow: null,
        select: jest.fn(),
        enter: jest.fn(),
      },
      searchStore: { matchedTabs: [tab] },
      windowStore: { windows: [] },
      tabGroupStore: { getTabGroup: () => null, canMutateGroups: () => false },
      dragStore: { dragging: false, pendingWindowEdgeDrop: false },
      userStore: { showTabTooltip: true },
      _getFocusedOrSelectedTab: () => [tab],
    }
    return { store, shortcuts: new ShortcutStore(store as any) }
  }

  it('shares a palette command callback and unavailable reason', () => {
    const run = jest.fn()
    const { shortcuts } = makeStore({
      id: 'sort-all',
      label: 'Sort tabs within each window',
      disabledReason: 'No tabs to sort',
      run,
    })
    const action = shortcuts.getHelpAction('ctrl+s')
    expect(action?.run).toBe(run)
    expect(action?.disabledReason).toBe('No tabs to sort')
  })

  it('does not close Help or execute unavailable actions', async () => {
    const run = jest.fn()
    const { shortcuts } = makeStore({
      id: 'sort-all',
      label: 'Sort tabs',
      disabledReason: 'No tabs to sort',
      run,
    })
    shortcuts.dialogOpen = true
    await shortcuts.runHelpAction('ctrl+s')
    expect(shortcuts.dialogOpen).toBe(true)
    expect(run).not.toHaveBeenCalled()
  })

  it('runs Space selection despite focus on a Help button', async () => {
    const run = jest.fn()
    const { shortcuts } = makeStore({
      id: 'select-focused',
      label: 'Toggle selection for this tab',
      run,
    })
    const button = document.createElement('button')
    document.body.appendChild(button)
    button.focus()
    shortcuts.dialogOpen = true
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        callback(0)
        return 0
      })
    await shortcuts.runHelpAction(['space'])
    expect(shortcuts.dialogOpen).toBe(false)
    expect(run).toHaveBeenCalledTimes(1)
    button.remove()
    jest.restoreAllMocks()
  })
})
