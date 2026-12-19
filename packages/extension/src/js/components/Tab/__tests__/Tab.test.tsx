import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { observable, runInAction } from 'mobx'
import { StoreContext } from 'components/hooks/useStore'
import { ThemeContext } from 'components/hooks/useTheme'
import { createDemoWindow, createSampleTab } from 'demo/fixtures'
import Store from 'stores'
import Window from 'stores/Window'
import TabRow from '../Tab'

jest.mock('components/Tab/Icon', () => () => <div data-testid="tab-icon" />)
jest.mock('components/Tab/TabTools', () => () => (
  <div data-testid="tab-tools" />
))
jest.mock('components/Tab/TabContent', () => () => (
  <div data-testid="tab-content" />
))
jest.mock('components/CloseButton', () => () => (
  <button type="button">close</button>
))
jest.mock('components/RowActionSlot', () => ({ children }) => <>{children}</>)
jest.mock('components/RowActionRail', () => ({ children }) => <>{children}</>)
jest.mock('../DuplicateMarker', () => () => null)
jest.mock('../ContainerOrGroupIndicator', () => () => null)

describe('Tab', () => {
  it('skips rendering a matched row when only an offscreen title changes', () => {
    const store = new Store()
    const win = new Window(
      createDemoWindow(1, [
        { ...createSampleTab(11, 1, 0), title: 'Leaf one' },
        { ...createSampleTab(12, 1, 1), title: 'Leaf two' },
      ]),
      store,
    )
    store.windowStore.windows = [win]
    store.searchStore.query = store.searchStore._query = 'Leaf'
    const [visible, offscreen] = win.tabs
    const commit = jest.fn()
    render(
      <StoreContext.Provider value={store}>
        <React.Profiler id="row" onRender={commit}>
          <TabRow tab={visible} />
        </React.Profiler>
      </StoreContext.Provider>,
    )
    expect(visible.isMatched).toBe(true)
    commit.mockClear()
    act(() => {
      runInAction(() => {
        offscreen.title = 'Leaf three'
      })
    })
    expect(commit).not.toHaveBeenCalled()
    act(() => {
      runInAction(() => {
        visible.title = 'Branch'
      })
    })
    expect(visible.isMatched).toBe(false)
    expect(commit).toHaveBeenCalled()
  })

  it('focuses and reveals the row when the observable focus request changes', () => {
    const focus = jest.spyOn(HTMLElement.prototype, 'focus')
    const scrollIntoView = jest.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    })

    const store = {
      dragStore: {
        dragging: false,
      },
      userStore: {
        uiPreset: 'modern',
        highlightDuplicatedTab: true,
      },
      searchStore: observable({
        typing: false,
      }),
      focusStore: {
        shouldRevealNode: jest.fn(() => true),
      },
      tabGroupStore: {
        isNoGroupId: jest.fn(() => true),
      },
    } as any
    const tab = observable({
      id: 1,
      groupId: -1,
      cookieStoreId: '',
      active: false,
      className: '',
      isFocused: false,
      focusRequestId: 0,
      isDuplicated: true,
      duplicatedTabCount: 2,
      isMatched: true,
      isSelected: false,
      pinned: false,
      shouldHighlight: false,
      shouldMoveDomFocus: true,
      shouldRevealOnFocus: false,
      removing: false,
      hover: jest.fn(),
      unhover: jest.fn(),
      remove: jest.fn(),
      setNodeRef: jest.fn(),
      win: {
        lastFocused: true,
        tabs: [{ id: 1 }, { id: 2 }],
      },
    }) as any

    render(
      <StoreContext.Provider value={store}>
        <ThemeContext.Provider value={false}>
          <TabRow tab={tab} />
        </ThemeContext.Provider>
      </StoreContext.Provider>,
    )

    act(() => {
      runInAction(() => {
        tab.isFocused = true
        tab.focusRequestId = 1
        tab.shouldRevealOnFocus = true
      })
    })

    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    const row = screen.getByTestId('tab-row-1')
    expect(row).toHaveFocus()
    expect(row).toHaveAttribute('aria-description', '2 tabs share this page')
    act(() => {
      runInAction(() => {
        tab.isDuplicated = false
        tab.duplicatedTabCount = 1
      })
    })
    expect(row).not.toHaveAttribute('aria-description')
    expect(store.focusStore.shouldRevealNode).toHaveBeenCalledWith(
      screen.getByTestId('tab-row-1'),
    )
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'nearest',
      inline: 'nearest',
    })

    // Switching popup modes can remount a focused row behind Settings.
    // A new focus request must not pull keyboard focus out of that dialog.
    store.userStore.dialogOpen = true
    const dialogInput = document.createElement('input')
    document.body.appendChild(dialogInput)
    dialogInput.focus()
    act(() => {
      runInAction(() => {
        tab.focusRequestId = 2
      })
    })
    expect(dialogInput).toHaveFocus()
    dialogInput.remove()
  })

  it('clears hover state when the row unmounts', () => {
    const unhover = jest.fn()
    const store = {
      dragStore: {
        dragging: false,
      },
      userStore: {
        uiPreset: 'modern',
      },
      searchStore: observable({
        typing: false,
      }),
      focusStore: {
        shouldRevealNode: jest.fn(() => false),
      },
      tabGroupStore: {
        isNoGroupId: jest.fn(() => true),
      },
    } as any
    const tab = observable({
      id: 1,
      groupId: -1,
      cookieStoreId: '',
      active: false,
      isFocused: false,
      focusRequestId: 0,
      isMatched: true,
      isSelected: false,
      pinned: false,
      shouldHighlight: false,
      shouldMoveDomFocus: true,
      shouldRevealOnFocus: false,
      removing: false,
      hover: jest.fn(),
      unhover,
      remove: jest.fn(),
      setNodeRef: jest.fn(),
      win: {
        lastFocused: true,
        tabs: [{ id: 1 }, { id: 2 }],
      },
    }) as any

    const { unmount } = render(
      <StoreContext.Provider value={store}>
        <ThemeContext.Provider value={false}>
          <TabRow tab={tab} />
        </ThemeContext.Provider>
      </StoreContext.Provider>,
    )

    unmount()

    expect(unhover).toHaveBeenCalledTimes(1)
  })

  it('renders the shared active indicator as a 3px by 25px pill', () => {
    const store = {
      dragStore: {
        dragging: false,
      },
      userStore: {
        uiPreset: 'modern',
      },
      searchStore: observable({
        typing: false,
      }),
      focusStore: {
        shouldRevealNode: jest.fn(() => false),
      },
      tabGroupStore: {
        isNoGroupId: jest.fn(() => true),
      },
    } as any
    const tab = observable({
      id: 2,
      groupId: -1,
      cookieStoreId: '',
      active: true,
      isFocused: false,
      focusRequestId: 0,
      isMatched: true,
      isSelected: false,
      pinned: false,
      shouldHighlight: false,
      shouldMoveDomFocus: true,
      shouldRevealOnFocus: false,
      removing: false,
      hover: jest.fn(),
      unhover: jest.fn(),
      remove: jest.fn(),
      setNodeRef: jest.fn(),
      win: {
        lastFocused: true,
        tabs: [{ id: 1 }, { id: 2 }],
      },
    }) as any

    render(
      <StoreContext.Provider value={store}>
        <ThemeContext.Provider value={false}>
          <TabRow tab={tab} />
        </ThemeContext.Provider>
      </StoreContext.Provider>,
    )

    const indicator = screen.getByTestId('tab-active-indicator-2')

    expect(indicator).toHaveStyle({
      left: '1px',
      width: '3px',
      height: '25px',
    })
    expect(indicator).toHaveClass('rounded-full')
  })

  it('applies highlighted hover between selected and active precedence', () => {
    const store = {
      dragStore: {
        dragging: false,
      },
      userStore: {
        uiPreset: 'classic',
        increaseContrast: true,
      },
      searchStore: observable({
        typing: false,
      }),
      focusStore: {
        shouldRevealNode: jest.fn(() => false),
      },
      tabGroupStore: {
        isNoGroupId: jest.fn(() => true),
      },
    } as any
    const tab = observable({
      id: 3,
      groupId: -1,
      cookieStoreId: '',
      active: false,
      isFocused: false,
      isHovered: true,
      focusRequestId: 0,
      isMatched: true,
      isSelected: false,
      pinned: false,
      shouldHighlight: false,
      shouldMoveDomFocus: true,
      shouldRevealOnFocus: false,
      removing: false,
      hover: jest.fn(),
      unhover: jest.fn(),
      remove: jest.fn(),
      setNodeRef: jest.fn(),
      win: {
        lastFocused: true,
        tabs: [{ id: 3 }, { id: 4 }],
      },
    }) as any

    render(
      <StoreContext.Provider value={store}>
        <ThemeContext.Provider value={true}>
          <TabRow tab={tab} />
        </ThemeContext.Provider>
      </StoreContext.Provider>,
    )

    const row = screen.getByTestId('tab-row-3')

    expect(row).toHaveStyle({ backgroundColor: '#1f2937' })

    act(() => {
      runInAction(() => {
        tab.shouldHighlight = true
      })
    })

    expect(row).toHaveStyle({ backgroundColor: '#3c526e' })

    act(() => {
      runInAction(() => {
        tab.isHovered = false
      })
    })

    expect(row).toHaveStyle({ backgroundColor: '#374b64' })

    act(() => {
      runInAction(() => {
        tab.isHovered = true
        tab.isSelected = true
      })
    })

    expect(row).toHaveStyle({ backgroundColor: '#3e5470' })
  })
})
