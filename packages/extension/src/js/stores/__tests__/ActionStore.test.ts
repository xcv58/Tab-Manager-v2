import { withActionStore } from '__testutils__/actionStore'
import { matchCommandItems } from 'libs/commandMatching'
import { matchPaletteCommands } from 'libs/paletteSearch'
import { loadLanguage, t } from 'libs/translation'
import { observable, runInAction } from 'mobx'
import type { PaletteCommand } from 'stores/ActionStore'

const setup = () => {
  const tab = {
    id: 1,
    title: 'Research',
    url: 'https://example.com',
    pinned: false,
  }
  const store = withActionStore({
    tabStore: { selection: new Map([[tab.id, tab]]), sources: [tab] },
    focusStore: { focusedTab: tab },
    windowStore: { windows: [], getDuplicateTabsToRemoveCount: () => 0 },
    arrangeStore: {},
    searchStore: { matchedTabs: [tab] },
    userStore: { theme: 'system', selectNextTheme: jest.fn() },
    copyTabs: jest.fn().mockResolvedValue(undefined),
    exportTabs: jest.fn().mockResolvedValue(undefined),
  })
  const actions = store.actionStore
  store.copyTabs.mockImplementation(async () => actions.showFeedback('Copied'))
  store.exportTabs.mockImplementation(async () =>
    actions.showFeedback('Exported'),
  )
  return { store, actions, tab }
}

describe('palette focus restoration', () => {
  let nextFrame: FrameRequestCallback
  beforeEach(() => {
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        nextFrame = callback
        return 1
      })
  })
  afterEach(() => {
    jest.restoreAllMocks()
    document.body.innerHTML = ''
  })

  const makeRow = (tabId: number) => {
    const row = document.createElement('div')
    row.dataset.testid = `search-tab-row-${tabId}`
    row.tabIndex = -1
    const button = document.createElement('button')
    button.setAttribute('aria-haspopup', 'dialog')
    row.append(button)
    document.body.append(row)
    return { row, button }
  }

  it.each(['inline', 'modal'])(
    'returns to the stable toolbar handle when the %s palette input disappears',
    (origin) => {
      const { actions } = setup()
      document.body.innerHTML =
        '<div class="toolbar"><div data-selection-palette><input id="selection-search"></div></div>'
      const input = document.getElementById('selection-search')!
      actions.openSelectionPalette()
      input.focus()
      if (origin === 'modal') actions.openPalette()
      actions.closePalette()
      input.remove()
      const handle = document.createElement('button')
      handle.setAttribute('data-selection-palette-handle', '')
      document.querySelector('.toolbar')!.append(handle)
      nextFrame(0)
      expect(handle).toHaveFocus()
    },
  )

  it.each(['menu', 'row', 'button'])(
    'returns to a recreated collapsed-group result opened from its %s',
    (opener) => {
      const { store, actions, tab } = setup()
      store.focusStore.focusedItem = { nodeRef: { current: null } }
      const original = makeRow(tab.id)
      if (opener === 'menu')
        actions.openMenu({ key: `search-tab-${tab.id}`, element: original.row })
      else (opener === 'button' ? original.button : original.row).focus()
      actions.openPalette()
      original.row.remove()
      actions.closePalette()
      // React creates a new row after closing, before the next animation frame.
      const replacement = makeRow(tab.id)
      nextFrame(0)
      expect(document.activeElement).toBe(
        opener === 'button' ? replacement.button : replacement.row,
      )
      expect(store.tabStore.selection.get(tab.id)).toBe(tab)
    },
  )

  it('falls back to search when the old result no longer exists', () => {
    const { store, actions, tab } = setup()
    const search = document.createElement('input')
    document.body.append(search)
    store.searchStore.searchEl = { current: search }
    const { row } = makeRow(tab.id)
    row.focus()
    actions.openPalette()
    row.remove()
    actions.closePalette()
    nextFrame(0)
    expect(document.activeElement).toBe(search)
  })

  it('does not steal focus if another overlay opens before restoration', () => {
    const { store, actions, tab } = setup()
    const { row } = makeRow(tab.id)
    row.focus()
    actions.openPalette()
    row.remove()
    actions.closePalette()
    makeRow(tab.id)
    store.userStore.dialogOpen = true
    nextFrame(0)
    expect(document.activeElement).toBe(document.body)
  })
})

