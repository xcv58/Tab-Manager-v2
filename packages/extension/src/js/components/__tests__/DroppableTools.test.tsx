import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { observable, runInAction } from 'mobx'
import { withActionStore } from '__testutils__/actionStore'
import { StoreContext } from 'components/hooks/useStore'
import DropNotification from '../Toolbar/DropNotification'
import DroppableTools from '../DroppableTools'

jest.mock('react-dnd', () => ({
  useDrop: () => [{ draggingTab: false }, jest.fn()],
}))
jest.mock('../Tools', () => ({ autoFocus }: { autoFocus?: boolean }) => (
  <input aria-label="Search" autoFocus={autoFocus} />
))
jest.mock('../CloseButton', () => () => null)

it('keeps the full new-window instruction accessible with a compact group label', () => {
  const store = withActionStore({
    dragStore: { dragging: true, wholeSelectedGroupIds: new Set([42]) },
    userStore: { uiPreset: 'modern' },
    tabStore: {
      sources: [{ id: 1 }, { id: 2 }],
      selection: new Map([
        [1, { id: 1 }],
        [2, { id: 2 }],
      ]),
    },
  })
  render(
    <StoreContext.Provider value={store as any}>
      <DroppableTools showSearchResultMenu />
    </StoreContext.Provider>,
  )
  expect(screen.getByTestId('new-window-drop-target')).toHaveAccessibleName(
    'Drop to create a new window',
  )
  expect(screen.getByText('New window')).toBeInTheDocument()
  expect(screen.getByTestId('drag-selection-count')).toHaveTextContent(
    '1 group · 2 tabs',
  )
})

it('only focuses search on open, not when it returns after a drag', () => {
  const dragStore = observable({
    dragging: false,
    wholeSelectedGroupIds: new Set<number>(),
  })
  const store = withActionStore({
    dragStore,
    userStore: { uiPreset: 'modern', autoFocusSearch: true },
    tabStore: { sources: [{ id: 1 }], selection: new Map([[1, { id: 1 }]]) },
  })
  render(
    <StoreContext.Provider value={store as any}>
      <DroppableTools showSearchResultMenu />
    </StoreContext.Provider>,
  )
  expect(screen.getByRole('textbox')).toHaveFocus()
  act(() => {
    runInAction(() => {
      dragStore.dragging = true
    })
  })
  expect(screen.getByTestId('new-window-drop-target')).toBeVisible()
  act(() => {
    runInAction(() => {
      dragStore.dragging = false
    })
  })
  expect(screen.getByRole('textbox')).not.toHaveFocus()
})

it('keeps search focused when a pending drop fails while typing', () => {
  const dragStore = observable({
    dropFailure: '',
    dismissDropFailure: jest.fn(),
  })
  const store = withActionStore({
    dragStore,
    userStore: { uiPreset: 'modern' },
    tabStore: { selection: new Map([[1, { id: 1 }]]) },
  })
  render(
    <StoreContext.Provider value={store as any}>
      <DroppableTools showSearchResultMenu />
      <DropNotification />
    </StoreContext.Provider>,
  )
  const search = screen.getByRole('textbox')
  search.focus()
  act(() => {
    runInAction(() => {
      dragStore.dropFailure = 'Could not move tabs. Please try again.'
    })
  })
  expect(screen.getByRole('alert')).toHaveTextContent(dragStore.dropFailure)
  expect(search).toHaveFocus()
})

it('keeps the warning until retry can open the destination picker', () => {
  const dragStore = {
    dropFailure: 'Could not move tabs. Please try again.',
    dismissDropFailure: jest.fn(),
  }
  const store = withActionStore({
    dragStore,
    userStore: { uiPreset: 'modern' },
    tabStore: { selection: new Map([[1, { id: 1 }]]) },
  })
  const { actionStore } = store
  runInAction(() => {
    actionStore.busy = true
  })
  render(
    <StoreContext.Provider value={store}>
      <DroppableTools showSearchResultMenu />
      <DropNotification />
    </StoreContext.Provider>,
  )
  const retry = screen.getByRole('button', { name: 'Try again' })
  expect(retry).toBeDisabled()
  fireEvent.click(retry)
  expect(dragStore.dismissDropFailure).not.toHaveBeenCalled()
  act(() => {
    runInAction(() => {
      actionStore.busy = false
    })
  })
  expect(retry).toBeEnabled()
  store.userStore.dialogOpen = true
  fireEvent.click(retry)
  expect(dragStore.dismissDropFailure).not.toHaveBeenCalled()
  store.userStore.dialogOpen = false
  fireEvent.click(retry)
  expect(actionStore.paletteOpen).toBe(true)
  expect(actionStore.choosingDestination).toBe(true)
  expect(dragStore.dismissDropFailure).toHaveBeenCalledTimes(1)
})
