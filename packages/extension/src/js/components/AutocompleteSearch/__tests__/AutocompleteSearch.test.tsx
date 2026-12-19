import React from 'react'
import { observable, runInAction } from 'mobx'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AppThemeContext, lightAppTheme } from 'libs/appTheme'
import * as browserCapabilities from 'libs/browserCapabilities'
import { safariState } from 'safari/state'
import Tab from 'stores/Tab'
import AutocompleteSearch from '../index'
import { useOptions } from 'components/hooks/useOptions'
import { useStore, useTabHeight } from 'components/hooks/useStore'
import { getSearchMatchMode, matchItemsInMode } from 'libs/searchMatching'

jest.mock('components/hooks/useOptions', () => ({
  useOptions: jest.fn(),
}))

jest.mock('components/hooks/useStore', () => ({
  useStore: jest.fn(),
  useTabHeight: jest.fn(),
}))

jest.mock('../TabOption', () => ({
  __esModule: true,
  default: ({ tab }) => (
    <div tabIndex={-1} data-testid={`search-tab-row-${tab.id}`}>
      {tab.title}
    </div>
  ),
}))

jest.mock('components/Tab/HistoryItemTab', () => ({
  __esModule: true,
  default: ({ tab }) => <div>{tab.title}</div>,
}))

jest.mock('components/Shortcut/Shortcuts', () => ({
  __esModule: true,
  default: () => <span>Shortcut</span>,
}))

jest.mock('react-window', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react')

  return {
    FixedSizeList: ReactActual.forwardRef(
      (
        {
          children,
          height,
          innerElementType = 'div',
          itemCount,
          itemData,
          itemSize,
          outerRef,
          onScroll,
        }: {
          children: (props: any) => React.ReactNode
          height: number
          innerElementType?: keyof JSX.IntrinsicElements
          itemCount: number
          itemData: any
          itemSize: number
          outerRef: React.Ref<HTMLDivElement>
          onScroll: (event: {
            scrollOffset: number
            scrollUpdateWasRequested: boolean
          }) => void
        },
        ref,
      ) => {
        ReactActual.useImperativeHandle(ref, () => ({
          scrollToItem: jest.fn(),
        }))

        const InnerElement = innerElementType

        return (
          <div
            data-testid="virtual-list"
            style={{ height }}
            ref={outerRef}
            onScroll={(event) =>
              onScroll({
                scrollOffset: event.currentTarget.scrollTop,
                scrollUpdateWasRequested: false,
              })
            }
          >
            <InnerElement>
              {Array.from({ length: itemCount }, (_, index) => (
                <ReactActual.Fragment key={index}>
                  {ReactActual.createElement(children, {
                    index,
                    data: itemData,
                    style: { top: index * itemSize, height: itemSize },
                  })}
                </ReactActual.Fragment>
              ))}
            </InnerElement>
          </div>
        )
      },
    ),
  }
})

const mockUseOptions = useOptions as jest.Mock
const mockUseStore = useStore as jest.Mock
const mockUseTabHeight = useTabHeight as jest.Mock

const defaultOptions = [
  {
    id: 1,
    title: 'Alpha tab',
    url: 'https://alpha.example.com',
    groupId: -1,
    activate: jest.fn(),
  },
  {
    id: 2,
    title: 'Beta tab',
    url: 'https://beta.example.com',
    groupId: -1,
    activate: jest.fn(),
  },
]

