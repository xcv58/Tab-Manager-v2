import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { observable, runInAction } from 'mobx'
import { withActionStore } from '__testutils__/actionStore'
import { StoreContext } from 'components/hooks/useStore'
import DroppableTools from '../DroppableTools'

jest.mock('react-dnd', () => ({
  useDrop: () => [{ draggingTab: false }, jest.fn()],
}))
jest.mock('../Tools', () => () => <input aria-label="Search" />)
jest.mock('../CloseButton', () => () => null)

it('reserves the wrapped alert height through an immediate retry drag', () => {
  const dragStore = observable({
    dragging: false,
    dropFailure: 'Unpin selected tabs before adding them to a group',
    dismissDropFailure: jest.fn(),
    wholeSelectedGroupIds: new Set(),
  })
  const store = withActionStore({
    dragStore,
    userStore: { uiPreset: 'modern' },
    tabStore: {
      sources: [{ pinned: true }],
      selection: new Map([[1, { id: 1 }]]),
    },
  })
  render(
    <StoreContext.Provider value={store as any}>
      <main>
        <DroppableTools showSearchResultMenu />
      </main>
    </StoreContext.Provider>,
  )
  jest
    .spyOn(screen.getByRole('alert').parentElement!, 'getBoundingClientRect')
    .mockReturnValue({ height: 64, bottom: 100 } as DOMRect)
  act(() => {
    window.dispatchEvent(new Event('resize'))
  })
  const workspace = screen.getByRole('main')
  expect(workspace.style.getPropertyValue('--drop-alert-bottom')).toBe('100px')
  act(() => {
    runInAction(() => {
      dragStore.dragging = true
      dragStore.dropFailure = ''
    })
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(workspace.style.getPropertyValue('--drop-alert-bottom')).toBe('')
  expect(workspace.style.getPropertyValue('--drop-alert-height')).toBe('64px')
  expect(screen.getByTestId('new-window-drop-target').style.height).toContain(
    '64px',
  )
  act(() => {
    runInAction(() => {
      dragStore.dragging = false
    })
  })
  act(() => {
    runInAction(() => {
      dragStore.dragging = true
    })
  })
  expect(screen.getByTestId('new-window-drop-target').style.height).toBe('')
  expect(workspace.style.getPropertyValue('--drop-alert-height')).toBe('')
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