describe('nonmodal selection actions', () => {
  it('keeps inline copy formats open without changing the selected tabs', async () => {
    const { store, actions, tab } = setup()
    actions.openSelectionPalette()
    actions.chooseFormat('copy')
    await actions.execute(
      actions.selectionCommands.find((command) => command.id === 'copy-tsv')!,
    )
    expect(store.copyTabs).toHaveBeenCalledWith([tab], 'tsv')
    expect(actions.selectionPaletteOpen).toBe(true)
    expect(actions.paletteOpen).toBe(false)
    expect(actions.feedback).toBe('Copied')
  })

  it('blocks duplicate actions and dismissal while an operation is pending', async () => {
    const { actions } = setup()
    actions.openSelectionPalette()
    let complete: () => void
    const run = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve
        }),
    )
    const command = {
      id: 'pending',
      label: 'Pending',
      icon: 'move' as const,
      section: 'Selection',
      run,
    }
    const pending = actions.execute(command)
    await actions.execute(command)
    actions.closeSelectionPalette()
    actions.openPalette()
    expect(run).toHaveBeenCalledTimes(1)
    expect(actions.selectionPaletteOpen).toBe(true)
    expect(actions.paletteOpen).toBe(false)
    complete()
    await pending
    expect(actions.busy).toBe(false)
  })

  it('discards a failed move when the live selection changes instead of restoring old tabs', async () => {
    const { store, actions, tab } = setup()
    store.tabStore.selection = observable.map([[tab.id, tab]])
    const run = jest.fn().mockRejectedValue(new Error('Unavailable'))
    actions.openSelectionPalette()
    await actions.execute({
      id: 'move',
      label: 'Move',
      icon: 'move',
      section: 'Selection',
      moveTarget: { kind: 'window', id: 7, edge: 'end' },
      run,
    })
    expect(actions.failedMove?.tabIds).toEqual([tab.id])
    runInAction(() => {
      store.tabStore.selection.clear()
      store.tabStore.selection.set(2, { ...tab, id: 2 })
    })
    expect(actions.failedMove).toBeNull()
    expect(actions.error).toBe('')
    await actions.retryMove()
    expect(run).toHaveBeenCalledTimes(1)
    expect([...store.tabStore.selection.keys()]).toEqual([2])
  })
})

