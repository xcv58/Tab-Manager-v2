import React from 'react'
import { render, screen } from '@testing-library/react'
import { StoreContext } from 'components/hooks/useStore'
import { namedDragLabel } from 'libs/dragPreview'
import DragPreview from '../DragPreview'

jest.mock('react-dnd', () => ({
  useDragDropManager: () => ({
    getMonitor: () => ({ getTargetIds: () => ['row'] }),
  }),
  useDragLayer: (collect) => collect(),
}))

it.each(['Before Fruit', 'After Fruit'])(
  'keeps the %s direction alongside the split pin warning',
  (label) => {
    const warning = 'Pinned and unpinned tabs move separately'
    const store = {
      userStore: { uiPreset: 'modern' },
      tabStore: {
        selection: new Map([
          [1, {}],
          [2, {}],
        ]),
      },
      dragStore: {
        dropPreviewTarget: { targetId: 'row', groupId: 7, label },
        pinDropBoundary: { split: true, label: warning },
      },
    }
    render(
      <StoreContext.Provider value={store as any}>
        <DragPreview />
      </StoreContext.Provider>,
    )
    expect(screen.getByText(label)).toBeVisible()
    expect(screen.getByText(warning)).toBeVisible()
  },
)

it.each(['の前', 'の後'])(
  'keeps the direction %s outside the truncated destination name',
  (suffix) => {
    const name = '長いタイトル{group}'.repeat(20)
    const store = {
      userStore: { uiPreset: 'modern' },
      tabStore: { selection: new Map([[1, {}]]) },
      dragStore: {
        dropPreviewTarget: {
          targetId: 'row',
          ...namedDragLabel('{tab}' + suffix, name),
        },
      },
    }
    render(
      <StoreContext.Provider value={store as any}>
        <DragPreview />
      </StoreContext.Provider>,
    )
    expect(screen.getByText(name)).toHaveClass('truncate')
    expect(screen.getByText(suffix)).toBeVisible()
    expect(screen.getByTestId('drag-action-preview')).toHaveTextContent(
      name + suffix,
    )
  },
)
