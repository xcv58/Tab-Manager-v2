import React from 'react'
import { act, render } from '@testing-library/react'
import { StoreContext } from 'components/hooks/useStore'
import DroppableTab from '../DroppableTab'

const mockUseDrop = jest.fn()
const mockDrop = jest.fn()

jest.mock('react-dnd', () => ({
  useDrop: (...args) => mockUseDrop(...args),
}))

jest.mock('../Tab', () => ({ className }) => (
  <div data-testid="tab-row" className={className} />
))

jest.mock('components/DropIndicator', () => ({ position }) => (
  <div data-testid={`drop-indicator-${position}`} />
))

describe('DroppableTab', () => {
  beforeEach(() => {
    mockDrop.mockClear()
    mockUseDrop.mockReset()
    mockUseDrop.mockReturnValue([{ canDrop: false, isOver: false }, mockDrop])
  })

  it.each([
    ['Use a regular window', false, 'Use a regular window'],
    [undefined, true, 'Unpin selected tabs before adding them to a group'],
  ])(
    'blocks invalid member drops and previews the reason (%s, pinned=%s)',
    (dropBlockedHint, draggingPins, hint) => {
      const dragStore = {
        dragging: true,
        draggingPins,
        isNoGroupId: () => false,
        setDropPreviewTarget: jest.fn(),
      }
      const tab = { groupId: 7, win: { canDrop: true, dropBlockedHint } }
      render(
        <StoreContext.Provider value={{ dragStore } as any}>
          <DroppableTab tab={tab as any} />
        </StoreContext.Provider>,
      )
      const spec = mockUseDrop.mock.calls[0][0]
      expect(spec.canDrop()).toBe(false)
      spec.hover(
        {},
        { getClientOffset: () => ({ y: 1 }), getHandlerId: () => 'row' },
      )
      expect(dragStore.setDropPreviewTarget).toHaveBeenCalledWith({
        targetId: 'row',
        destination: 'tab',
        blockedHint: hint,
      })
    },
  )

  it('does not change a nesting preview into a reorder when Tree Style Tab disconnects', () => {
    const env = jest.replaceProperty(process, 'env', {
      ...process.env,
      TARGET_BROWSER: 'firefox',
    })
    try {
      const blockedHint = 'Tree Style Tab is unavailable'
      const dragStore = {
        dragging: true,
        isNoGroupId: () => true,
        dropPreviewTarget: { destination: 'tree', tabId: 3, targetId: 'row' },
        getTreeDropPlan: () => ({ blockedHint }),
        setDropPreviewTarget: jest.fn(),
      }
      const tab = { id: 3, groupId: -1, win: { canDrop: true } }
      const { container } = render(
        <StoreContext.Provider value={{ dragStore } as any}>
          <DroppableTab tab={tab as any} />
        </StoreContext.Provider>,
      )
      jest
        .spyOn(container.firstElementChild!, 'getBoundingClientRect')
        .mockReturnValue({ top: 0, height: 40 } as DOMRect)
      const spec = mockUseDrop.mock.calls[0][0]
      const monitor = {
        getClientOffset: () => ({ y: 21 }),
        getHandlerId: () => 'row',
      }
      act(() => spec.hover({}, monitor))
      expect(spec.canDrop({}, monitor)).toBe(false)
      expect(dragStore.setDropPreviewTarget).toHaveBeenCalledWith({
        ...dragStore.dropPreviewTarget,
        blockedHint,
      })
    } finally {
      env.restore()
    }
  })

  it('attaches the drop connector through the ref lifecycle', () => {
    const store = {
      dragStore: {
        drop: jest.fn(),
      },
    } as any
    const tab = {
      win: {
        canDrop: true,
      },
    } as any

    const { rerender } = render(
      <StoreContext.Provider value={store}>
        <DroppableTab tab={tab} />
      </StoreContext.Provider>,
    )

    expect(
      mockDrop.mock.calls.filter(([node]) => node instanceof HTMLDivElement),
    ).toHaveLength(1)

    rerender(
      <StoreContext.Provider value={store}>
        <DroppableTab tab={tab} />
      </StoreContext.Provider>,
    )

    expect(
      mockDrop.mock.calls.filter(([node]) => node instanceof HTMLDivElement),
    ).toHaveLength(1)
  })
})
