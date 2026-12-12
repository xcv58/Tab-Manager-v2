import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { observable, runInAction } from 'mobx'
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
  const store = {
    dragStore,
    userStore: { uiPreset: 'modern' },
    tabStore: {
      sources: [{ pinned: true }],
      selection: new Map([[1, { id: 1 }]]),
    },
  }
  render(
    <StoreContext.Provider value={store as any}>
      <DroppableTools showSearchResultMenu />
    </StoreContext.Provider>,
  )
  jest
    .spyOn(screen.getByRole('alert').parentElement!, 'getBoundingClientRect')
    .mockReturnValue({ height: 64 } as DOMRect)
  act(() => {
    window.dispatchEvent(new Event('resize'))
  })
  act(() => {
    runInAction(() => {
      dragStore.dragging = true
      dragStore.dropFailure = ''
    })
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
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
})

it('keeps search focused when a pending drop fails while typing', () => {
  const dragStore = observable({
    dropFailure: '',
    dismissDropFailure: jest.fn(),
  })
  const store = {
    dragStore,
    userStore: { uiPreset: 'modern' },
    tabStore: { selection: new Map([[1, { id: 1 }]]) },
  }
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
