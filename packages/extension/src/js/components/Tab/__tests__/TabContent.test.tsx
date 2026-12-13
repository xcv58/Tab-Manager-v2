import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { StoreContext } from 'components/hooks/useStore'
import { ThemeContext } from 'components/hooks/useTheme'
import TabContent from '../TabContent'

jest.mock('components/Tab/Url', () => () => null)
jest.mock(
  'components/HighlightNode',
  () =>
    ({ text }) =>
      text,
)
jest.mock('components/ui/Tooltip', () => ({ children, title }) => (
  <>
    {children}
    {title}
  </>
))

describe('TabContent', () => {
  it.each([
    ['classic', true, true, true, true, 'rgb(255, 209, 102)', true],
    ['classic', true, false, true, true, 'rgb(255, 209, 102)', false],
    ['classic', false, true, true, true, 'rgb(153, 27, 27)', true],
    ['classic', true, true, false, true, '', false],
    ['classic', true, true, true, false, '', false],
    ['modern', true, true, true, true, '', false],
  ] as const)(
    '%s dark=%s contrast=%s mark=%s duplicate=%s',
    (
      uiPreset,
      dark,
      increaseContrast,
      highlightDuplicatedTab,
      isDuplicated,
      color,
      icon,
    ) => {
      const store = {
        userStore: {
          uiPreset,
          increaseContrast,
          highlightDuplicatedTab,
          showUrl: false,
          showTabIcon: false,
        },
        hoverStore: { hovered: false, hideTooltip: jest.fn() },
        dragStore: { dragging: false },
      } as any
      const tab = {
        id: 1,
        title: 'My tab',
        isMatched: true,
        isDuplicated,
        duplicatedTabCount: isDuplicated ? 2 : 1,
      } as any

      render(
        <StoreContext.Provider value={store}>
          <ThemeContext.Provider value={dark}>
            <TabContent tab={tab} />
          </ThemeContext.Provider>
        </StoreContext.Provider>,
      )

      const button = screen.getByRole('button', { name: 'My tab' })
      expect(button.style.color).toBe(color)
      expect(Boolean(screen.queryByTestId('classic-duplicate-icon'))).toBe(icon)
      expect(button.getAttribute('aria-description')).toBe(
        isDuplicated && highlightDuplicatedTab
          ? '2 tabs share this page'
          : null,
      )
    },
  )

  it('limits URL presentation without changing the URL and restores the full display', () => {
    const url = `https://example.com/?data=${'long-query-value'.repeat(100)}`
    const userStore = {
      showUrl: false,
      showTabTooltip: true,
      highlightDuplicatedTab: false,
      uiPreset: 'modern',
      tabTooltipUrlLines: 3,
    } as any
    const store = {
      userStore,
      hoverStore: {
        hovered: true,
        hoveredTabId: 1,
        hoveredSurface: 'list',
        hideTooltip: jest.fn(),
      },
      dragStore: { dragging: false },
    } as any
    const tab = {
      id: 1,
      title: 'Long URL tab',
      url,
      activate: jest.fn(),
      focus: jest.fn(),
      isFocused: false,
      isHovered: true,
      duplicatedTabCount: 0,
      isDuplicated: false,
      isMatched: true,
      query: '',
      removing: false,
      remove: jest.fn(),
    } as any
    const { unmount } = render(
      <StoreContext.Provider value={store}>
        <TabContent tab={tab} />
      </StoreContext.Provider>,
    )
    expect(screen.getByTestId('tab-tooltip-url').textContent).toBe(url)
    expect(screen.getByTestId('tab-tooltip-url')).toHaveClass('line-clamp-3')
    expect(tab.url).toBe(url)
    unmount()
    userStore.tabTooltipUrlLines = 'full'
    render(
      <StoreContext.Provider value={store}>
        <TabContent tab={tab} />
      </StoreContext.Provider>,
    )
    expect(screen.getByTestId('tab-tooltip-url').textContent).toBe(url)
    expect(screen.getByTestId('tab-tooltip-url')).not.toHaveClass(
      'line-clamp-3',
    )
  })

  it('keeps native button focus when the tab content receives keyboard focus', () => {
    const focus = jest.fn()
    const store = {
      hoverStore: {
        hovered: true,
        hideTooltip: jest.fn(),
      },
      dragStore: {
        dragging: false,
      },
      userStore: {
        showUrl: false,
        highlightDuplicatedTab: false,
        uiPreset: 'modern',
      },
    } as any

    render(
      <StoreContext.Provider value={store}>
        <TabContent
          tab={{
            title: 'Keyboard focus tab',
            url: 'https://example.com',
            focus,
            activate: jest.fn(),
            isFocused: false,
            isHovered: false,
            duplicatedTabCount: 0,
            isDuplicated: false,
            isMatched: true,
            query: '',
            removing: false,
            remove: jest.fn(),
          }}
        />
      </StoreContext.Provider>,
    )

    fireEvent.focus(screen.getByRole('button', { name: 'Keyboard focus tab' }))

    expect(focus).toHaveBeenCalledWith({
      origin: 'keyboard',
      reveal: false,
      moveDomFocus: false,
    })
  })
})
