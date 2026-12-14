import React from 'react'
import { withActionStore } from '__testutils__/actionStore'
import { render, screen } from '@testing-library/react'
import { useStore } from 'components/hooks/useStore'
import { AppThemeContext, darkAppTheme } from 'libs/appTheme'
import TabOption from '../TabOption'

jest.mock('components/ui/Tooltip', () => ({ children }) => <>{children}</>)
jest.mock('components/CloseButton', () => ({ onClick }) => (
  <button onClick={onClick}>close</button>
))
jest.mock('components/HighlightNode', () => ({ text }) => <>{text}</>)
jest.mock('components/RowActionSlot', () => ({ children }) => <>{children}</>)
jest.mock('components/RowActionRail', () => ({ children, tail }) => (
  <>
    {children}
    {tail}
  </>
))
jest.mock('components/Tab/ContainerOrGroupIndicator', () => () => null)
jest.mock('components/Tab/DuplicateMarker', () => () => null)
jest.mock('components/Tab/Icon', () => () => null)
jest.mock('components/Tab/TabTools', () => () => null)
jest.mock('components/hooks/useStore', () => ({
  useStore: jest.fn(),
}))

const mockUseStore = useStore as jest.Mock

const createTab = (overrides = {}) => ({
  id: 1,
  title: 'Docs tab',
  url: 'https://example.com/docs',
  groupId: -1,
  groupTitle: '',
  pinned: false,
  removing: false,
  remove: jest.fn(),
  ...overrides,
})

describe('AutocompleteSearch TabOption', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it.each([false, true])(
    'keeps the duplicate title and URL amber with contrast=%s',
    (increaseContrast) => {
      mockUseStore.mockReturnValue(
        withActionStore({
          searchStore: { query: 'docs' },
          userStore: {
            showUrl: true,
            uiPreset: 'classic',
            highlightDuplicatedTab: true,
            increaseContrast,
          },
        }),
      )
      const tab = createTab({ isDuplicated: true, duplicatedTabCount: 2 })
      render(
        <AppThemeContext.Provider value={darkAppTheme}>
          <TabOption tab={tab} />
        </AppThemeContext.Provider>,
      )
      const button = screen.getByText(tab.title).closest('button')
      expect(button).toHaveStyle({ color: '#ffbb55' })
      expect(button.querySelector('svg')).toBeNull()
      expect(button).toHaveAttribute(
        'aria-description',
        '2 tabs share this page',
      )
      expect(screen.getByText(tab.url).parentElement).toHaveStyle({
        color: '#ffbb55',
      })
    },
  )

  it.each([
    [false, '#53647c'],
    [true, '#334155'],
  ] as const)(
    'keeps ordinary URLs opaque with contrast=%s',
    (increaseContrast, color) => {
      mockUseStore.mockReturnValue(
        withActionStore({
          searchStore: { query: 'docs' },
          userStore: { showUrl: true, uiPreset: 'modern', increaseContrast },
        }),
      )
      const tab = createTab()
      render(<TabOption tab={tab} />)
      const url = screen.getByText(tab.url).parentElement
      expect(url).toHaveStyle({ color })
      expect(url).not.toHaveClass('opacity-75')
    },
  )

  it('renders ungrouped tabs without an inline group chip', () => {
    mockUseStore.mockReturnValue(
      withActionStore({
        searchStore: { query: '' },
        userStore: { showUrl: false, uiPreset: 'modern' },
        tabGroupStore: {
          hasTabGroupsApi: () => true,
          isNoGroupId: (groupId: number) => groupId === -1,
          getTabGroup: () => null,
        },
      }),
    )

    render(<TabOption tab={createTab()} />)

    expect(screen.getByText('Docs tab')).toBeInTheDocument()
    expect(
      screen.queryByTestId('search-tab-group-chip-1'),
    ).not.toBeInTheDocument()
  })

  it('renders the inline group chip for grouped tabs', () => {
    mockUseStore.mockReturnValue(
      withActionStore({
        searchStore: { query: '' },
        userStore: { showUrl: false, uiPreset: 'modern' },
        tabGroupStore: {
          hasTabGroupsApi: () => true,
          isNoGroupId: (groupId: number) => groupId === -1,
          getTabGroup: () => ({
            id: 42,
            color: 'blue',
            title: 'Docs group',
          }),
        },
      }),
    )

    render(
      <TabOption
        tab={createTab({
          id: 2,
          groupId: 42,
          groupTitle: 'Docs group',
        })}
      />,
    )

    expect(screen.getByTestId('search-tab-group-chip-2')).toHaveTextContent(
      'Docs group',
    )
    expect(screen.getByTestId('search-tab-group-chip-2')).toHaveStyle({
      backgroundColor: '#1a73e8',
      color: '#ffffff',
    })
  })
})
