import React from 'react'
import { withActionStore } from '__testutils__/actionStore'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { AppThemeContext, darkAppTheme, lightAppTheme } from 'libs/appTheme'
import { StoreContext } from 'components/hooks/useStore'
import GroupRow from '../GroupRow'

const mockUseDrop = jest.fn()
const mockDrop = jest.fn()
const mockGroupEditor = jest.fn()
let lastDropSpec: any = null

jest.mock('react-dnd', () => ({
  useDrop: (...args) => mockUseDrop(...args),
}))
jest.mock('../GroupEditorPopover', () => (props: { initialTitle: string }) => {
  mockGroupEditor(props)
  return null
})
jest.mock('../GroupDragHandle', () => () => (
  <div data-testid="group-drag-handle" />
))
jest.mock(
  'components/CloseButton',
  () =>
    ({ size: _size, tone: _tone, ...props }) => (
      <button type="button" data-testid="close-button" {...props} />
    ),
)
jest.mock('components/RowActionRail', () => ({ children }) => (
  <div>{children}</div>
))
jest.mock('components/RowActionSlot', () => ({ children }) => (
  <div>{children}</div>
))
jest.mock(
  'components/ControlIconButton',
  () =>
    ({ controlSize: _controlSize, ...props }) => (
      <button type="button" {...props} />
    ),
)
jest.mock('components/DropIndicator', () => () => null)

const mockHeaderRect = (node: HTMLDivElement) => {
  Object.defineProperty(node, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      top: 0,
      left: 0,
      right: 200,
      bottom: 40,
      width: 200,
      height: 40,
      x: 0,
      y: 0,
      toJSON: () => {},
    }),
  })
}

const renderGroupRow = (
  dragSource: 'tab-row' | 'group-header',
  dropAt: any,
  searchStoreOverrides = {},
  dragging = true,
  group: { title?: string } = { title: 'My group' },
  theme = lightAppTheme,
) => {
  const groupRow = {
    isFocused: false,
    focusRequestId: 0,
    shouldMoveDomFocus: true,
    shouldRevealOnFocus: false,
    setNodeRef: jest.fn(),
    groupId: 100,
    windowId: 1,
  }
  const store = withActionStore({
    tabGroupStore: {
      getTabGroup: jest.fn(() => ({
        id: 100,
        color: 'blue',
        ...group,
        collapsed: false,
      })),
      getTabsForGroup: jest.fn(() => [
        { id: 1, index: 0 },
        { id: 2, index: 1 },
      ]),
      toggleCollapsed: jest.fn(),
      canMutateGroups: jest.fn(() => true),
    },
    searchStore: {
      _query: '',
      queryActive: false,
      tabHighlightQuery: '',
      tabHighlightMatchMode: 'none',
      ...searchStoreOverrides,
    },
    windowStore: {
      getDuplicateTabsToRemoveCount: jest.fn(() => 0),
      windows: [{ id: 1, canDrop: true }],
    },
    dragStore: {
      dragging,
      dragSource,
      dropAt,
      handleDrop: jest.fn(),
      movingWholeGroups: dragSource === 'group-header',
      wholeSelectedGroupIds: new Set([200]),
      getGroupEdgeMoveHint: jest.fn(),
      moveSelectedTabsToGroupEdge: jest.fn(),
    },
    focusStore: {
      focus: jest.fn(),
      shouldRevealNode: jest.fn(() => false),
    },
    userStore: {
      uiPreset: 'modern',
    },
    tabStore: {
      selection: new Map([[3, { id: 3, groupId: 200 }]]),
      sources: [{ id: 3, groupId: 200 }],
    },
  } as any)
  const row = {
    kind: 'group' as const,
    groupId: 100,
    windowId: 1,
    color: 'blue',
    collapsed: false,
    tabIds: [1, 2],
    matchedCount: 2,
    title: group.title || 'Unnamed group',
  }
  const win = {
    id: 1,
    getGroupRow: jest.fn(() => groupRow),
  } as any

  render(
    <StoreContext.Provider value={store}>
      <AppThemeContext.Provider value={theme}>
        <GroupRow row={row} win={win} />
      </AppThemeContext.Provider>
    </StoreContext.Provider>,
  )

  const dropNode = screen.getByTestId('tab-group-header-100') as HTMLDivElement
  mockHeaderRect(dropNode)
  return {
    groupRow,
    dropNode,
    dropAt,
    getDuplicateCount: store.windowStore.getDuplicateTabsToRemoveCount,
    focus: store.focusStore.focus,
    moveToEdge: store.dragStore.moveSelectedTabsToGroupEdge,
  }
}