describe('ActionStore palette', () => {
  it('limits lite popup commands to quick tab actions and full-view entry points', async () => {
    const { store, actions, tab } = setup()
    store.userStore.litePopupMode = true
    store.userStore.showTabTooltip = true
    const ids = actions.commands.map((command) => command.id)
    expect(ids).toEqual(
      expect.arrayContaining([
        'activate-tab',
        'close-tab',
        'pin-tab',
        'copy-tab',
        'copy-title-tab',
        'copy-title-url-tab',
        'tab-details',
        'open-full-mode',
        'settings-full',
        'help-full',
      ]),
    )
    for (const id of [
      'select-focused',
      'move-selection',
      'edit-group',
      'sort-all',
      'clean-duplicates',
      'export-selection',
      'copy-format-selection',
    ])
      expect(ids).not.toContain(id)
    for (const format of ['csv', 'tsv', 'json', 'markdown']) {
      expect(
        matchCommandItems(actions.commands, `export ${format}`, [
          'label',
          'aliases',
          'section',
          'detail',
        ]).map((command) => command.id),
      ).toContain('open-full-mode')
    }
    await actions.execute(
      actions.commands.find((command) => command.id === 'copy-title-tab')!,
    )
    expect(store.copyTabs).toHaveBeenCalledWith([tab], 'title')
    expect(store.tabStore.selection.get(tab.id)).toBe(tab)
    store.userStore.litePopupMode = false
    expect(
      actions.commands.some((command) => command.id === 'export-selection'),
    ).toBe(true)
  })

  it.each(['csv', 'tsv', 'json', 'markdown'])(
    'copies %s while retaining the selection and picker',
    async (format) => {
      const { store, actions, tab } = setup()
      actions.openPalette()
      actions.chooseFormat('copy')
      const command = actions.commands.find(
        (item) => item.id === `copy-${format}`,
      )!

      await actions.execute(command)

      expect(store.copyTabs).toHaveBeenCalledWith([tab], format)
      expect(store.tabStore.selection.get(tab.id)).toBe(tab)
      expect(actions.paletteOpen).toBe(true)
      expect(actions.formatAction).toBe('copy')
      expect(actions.feedback).toBe('Copied')
      expect(command.icon).toBe(format)
      expect(command.label).toMatch(/^Copy (as|for) /)
    },
  )

  it.each([
    ['en', 'export', 'csv', 'spreadsheet'],
    ['es', 'copy', 'csv', 'hojas de cálculo'],
    ['de', 'export', 'tsv', 'Tabellenkalkulation'],
    ['ja', 'copy', 'tsv', 'スプレッドシート'],
    ['ko', 'export', 'tsv', '엑셀'],
    ['zh-Hans', 'copy', 'csv', '电子表格'],
    ['zh-Hant', 'export', 'csv', '試算表'],
  ] as const)(
    'selects a displayed %s command and format explicitly',
    async (locale, operation, format, spreadsheetTerm) => {
      const originalFetch = globalThis.fetch
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          locale === 'en'
            ? {}
            : (await import(`../../locales/${locale}.json`)).default,
      })

      try {
        await loadLanguage(locale, 'en-US')
        const { actions, store, tab } = setup()
        const keys = ['label', 'selectionLabel', 'aliases', 'detail']
        actions.openPalette()
        const id = `${operation}-${operation === 'copy' ? 'format-' : ''}selection`
        const commands: PaletteCommand[] = actions.commands
        const command = commands.find((item) => item.id === id)!
        expect(matchCommandItems(commands, command.label, keys)).toContain(
          command,
        )
        const exactEnglish = matchPaletteCommands(commands, 'Close this tab', {
          choosingStep: false,
          english: actions.englishCommandsById,
        })[0]
        expect(exactEnglish.id).toBe('close-tab')
        expect(exactEnglish.label).toBe(t('Close this tab'))
        expect(actions.selectionCommands.some((item) => item.id === id)).toBe(
          true,
        )
        const copyLinks = matchPaletteCommands(
          actions.selectionCommands,
          'Copy links',
          {
            choosingStep: false,
            selection: true,
            english: actions.englishSelectionCommandsById,
          },
        )[0]
        expect(copyLinks.id).toBe('copy-selection')
        expect(copyLinks.selectionLabel).toBe(t('Copy links'))
        expect(
          commands.find((item) => item.id === 'copy-selection')?.selectionLabel,
        ).toBe(t('Copy links'))
        const unmatchedSelectionLabels = commands
          .filter((item) => item.selectionLabel)
          .filter(
            (item) =>
              !matchCommandItems(commands, item.selectionLabel!, keys).includes(
                item,
              ),
          )
          .map((item) => item.id)
        expect(unmatchedSelectionLabels).toEqual([])
        const spreadsheetQueries = [
          'Excel',
          'Microsoft Excel',
          'Google Sheets',
          spreadsheetTerm,
        ]
        for (const query of spreadsheetQueries) {
          for (const choices of [commands, actions.selectionCommands]) {
            expect(
              matchCommandItems<PaletteCommand>(choices, query, keys).map(
                (item) => item.id,
              ),
            ).toEqual(
              expect.arrayContaining([
                'copy-format-selection',
                'export-selection',
              ]),
            )
          }
        }
        await actions.execute(command)
        expect(actions.query).toBe('')
        const formats: PaletteCommand[] = actions.commands
        expect(formats).toHaveLength(4)
        expect(
          matchPaletteCommands(formats, 'spreadsheet columns', {
            choosingStep: true,
            english: actions.englishCommandsById,
          }).map((item) => item.id),
        ).toEqual([`${operation}-tsv`])
        for (const query of spreadsheetQueries) {
          expect(
            matchCommandItems(formats, query, keys).map((item) => item.id),
          ).toEqual([`${operation}-tsv`])
        }
        const option = formats.find(
          (item) => item.id === `${operation}-${format}`,
        )!
        expect(matchCommandItems(formats, option.label, keys)).toContain(option)
        await actions.execute(option)

        const expectedCall = [[tab], format]
        expect(store.copyTabs.mock.calls).toEqual(
          operation === 'copy' ? [expectedCall] : [],
        )
        expect(store.exportTabs.mock.calls).toEqual(
          operation === 'export' ? [expectedCall] : [],
        )
      } finally {
        loadLanguage('en', 'en-US')
        globalThis.fetch = originalFetch
      }
    },
  )

  it.each([
    ['ja', '書き出し', ['export-selection']],
    ['ko', '마크다운', ['copy-format-selection', 'export-selection']],
    ['zh-Hans', '关闭重复标签页', ['clean-duplicates']],
    ['zh-Hant', '關閉重複分頁', ['clean-duplicates']],
  ] as const)('finds %s action labels for %s', async (locale, query, ids) => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => (await import(`../../locales/${locale}.json`)).default,
    })

    try {
      await loadLanguage(locale, 'en-US')
      const { actions } = setup()
      const matches = matchCommandItems(actions.commands, query, [
        'label',
        'selectionLabel',
        'aliases',
      ])
      expect(matches.map((item) => item.id)).toEqual(
        expect.arrayContaining([...ids]),
      )
    } finally {
      loadLanguage('en', 'en-US')
      globalThis.fetch = originalFetch
    }
  })

  it.each(['copy CSV', 'CSV or Excel'])(
    'finds no export formats for %s',
    (query) => {
      const { actions } = setup()
      actions.openPalette()
      actions.chooseFormat('export')
      const results = matchCommandItems(actions.commands, query, [
        'label',
        'aliases',
        'detail',
      ])
      expect(results).toHaveLength(0)
    },
  )

  it.each(['copy CSV', 'copy CSV TSV'])(
    'starts an unfiltered picker after choosing the operation: %s',
    (query) => {
      const { actions } = setup()
      actions.openPalette(query)
      actions.chooseFormat('copy')

      expect(actions.query).toBe('')
      expect(actions.commands.map((command) => command.id)).toEqual([
        'copy-csv',
        'copy-tsv',
        'copy-json',
        'copy-markdown',
      ])
    },
  )

  it.each(['csv', 'tsv', 'json', 'markdown'])(
    'exports %s while retaining the selection and picker',
    async (format) => {
      const { store, actions, tab } = setup()
      actions.openPalette()
      actions.chooseFormat('export')
      expect(actions.commands).toHaveLength(4)

      await actions.execute(
        actions.commands.find((item) => item.id === `export-${format}`)!,
      )

      expect(store.exportTabs).toHaveBeenCalledWith([tab], format)
      expect(store.tabStore.selection.get(tab.id)).toBe(tab)
      expect(actions.paletteOpen).toBe(true)
      expect(actions.formatAction).toBe('export')
      expect(actions.feedback).toBe('Exported')
    },
  )

  it('explains unavailable formats when neither selection nor focus supplies tabs', async () => {
    const { store, actions } = setup()
    store.tabStore.selection.clear()
    store.focusStore.focusedTab = null
    actions.chooseFormat('copy')
    const command = actions.commands[0]

    await actions.execute(command)

    expect(command.disabledReason).toBe(
      'Select tabs or focus a tab, group or window',
    )
    expect(store.copyTabs).not.toHaveBeenCalled()
  })

  it('reports copy failures while keeping the picker available to retry', async () => {
    const { store, actions } = setup()
    store.copyTabs.mockRejectedValue(new Error('Clipboard denied'))
    actions.openPalette()
    actions.chooseFormat('copy')

    await actions.execute(actions.commands[0])

    expect(actions.busy).toBe(false)
    expect(actions.error).toMatch(/Could not complete/)
    expect(actions.paletteOpen).toBe(true)
    expect(store.tabStore.selection.size).toBe(1)
  })

  it('matches pin state and shows the current appearance with consistent copy symbols', () => {
    const { actions, store, tab } = setup()
    const command = (id: string) =>
      actions.commands.find((item) => item.id === id)!
    expect(command('pin-tab').icon).toBe('pin')
    tab.pinned = true
    expect(command('pin-tab')).toMatchObject({
      icon: 'unpin',
      label: 'Unpin this tab',
    })
    for (const [focused, selected] of [
      ['copy-tab', 'copy-selection'],
      ['copy-title-tab', 'copy-titles-selection'],
      ['copy-title-url-tab', 'copy-titles-urls-selection'],
    ]) {
      expect(command(focused).icon).toBe(command(selected).icon)
    }
    expect(command('theme')).toMatchObject({
      label: 'Cycle theme',
      detail: 'Current: System',
    })
    store.userStore.theme = 'dark'
    expect(command('theme').detail).toBe('Current: Dark')
  })
})