const renderAutocompleteSearch = ({
  initialQuery = '',
  options = defaultOptions,
  open,
  bottomInset,
  showResultMenu,
  group,
}: {
  initialQuery?: string
  options?: any[]
  open?: boolean
  bottomInset?: number
  showResultMenu?: boolean
  group?: { id: number; title: string }
} = {}) => {
  const startType = jest.fn()
  const stopType = jest.fn()
  const setSearchEl = jest.fn()
  const openPalette = jest.fn()
  const focusStore = { focus: jest.fn(), defocus: jest.fn() }
  // The real store retains its identity when focus moves within the menu.
  const tabGroupStore = {
    hasTabGroupsApi: () => !!group,
    isNoGroupId: (id: number) => id === -1,
    getTabGroup: (id: number) => (id === group?.id ? group : undefined),
  }
  const actionStore = observable({
    paletteOpen: false,
    menu: null,
    openPalette,
    finishSearchResultInteraction: jest.fn(),
  })

  const Wrapper = () => {
    const queryState = React.useMemo(
      () => observable({ query: initialQuery }),
      [initialQuery],
    )
    const userStore = React.useMemo(
      () => ({
        autoFocusSearch: false,
        highlightDuplicatedTab: true,
        showUrl: true,
      }),
      [],
    )

    const searchStore = React.useMemo(
      () => ({
        get query() {
          return queryState.query
        },
        get isCommand() {
          return queryState.query.startsWith('>')
        },
        search: (nextValue: string) =>
          runInAction(() => {
            queryState.query = nextValue
          }),
        getMatchModeForQuery: (nextValue: string) =>
          getSearchMatchMode(options, nextValue, {
            keys: ['title', 'url'],
          }),
        tabSearchKeys: ['title', 'url'],
        get inputMatchedTabs() {
          const query = queryState.query
          return matchItemsInMode(
            options.filter((option) => typeof option.id === 'number'),
            query,
            getSearchMatchMode(options, query, { keys: ['title', 'url'] }),
            { keys: ['title', 'url'] },
          )
        },
        setSearchEl,
        startType,
        stopType,
      }),
      [options, queryState],
    )

    mockUseStore.mockImplementation(() => ({
      userStore,
      searchStore,
      actionStore,
      focusStore,
      hoverStore: {
        hovered: false,
        hoveredSurface: 'list',
        hideTooltip: jest.fn(),
        openTooltip: jest.fn(),
      },
      tabGroupStore,
    }))

    mockUseOptions.mockImplementation(() => ({
      commands: options,
      history: options.filter((option) => typeof option.id === 'string'),
    }))
    mockUseTabHeight.mockReturnValue(40)

    return (
      <AppThemeContext.Provider value={lightAppTheme}>
        <AutocompleteSearch
          {...(open !== undefined ? { open } : {})}
          bottomInset={bottomInset}
          showResultMenu={showResultMenu}
        />
      </AppThemeContext.Provider>
    )
  }

  return {
    ...render(<Wrapper />),
    openPalette,
    actionStore,
    focusStore,
    stopType,
  }
}

