import React from 'react'
import { render } from '@testing-library/react'
import { StoreContext } from 'components/hooks/useStore'
import WindowDropZone from '../WindowDropZone'

const mockUseDrop = jest.fn()
const mockDrop = jest.fn()
let lastDropSpec: any = null

jest.mock('react-dnd', () => ({
  useDrop: (...args) => mockUseDrop(...args),
}))

describe('WindowDropZone', () => {
  beforeEach(() => {
    mockDrop.mockClear()
    mockUseDrop.mockReset()
    lastDropSpec = null
    mockUseDrop.mockImplementation((spec) => {
      lastDropSpec = spec
      return [{ canDrop: false, isOver: false }, mockDrop]
    })
  })

  it.each([
    ['top', 'beginning'],
    ['bottom', 'end'],
  ] as const)('uses the header move for the %s strip', (position, edge) => {
    const dragStore = {
      handleDrop: jest.fn(),
      moveSelectedTabsToWindowEdge: jest.fn(),
    }
    const win = {
      id: 7,
      canDrop: true,
      tabs: [{ id: 1 }, { id: 2 }],
    } as any
    const store = {
      dragStore,
    } as any

    render(
      <StoreContext.Provider value={store}>
        <WindowDropZone win={win} position={position} />
      </StoreContext.Provider>,
    )

    expect(lastDropSpec).not.toBeNull()
    lastDropSpec.drop({}, { didDrop: () => false })
    expect(dragStore.moveSelectedTabsToWindowEdge).toHaveBeenCalledWith(7, edge)
    lastDropSpec.drop({}, { didDrop: () => true })
    expect(dragStore.moveSelectedTabsToWindowEdge).toHaveBeenCalledTimes(1)
    win.dropBlockedHint = 'Use a regular window'
    expect(lastDropSpec.canDrop()).toBe(false)
  })

  it('names only a group that stays at the end of the window', () => {
    const dragStore = {
      setDropPreviewTarget: jest.fn(),
      isNoGroupId: (id: number) => id === -1,
    }
    const tabs = [
      { groupId: 8, groupTitle: 'Fruit', isSelected: false },
      { groupId: 9, groupTitle: 'Reading', isSelected: true },
      { groupId: 9, groupTitle: 'Reading', isSelected: true },
    ]
    render(
      <StoreContext.Provider value={{ dragStore } as any}>
        <WindowDropZone
          win={{ id: 7, tabs, canDrop: true } as any}
          position="bottom"
        />
      </StoreContext.Provider>,
    )
    const hover = () => lastDropSpec.hover({}, { getHandlerId: () => 'bottom' })
    hover()
    expect(dragStore.setDropPreviewTarget).toHaveBeenLastCalledWith(
      expect.objectContaining({ label: 'End of window, outside Fruit' }),
    )
    tabs[0].isSelected = true
    hover()
    expect(dragStore.setDropPreviewTarget).toHaveBeenLastCalledWith(
      expect.objectContaining({ label: undefined }),
    )
  })
})