test('focused copy formats work without changing selection', async () => {
  const { store, actions, tab } = setup()
  store.tabStore.selection.clear()
  actions.chooseFormat('copy')
  await actions.execute(
    actions.commands.find((command) => command.id === 'copy-json')!,
  )
  expect(store.copyTabs).toHaveBeenCalledWith([tab], 'json')
  expect(store.tabStore.selection.size).toBe(0)
})

test('tab details explains a hidden anchor and uses a mounted search result', () => {
  const { store, actions, tab } = setup()
  store.userStore.showTabTooltip = true
  const details = () =>
    actions.commands.find((item) => item.id === 'tab-details')!
  expect(details().disabledReason).toMatch(/Reveal this tab/)
  const row = document.createElement('div')
  row.dataset.testid = `search-tab-row-${tab.id}`
  const anchor = document.createElement('button')
  anchor.setAttribute('aria-haspopup', 'dialog')
  anchor.getClientRects = () =>
    [{ width: 200, height: 40 }] as unknown as DOMRectList
  row.append(anchor)
  document.body.append(row)
  expect(details().disabledReason).toBeUndefined()
  actions.openPalette()
  row.remove()
  expect(details().disabledReason).toBeUndefined()
  details().run()
  expect(store.hoverStore.openTooltip).toHaveBeenCalledWith(
    tab.id,
    true,
    'search',
  )
  actions.closePalette(false)
  expect(details().disabledReason).toMatch(/Reveal this tab/)
})

