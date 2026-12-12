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
    ['Use a regular window', undefined],
    [undefined, 'Unpin selected tabs before adding them to a group'],
    [undefined, 'Choose another group to move beside'],
  ])(
    'mutes an invalid member before hover and previews the reason (%s, %s)',
    (dropBlockedHint, groupHint) => {
      const dragStore = {
        dragging: true,
        getGroupEdgeMoveHint: () => groupHint,
        isNoGroupId: () => false,
        setDropPreviewTarget: jest.fn(),
      }
      const tab = {
        groupId: 7,
        win: { canDrop: true, dropBlockedHint },
        getBoundingClientRect: () => ({ top: 0, height: 42 }),
      }
      const { container } = render(
        <StoreContext.Provider value={{ dragStore } as any}>
          <DroppableTab tab={tab as any} />
        </StoreContext.Provider>,
      )
      const spec = mockUseDrop.mock.calls[0][0]
      expect(container.firstElementChild).toHaveAttribute(
        'data-drop-muted',
        'true',
      )
      expect(spec.canDrop()).toBe(false)
      spec.hover(
        {},
        { getClientOffset: () => ({ y: 1 }), getHandlerId: () => 'row' },
      )
      expect(dragStore.setDropPreviewTarget).toHaveBeenCalledWith({
        targetId: 'row',
        destination: 'tab',
        blockedHint: dropBlockedHint || groupHint,
      })
    },
  )

  it('keeps a midpoint drop on the previewed side when the indicator changes the wrapper', () => {
    const dragStore = {
      dragging: true,
      isNoGroupId: () => true,
      setDropPreviewTarget: jest.fn(),
      drop: jest.fn(),
      handleDrop: jest.fn(),
    }
    const tab = {
      id: 3,
      title: 'Notes',
      groupId: -1,
      win: { canDrop: true },
      getBoundingClientRect: () => ({ top: 10, height: 42 }),
    }
    const { container } = render(
      <StoreContext.Provider value={{ dragStore } as any}>
        <DroppableTab tab={tab as any} />
      </StoreContext.Provider>,
    )
    const wrapper = jest.spyOn(
      container.firstElementChild!,
      'getBoundingClientRect',
    )
    wrapper.mockReturnValue({ top: 10, height: 42 } as DOMRect)
    const spec = mockUseDrop.mock.calls[0][0]
    const monitor = {
      getClientOffset: () => ({ y: 31 }),
      getHandlerId: () => 'row',
    }
    act(() => spec.hover({}, monitor))
    expect(dragStore.setDropPreviewTarget).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Before Notes' }),
    )
    wrapper.mockReturnValue({ top: 8, height: 44 } as DOMRect)
    spec.drop({}, monitor)
    expect(dragStore.drop).toHaveBeenCalledWith(tab, true)
  })

  it.each([
    [7, 5, 'Before Pear'],
    [7, 37, 'After Pear'],
    [-1, 37, 'Add to Fruit'],
  ] as const)(
    'describes moving from group %s at y=%s as %s',
    (sourceGroupId, y, label) => {
      const dragStore = {
        dragging: true,
        isNoGroupId: () => false,
        getGroupEdgeMoveHint: () => undefined,
        getSingleGroupId: () => sourceGroupId,
        setDropPreviewTarget: jest.fn(),
      }
      const tab = {
        id: 3,
        title: 'Pear',
        groupId: 7,
        groupTitle: 'Fruit',
        win: { canDrop: true },
        getBoundingClientRect: () => ({ top: 0, height: 42 }),
      }
      render(
        <StoreContext.Provider
          value={
            {
              dragStore,
              tabStore: { sources: [{ groupId: sourceGroupId }] },
            } as any
          }
        >
          <DroppableTab tab={tab as any} />
        </StoreContext.Provider>,
      )
      const spec = mockUseDrop.mock.calls[0][0]
      act(() =>
        spec.hover(
          {},
          { getClientOffset: () => ({ y }), getHandlerId: () => 'row' },
        ),
      )
      expect(dragStore.setDropPreviewTarget).toHaveBeenCalledWith(
        expect.objectContaining({ label }),
      )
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
      const tab = {
        id: 3,
        groupId: -1,
        win: { canDrop: true },
        getBoundingClientRect: () => ({ top: 0, height: 40 }),
      }
      render(
        <StoreContext.Provider value={{ dragStore } as any}>
          <DroppableTab tab={tab as any} />
        </StoreContext.Provider>,
      )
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