describe('GroupRow', () => {
  beforeEach(() => {
    mockDrop.mockClear()
    mockGroupEditor.mockClear()
    mockUseDrop.mockReset()
    lastDropSpec = null
    mockUseDrop.mockImplementation((spec) => {
      lastDropSpec = spec
      return [{ canDrop: true, isOver: false }, mockDrop]
    })
  })

  it.each([
    [{}, ''],
    [{ title: 'Unnamed group' }, 'Unnamed group'],
  ] as const)(
    'uses the saved group title in the editor for %j',
    (group, initialTitle) => {
      renderGroupRow('tab-row', jest.fn(), {}, false, group)

      expect(mockGroupEditor).toHaveBeenLastCalledWith(
        expect.objectContaining({ initialTitle }),
      )
    },
  )

  it('keeps native toggle focus while syncing logical focus state', () => {
    const focus = jest.fn()
    const groupRow = {
      isFocused: false,
      focusRequestId: 0,
      shouldMoveDomFocus: true,
      shouldRevealOnFocus: false,
      setNodeRef: jest.fn(),
      groupId: 100,
      windowId: 1,
    }
    const store = withActionStore({
      tabGroupStore: {
        getTabGroup: jest.fn(() => ({
          id: 100,
          color: 'blue',
          title: 'My group',
          collapsed: false,
        })),
        getTabsForGroup: jest.fn(() => [{ id: 1 }, { id: 2 }]),
        toggleCollapsed: jest.fn(),
        canMutateGroups: jest.fn(() => true),
      },
      searchStore: {
        _query: '',
        queryActive: false,
        tabHighlightQuery: '',
        tabHighlightMatchMode: 'none',
      },
      windowStore: {
        getDuplicateTabsToRemoveCount: jest.fn(() => 0),
        windows: [{ id: 1, canDrop: true }],
      },
      dragStore: {
        dragging: false,
        dragSource: null,
        dropAt: jest.fn(),
      },
      focusStore: {
        focus,
        shouldRevealNode: jest.fn(() => false),
      },
      userStore: {
        uiPreset: 'modern',
      },
    } as any)
    const row = {
      kind: 'group' as const,
      groupId: 100,
      windowId: 1,
      color: 'blue',
      collapsed: false,
      tabIds: [1, 2],
      matchedCount: 2,
      title: 'My group',
    }
    const win = {
      id: 1,
      getGroupRow: jest.fn(() => groupRow),
    } as any

    render(
      <StoreContext.Provider value={store}>
        <AppThemeContext.Provider value={lightAppTheme}>
          <GroupRow row={row} win={win} />
        </AppThemeContext.Provider>
      </StoreContext.Provider>,
    )

    fireEvent.focus(screen.getByTestId('tab-group-toggle-100'))

    expect(focus).toHaveBeenCalledWith(groupRow, {
      origin: 'keyboard',
      reveal: false,
      moveDomFocus: false,
    })
  })

  it.each(['beginning', 'end'])('adds tabs at the group %s target', (edge) => {
    const dropAt = jest.fn()
    const { moveToEdge } = renderGroupRow('tab-row', dropAt)
    const spec = mockUseDrop.mock.calls[edge === 'beginning' ? 0 : 1][0]
    expect(screen.getByTestId(`group-header-drop-${edge}-100`)).toHaveAttribute(
      'aria-label',
      `Add 1 tab to ${edge} of My group`,
    )
    spec.drop({}, { didDrop: () => false })
    expect(moveToEdge).toHaveBeenCalledWith(100, edge)
    expect(dropAt).not.toHaveBeenCalled()
  })

  it.each(['Group actions', 'Close all tabs in this group'])(
    'syncs group focus from %s without moving native button focus',
    (name) => {
      const { groupRow, focus } = renderGroupRow('tab-row', jest.fn())
      const button = screen.getByRole('button', { name })

      act(() => button.focus())

      expect(button).toHaveFocus()
      expect(focus).toHaveBeenCalledWith(groupRow, {
        origin: 'keyboard',
        reveal: false,
        moveDomFocus: false,
      })
    },
  )

  it.each([
    ['light', lightAppTheme, lightAppTheme.palette.danger.activeColor],
    ['dark', darkAppTheme, darkAppTheme.palette.danger.hoverColor],
  ] as const)(
    'uses the %s danger color for closing duplicates',
    (_, theme, color) => {
      const { getDuplicateCount } = renderGroupRow(
        'tab-row',
        jest.fn(),
        {},
        false,
        undefined,
        theme,
      )
      getDuplicateCount.mockReturnValue(1)
      fireEvent.click(screen.getByRole('button', { name: 'Group actions' }))

      expect(
        screen.getByTestId('tab-group-menu-clean-duplicates-100'),
      ).toHaveStyle({
        color,
      })
    },
  )

  it('keeps the destination group focused when Escape returns to its actions button', () => {
    const { groupRow, focus } = renderGroupRow('tab-row', jest.fn(), {}, false)
    const button = screen.getByRole('button', { name: 'Group actions' })
    act(() => button.focus())
    fireEvent.click(button)

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.keyUp(screen.getByRole('menu'), { key: 'Escape' })

    expect(button).toHaveFocus()
    expect(focus).toHaveBeenLastCalledWith(groupRow, {
      origin: 'keyboard',
      reveal: false,
      moveDomFocus: false,
    })
  })

  it('preserves the reveal request when logical navigation focuses the group header', () => {
    const { groupRow, dropNode, focus } = renderGroupRow('tab-row', jest.fn())
    groupRow.isFocused = true
    groupRow.shouldRevealOnFocus = true

    fireEvent.focus(dropNode)

    expect(focus).not.toHaveBeenCalled()
    expect(groupRow.shouldRevealOnFocus).toBe(true)
  })

  it('highlights a matching group title with the active search phase', () => {
    renderGroupRow('tab-row', jest.fn(), {
      tabHighlightQuery: 'group',
      tabHighlightMatchMode: 'contiguous',
    })

    const highlight = screen
      .getByTestId('tab-group-title-100')
      .querySelector('[data-search-highlight="contiguous"]')
    expect(highlight).toHaveTextContent('group')
  })

  it('labels whole-group targets Before/After without implying a merge', () => {
    const dropAt = jest.fn()
    const { moveToEdge } = renderGroupRow('group-header', dropAt)
    expect(
      screen.getByTestId('group-header-drop-beginning-100'),
    ).toHaveAttribute('aria-label', 'Move 1 group before My group')
    expect(screen.getByTestId('group-header-drop-end-100')).toHaveAttribute(
      'aria-label',
      'Move 1 group after My group',
    )
    lastDropSpec.drop({}, { didDrop: () => false })
    expect(moveToEdge).toHaveBeenCalledWith(100, 'end')
    expect(dropAt).not.toHaveBeenCalled()
  })
})