test('selection toggles describe focus and group creation accepts compatible windows', () => {
  const { store, actions, tab } = setup()
  store.focusStore.focusedItem = tab
  store.tabGroupStore = {
    canMutateGroups: () => true,
    getTabGroup: () => null,
    isNoGroupId: () => true,
  }
  store.windowStore.windows = [
    { id: 7, type: 'normal' },
    { id: 8, type: 'normal' },
  ]
  const command = (id) => actions.commands.find((item) => item.id === id)!
  expect(command('select-focused').label).toBe('Toggle selection for this tab')
  expect(command('create-group').disabledReason).toMatch(/at least two/)
  store.tabStore.sources = [
    { id: 1, windowId: 7 },
    { id: 2, windowId: 8 },
  ]
  expect(command('create-group').disabledReason).toBeUndefined()
  store.tabStore.sources[1].incognito = true
  expect(command('create-group').disabledReason).toMatch(/regular and private/)
})

test('restores a saved grouping draft with tabs in a collapsed window', () => {
  const { store, actions } = setup()
  const tabs = [
    { id: 1, windowId: 7 },
    { id: 2, windowId: 7 },
  ]
  store.windowStore.windows = [{ id: 7, hide: true, tabs }]
  store.windowStore.tabs = []
  store.tabStore.selectAll = jest.fn()
  const recovery = {
    id: 'saved-draft',
    failure: {
      ok: false as const,
      draft: { tabs, windowId: 7, title: 'Research' },
      error: 'Could not group the tabs.',
    },
  }

  actions.restoreToolbarGroupCreation(recovery, false)

  expect(store.tabStore.selectAll).toHaveBeenCalledWith(tabs)
  expect(actions.groupCreation?.recovery).toEqual(recovery)
  expect(store.windowStore.windows[0].hide).toBe(true)
})