describe('AutocompleteSearch', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('releases the old workspace focus before ending typing when focus enters a result', () => {
    const { focusStore, stopType } = renderAutocompleteSearch({ open: true })
    const input = screen.getByRole('combobox')
    const result = screen.getAllByRole('option')[0]
    fireEvent.blur(input, { relatedTarget: result })
    expect(focusStore.defocus).toHaveBeenCalledTimes(1)
    expect(focusStore.defocus.mock.invocationCallOrder[0]).toBeLessThan(
      stopType.mock.invocationCallOrder[0],
    )
  })

  it('keeps the keyboard selection when a rounded scroll looks like a pan', () => {
    renderAutocompleteSearch({
      open: true,
      options: [
        ...defaultOptions,
        { ...defaultOptions[1], id: 3, title: 'Gamma tab' },
      ],
    })
    const input = screen.getByRole('combobox')
    act(() => input.focus())
    const list = screen.getByTestId('virtual-list')
    Object.defineProperty(list, 'clientHeight', { value: 91 })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    const third = screen.getAllByRole('option')[2]
    expect(third).toHaveAttribute('aria-selected', 'true')
    // At 125% scale Chromium can report 28.8px for the requested 29px.
    // react-window reports that discrepancy as an unrequested scroll.
    fireEvent.scroll(list, { target: { scrollTop: 28.8 } })
    expect(third).toHaveAttribute('aria-selected', 'true')
    expect(input).toHaveAttribute('aria-activedescendant', third.id)
  })

  it('keeps the duplicate description current on the active search option', () => {
    const tabFingerprintMap = observable<Record<string, number>>({})
    const tab = new Tab(
      { id: 2, title: 'Beta tab', url: 'https://beta.example.com' },
      {
        userStore: { ignoreHash: false },
        windowStore: { tabFingerprintMap },
      } as any,
      null,
    )
    runInAction(() => {
      tabFingerprintMap[tab.fingerPrint] = 2
    })
    renderAutocompleteSearch({ open: true, options: [defaultOptions[0], tab] })
    const input = screen.getByRole('combobox')
    act(() => input.focus())
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    const result = screen.getAllByRole('option')[1]
    expect(input).toHaveAttribute('aria-activedescendant', result.id)
    expect(result).toHaveAttribute('aria-description', '2 tabs share this page')
    expect(result).toHaveTextContent(/^Beta tab$/)
    act(() => {
      runInAction(() => {
        tabFingerprintMap[tab.fingerPrint] = 1
      })
    })
    expect(result).not.toHaveAttribute('aria-description')
  })

  it.each([
    { view: 'manager', open: undefined, confirmed: false },
    { view: 'manager', open: undefined, confirmed: true },
    { view: 'popup', open: true, confirmed: false },
    { view: 'popup', open: true, confirmed: true },
  ])(
    'activates the first enabled result after refocusing during a Safari close in the $view (confirmed before Enter: $confirmed)',
    ({ open, confirmed }) => {
      const safari = jest.replaceProperty(browserCapabilities, 'isSafari', true)
      const closing = new Tab(
        { id: 2, title: 'Beta tab', url: 'https://beta.example.com' },
        {
          userStore: { ignoreHash: false },
          windowStore: { tabFingerprintMap: {} },
        } as any,
        null,
      )
      const first = defaultOptions[0]
      const next = {
        ...defaultOptions[1],
        id: 3,
        title: 'Gamma tab',
        activate: jest.fn(),
      }
      const options = observable.array([first, closing, next], { deep: false })
      try {
        renderAutocompleteSearch({ open, options })
        const input = screen.getByRole('combobox')
        act(() => input.focus())
        act(() => screen.getByTestId('search-tab-row-2').focus())
        const result = screen.getAllByRole('option')[1]
        expect(result).toHaveAttribute('aria-selected', 'true')

        // Safari disables the row while waiting for the browser's removal event.
        act(() => safariState.startRemovingTabs([closing.id]))
        expect(result).toHaveAttribute('aria-disabled', 'true')
        act(() => input.focus())
        const firstRow = screen.getAllByRole('option')[0]
        expect(firstRow).toHaveAttribute('aria-selected', 'true')
        expect(input).toHaveAttribute('aria-activedescendant', firstRow.id)
        if (confirmed) {
          act(() => {
            runInAction(() => options.remove(closing))
            safariState.finishRemovingTabs([closing.id])
          })
        }

        fireEvent.keyDown(input, { key: 'Enter' })
        expect(next.activate).not.toHaveBeenCalled()
        expect(first.activate).toHaveBeenCalledTimes(1)
      } finally {
        if (safariState.removingTabIDs.has(closing.id))
          act(() => safariState.finishRemovingTabs([closing.id]))
        safari.restore()
      }
    },
  )

  it('restores the only search result when Safari rejects a pending close', () => {
    const safari = jest.replaceProperty(browserCapabilities, 'isSafari', true)
    const tab = new Tab(
      { id: 1, title: 'Alpha tab', url: 'https://alpha.example.com' },
      {
        userStore: { ignoreHash: false },
        windowStore: { tabFingerprintMap: {} },
      } as any,
      null,
    )
    tab.activate = jest.fn()
    try {
      renderAutocompleteSearch({
        initialQuery: 'Alpha',
        options: [tab, defaultOptions[1]],
      })
      const input = screen.getByRole('combobox')
      act(() => input.focus())
      const result = screen.getByRole('option')
      act(() => screen.getByTestId('search-tab-row-1').focus())
      act(() => safariState.startRemovingTabs([tab.id]))
      act(() => input.focus())
      expect(input).not.toHaveAttribute('aria-activedescendant')
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(tab.activate).not.toHaveBeenCalled()

      // The browser rejected the close. The same row is available again.
      act(() => safariState.finishRemovingTabs([tab.id]))
      expect(result).toHaveAttribute('aria-selected', 'true')
      expect(input).toHaveAttribute('aria-activedescendant', result.id)
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(tab.activate).toHaveBeenCalledTimes(1)
    } finally {
      if (safariState.removingTabIDs.has(tab.id))
        act(() => safariState.finishRemovingTabs([tab.id]))
      safari.restore()
    }
  })

  it('updates group headers on rename and ungroup without a new query', () => {
    const group = observable({ id: 7, title: 'Research' })
    const tab = observable({ ...defaultOptions[0], groupId: group.id })
    renderAutocompleteSearch({
      initialQuery: 'tab',
      open: true,
      options: [tab],
      group,
    })
    const header = 'search-group-header-7'
    expect(screen.getByTestId(header)).toHaveTextContent('Research')
    act(() => {
      runInAction(() => {
        group.title = 'Reading'
      })
    })
    expect(screen.getByTestId(header)).toHaveTextContent('Reading')
    act(() => {
      runInAction(() => {
        tab.groupId = -1
      })
    })
    expect(screen.queryByTestId(header)).toBeNull()
    expect(screen.getByRole('option')).toHaveTextContent('Alpha tab')
  })

  it('uses the latest result on immediate Enter after backspacing, clearing and pasting', () => {
    renderAutocompleteSearch({ open: true })
    const input = screen.getByRole('combobox')
    act(() => input.focus())
    fireEvent.input(input, { target: { value: 'Alpha' } })
    fireEvent.input(input, {
      target: { value: 'Alph' },
      inputType: 'deleteContentBackward',
    })
    fireEvent.input(input, { target: { value: '' } })
    fireEvent.input(input, {
      target: { value: 'Beta' },
      inputType: 'insertFromPaste',
    })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(defaultOptions[1].activate).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(defaultOptions[1].activate).toHaveBeenCalledTimes(1)
    expect(defaultOptions[0].activate).not.toHaveBeenCalled()
  })

  it('uses the current row on click after editing the query', () => {
    renderAutocompleteSearch({ initialQuery: 'Alpha', open: true })
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'Beta' },
    })
    fireEvent.click(screen.getByRole('option'))
    expect(defaultOptions[0].activate).not.toHaveBeenCalled()
    expect(defaultOptions[1].activate).toHaveBeenCalledTimes(1)
  })

  it('moves the highlighted result with arrow keys', async () => {
    renderAutocompleteSearch({ initialQuery: 'tab', open: true })

    const input = screen.getByRole('combobox')

    await waitFor(() => {
      expect(screen.getAllByRole('option')[0]).toHaveAttribute(
        'aria-selected',
        'true',
      )
    })

    fireEvent.keyDown(input, { key: 'ArrowDown' })

    await waitFor(() => {
      expect(screen.getAllByRole('option')[1]).toHaveAttribute(
        'aria-selected',
        'true',
      )
    })
  })

  it('shows only contiguous matches and ranks stronger text matches first', async () => {
    renderAutocompleteSearch({
      initialQuery: 'abc',
      open: true,
      options: [
        { id: 5, title: 'Archive big context', url: '', groupId: -1 },
        { id: 4, title: 'Alpha Beta Charlie', url: '', groupId: -1 },
        { id: 3, title: 'Project abc notes', url: '', groupId: -1 },
        { id: 2, title: 'abc project', url: '', groupId: -1 },
        { id: 1, title: 'abc', url: '', groupId: -1 },
      ],
    })

    expect(
      (await screen.findAllByRole('option')).map((option) =>
        option.textContent?.trim(),
      ),
    ).toEqual(['abc', 'abc project', 'Project abc notes'])
  })

  it('falls back to fuzzy matches when no contiguous match exists', async () => {
    renderAutocompleteSearch({
      initialQuery: 'abc',
      open: true,
      options: [
        { id: 2, title: 'Archive big context', url: '', groupId: -1 },
        { id: 1, title: 'Alpha Beta Charlie', url: '', groupId: -1 },
      ],
    })

    expect(
      (await screen.findAllByRole('option')).map((option) =>
        option.textContent?.trim(),
      ),
    ).toEqual(['Alpha Beta Charlie', 'Archive big context'])
  })

  it('uses one adaptive match mode when history has the only contiguous match', async () => {
    renderAutocompleteSearch({
      initialQuery: 'disc',
      open: true,
      options: [
        {
          id: 1,
          title: 'Daily Interesting Science Course',
          url: '',
          groupId: -1,
        },
        {
          id: 'history-1',
          title: 'Discord',
          url: '',
          visitCount: 1,
        },
      ],
    })

    const optionTexts = (await screen.findAllByRole('option')).map((option) =>
      option.textContent?.trim(),
    )
    expect(optionTexts).toHaveLength(2)
    expect(optionTexts[0]).toContain('History')
    expect(optionTexts[1]).toBe('Discord')
    expect(optionTexts.join(' ')).not.toContain(
      'Daily Interesting Science Course',
    )
  })

  it('restores both tab and history results during fuzzy fallback', async () => {
    renderAutocompleteSearch({
      initialQuery: 'dsc',
      open: true,
      options: [
        { id: 1, title: 'Discord', url: '', groupId: -1 },
        {
          id: 'history-1',
          title: 'Daily Science Course',
          url: '',
          visitCount: 1,
        },
      ],
    })

    const options = await screen.findAllByRole('option')
    expect(options).toHaveLength(3)
    expect(options[0]).toHaveTextContent('Discord')
    expect(options[1]).toHaveTextContent('History')
    expect(options[2]).toHaveTextContent('Daily Science Course')
  })

  it.each([0, undefined])(
    'keeps history results with visitCount=%s',
    async (visitCount) => {
      renderAutocompleteSearch({
        initialQuery: 'zero history',
        open: true,
        options: [
          { id: 1, title: 'Browser tab', url: '', groupId: -1 },
          { id: 'history-zero', title: 'Zero history', url: '', visitCount },
        ],
      })
      const options = await screen.findAllByRole('option')
      expect(options).toHaveLength(2)
      expect(options[0]).toHaveTextContent('History')
      expect(options[1]).toHaveTextContent('Zero history')
    },
  )

  it('clears search and leaves the input with one Escape', async () => {
    renderAutocompleteSearch({ initialQuery: 'alpha', open: undefined })

    const input = screen.getByRole('combobox')
    act(() => input.focus())

    await waitFor(() => {
      expect(input).toHaveAttribute('aria-expanded', 'true')
    })

    fireEvent.keyDown(input, { key: 'Escape' })

    await waitFor(() => {
      expect(input).toHaveAttribute('aria-expanded', 'false')
    })
    await waitFor(() => {
      expect(input).toHaveValue('')
    })

    await waitFor(() => {
      expect(input).not.toHaveFocus()
    })
  })

  it.each([undefined, true])(
    'clears search without reopening results or losing input focus (controlled open: %s)',
    async (open) => {
      renderAutocompleteSearch({ initialQuery: 'alpha', open })
      const input = screen.getByRole('combobox')
      act(() => input.focus())
      const result = await screen.findByTestId('search-tab-row-1')
      act(() => result.focus())

      fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))

      expect(input).toHaveValue('')
      expect(input).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      expect(input).toHaveFocus()

      fireEvent.change(input, { target: { value: 'beta' } })
      expect(input).toHaveAttribute('aria-expanded', 'true')
    },
  )

  it.each([undefined, true])(
    'clears and dismisses search from a focused result (controlled open: %s)',
    async (open) => {
      renderAutocompleteSearch({ initialQuery: 'alpha', open })
      const input = screen.getByRole('combobox')
      act(() => input.focus())
      const result = await screen.findByTestId('search-tab-row-1')
      act(() => result.focus())
      expect(result).toHaveFocus()

      fireEvent.keyDown(result, { key: 'Escape' })
      fireEvent.keyUp(result, { key: 'Escape' })

      expect(input).toHaveValue('')
      expect(input).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      expect(input).not.toHaveFocus()
    },
  )

  it('keeps the same list mounted while the palette overlays search', async () => {
    const { actionStore } = renderAutocompleteSearch({ initialQuery: 'alpha' })
    const input = screen.getByRole('combobox')
    act(() => input.focus())
    const list = await screen.findByTestId('virtual-list')
    list.scrollTop = 100
    act(() => {
      runInAction(() => {
        actionStore.paletteOpen = true
      })
    })
    expect(list.isConnected).toBe(true)
    expect(list.closest('[inert]')).not.toBeNull()
    fireEvent.blur(input)
    await new Promise((resolve) => setTimeout(resolve, 180))
    expect(list.isConnected).toBe(true)
    act(() => {
      runInAction(() => {
        actionStore.paletteOpen = false
      })
    })
    expect(screen.getByTestId('virtual-list')).toBe(list)
    expect(list.scrollTop).toBe(100)
    expect(input).toHaveValue('alpha')
  })

  it('keeps the result list open when open is controlled by the parent', async () => {
    renderAutocompleteSearch({ initialQuery: 'tab', open: true })

    const options = await screen.findAllByRole('option')

    fireEvent.click(options[0])

    await waitFor(() => {
      expect(screen.getAllByRole('option')).toHaveLength(defaultOptions.length)
    })

    expect(defaultOptions[0].activate).toHaveBeenCalledWith({
      origin: 'search',
      reveal: true,
    })
  })

  it('hides ordinary tab results when the result menu is disabled', () => {
    renderAutocompleteSearch({
      initialQuery: 'tab',
      open: true,
      showResultMenu: false,
    })

    expect(screen.getByRole('combobox')).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.queryByRole('option')).toBeNull()
  })

  it('keeps > as an alias for the dedicated palette when search results are disabled', () => {
    const { openPalette } = renderAutocompleteSearch({
      initialQuery: 'research',
      showResultMenu: false,
    })

    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: '>export csv' },
    })

    expect(openPalette).toHaveBeenCalledWith('export csv')
    expect(screen.getByRole('combobox')).toHaveValue('research')
    expect(screen.queryByRole('option')).not.toBeInTheDocument()
  })

  it('shows the shortcut hint only while the search is empty', () => {
    renderAutocompleteSearch()

    const input = screen.getByRole('combobox')
    expect(screen.getByText('/ search · > commands')).toBeVisible()

    fireEvent.change(input, { target: { value: 'Alpha' } })
    expect(screen.queryByText('/ search · > commands')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(input).toHaveValue('')
    expect(screen.getByText('/ search · > commands')).toBeVisible()
  })

  it.each(['icon', 'hint', 'background'])(
    'focuses search when its %s is clicked',
    (target) => {
      renderAutocompleteSearch()

      const input = screen.getByRole('combobox')
      const field = screen.getByTestId('toolbar-search-input')
      const clicked =
        target === 'hint'
          ? screen.getByText('/ search · > commands')
          : target === 'icon'
            ? field.querySelector('[aria-hidden="true"]')!
            : field

      fireEvent.mouseDown(clicked)
      fireEvent.click(clicked)

      expect(input).toHaveFocus()
      expect(input).toHaveValue('')
      expect(input).toHaveAttribute('aria-expanded', 'true')
    },
  )

  it('reserves the lite controls when a Safari alert moves the open search', () => {
    const safari = jest.replaceProperty(browserCapabilities, 'isSafari', true)
    const bounds = jest
      .spyOn(HTMLDivElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ bottom: window.innerHeight - 136 } as DOMRect)
    try {
      renderAutocompleteSearch({ open: true, bottomInset: 44 })
      const list = screen.getByTestId('virtual-list')
      expect(list).toHaveStyle({ height: '80px' })

      bounds.mockReturnValue({ bottom: window.innerHeight - 104 } as DOMRect)
      act(() => safariState.showError(new Error('Tab close failed')))
      expect(list).toHaveStyle({ height: '48px' })

      bounds.mockReturnValue({ bottom: window.innerHeight - 136 } as DOMRect)
      act(() => safariState.dismissError())
      expect(list).toHaveStyle({ height: '80px' })
    } finally {
      bounds.mockRestore()
      safari.restore()
      act(() => safariState.dismissError())
    }
  })

  it.each([
    { view: 'full view', bottomInset: undefined, height: 108 },
    { view: 'lite popup', bottomInset: 64, height: 44 },
  ])(
    'fits the scrollable rows and padding in the $view',
    ({ bottomInset, height }) => {
      const bounds = jest
        .spyOn(HTMLDivElement.prototype, 'getBoundingClientRect')
        .mockReturnValue({ bottom: window.innerHeight - 120 } as DOMRect)
      try {
        renderAutocompleteSearch({
          open: true,
          bottomInset,
          options: Array.from({ length: 12 }, (_, index) => ({
            id: index + 1,
            title: `Tab ${index + 1}`,
            url: `https://example.com/${index + 1}`,
            groupId: -1,
            activate: jest.fn(),
          })),
        })

        expect(screen.getByRole('listbox')).toHaveStyle({
          paddingTop: '4px',
          paddingBottom: '8px',
        })
        const list = screen.getByTestId('virtual-list')
        expect(list).toHaveStyle({ height: `${height}px` })

        bounds.mockReturnValue({ bottom: window.innerHeight - 600 } as DOMRect)
        fireEvent(window, new Event('resize'))
        expect(list).toHaveStyle({ height: '480px' })
      } finally {
        bounds.mockRestore()
      }
    },
  )
})
