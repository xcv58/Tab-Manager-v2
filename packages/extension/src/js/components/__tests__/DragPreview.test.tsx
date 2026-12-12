import React from 'react'
import { render, screen } from '@testing-library/react'
import { StoreContext } from 'components/hooks/useStore'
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