test('restores the destination picker after all selected tabs have arrived', () => {
  const { store, actions } = setup()
  const tabs = [
    { id: 1, windowId: 7 },
    { id: 2, windowId: 7 },
  ]
  store.windowStore.windows = [
    { id: 7, type: 'normal', tabs },
    { id: 8, type: 'normal', tabs: [] },
  ]
  store.tabStore.selectAll = jest.fn()
  const recovery = {
    id: 'cross-window-draft',
    failure: {
      ok: false as const,
      draft: { tabs, windowId: 7, title: 'Research', chooseDestination: true },
      error: 'Could not group the tabs.',
    },
  }
  actions.restoreToolbarGroupCreation(recovery, false)

  expect(actions.groupCreation?.windowId).toBe(7)
  expect(actions.groupCreationDestinations?.map(({ id }) => id)).toEqual([7, 8])
})

test('closes a removed toolbar draft unless this popup is submitting it', () => {
  const { store, actions } = setup()
  const tabs = [{ id: 1, windowId: 7 }]
  store.windowStore.windows = [{ id: 7, tabs }]
  store.tabStore.selectAll = jest.fn()
  store.searchStore.getSearchInputEl = jest.fn()
  const recovery = {
    id: 'saved-draft',
    failure: {
      ok: false as const,
      draft: { tabs, windowId: 7, title: 'Research' },
      error: 'Could not group the tabs.',
    },
  }
  actions.restoreToolbarGroupCreation(recovery, false)

  actions.clearRestoredToolbarGroupCreation('another-draft')
  expect(actions.groupCreation?.recovery).toEqual(recovery)
  actions.setGroupCreationBusy(true)
  actions.clearRestoredToolbarGroupCreation(recovery.id)
  expect(actions.groupCreation?.recovery).toEqual(recovery)
  actions.setGroupCreationBusy(false)
  actions.clearRestoredToolbarGroupCreation(recovery.id)
  expect(actions.groupCreation).toBeNull()
})

test('updates the destination options while the group dialog is open', () => {
  const { store, actions } = setup()
  store.tabGroupStore = { canMutateGroups: () => true }
  store.tabStore.sources = [
    { id: 1, windowId: 7 },
    { id: 2, windowId: 8 },
  ]
  const [first, second, third, replacement] = [7, 8, 9, 10].map((id) => ({
    id,
    type: 'normal',
    label: `Window ${id}`,
  }))
  store.windowStore.windows = [first, second, third]
  actions.openGroupCreation()
  const openDraft = actions.groupCreation
  expect(actions.groupCreationDestinations?.map(({ id }) => id)).toEqual([
    7, 8, 9,
  ])

  store.windowStore.windows = [first, second, replacement]

  expect(actions.groupCreation).toBe(openDraft)
  expect(actions.groupCreationDestinations?.map(({ id }) => id)).toEqual([
    7, 8, 10,
  ])
})

test('distinguishes destination labels that already look numbered', () => {
  const { store, actions } = setup()
  store.tabGroupStore = { canMutateGroups: () => true }
  store.tabStore.sources = [
    { id: 1, windowId: 7 },
    { id: 2, windowId: 8 },
  ]
  store.windowStore.windows = [
    { id: 7, type: 'normal', label: 'Research' },
    { id: 8, type: 'normal', label: 'Research' },
    { id: 9, type: 'normal', label: 'Window 1 · Research' },
  ]
  actions.openGroupCreation()

  expect(actions.groupCreationDestinations?.map(({ label }) => label)).toEqual([
    'Window 1 · Research',
    'Window 2 · Research',
    'Window 3 · Window 1 · Research',
  ])
})

test('offers a new destination when a same-window draft has moved away', () => {
  const { store, actions } = setup()
  store.tabGroupStore = { canMutateGroups: () => true }
  store.tabStore.sources = [
    { id: 1, windowId: 7 },
    { id: 2, windowId: 7 },
  ]
  store.windowStore.windows = [{ id: 7, type: 'normal' }]
  actions.openGroupCreation()
  expect(actions.groupCreationDestinations).toBeUndefined()

  store.windowStore.windows = [
    { id: 8, type: 'normal' },
    { id: 9, type: 'normal' },
  ]
  expect(
    actions.updateGroupCreationTabs([
      { id: 1, windowId: 9 },
      { id: 2, windowId: 9 },
    ]),
  ).toBe(9)
  expect(actions.groupCreationDestinations?.map(({ id }) => id)).toEqual([9, 8])
})
