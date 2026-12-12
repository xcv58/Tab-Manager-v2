import React from 'react'
import { runInAction } from 'mobx'
import { withActionStore } from '__testutils__/actionStore'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as StoreHook from 'components/hooks/useStore'
import TabMenu from '../TabMenu'
import DragStore from 'stores/DragStore'

describe('TabMenu', () => {
  beforeEach(() => {
    const store = withActionStore({
      tabGroupStore: undefined,
      tabStore: { selection: new Map() },
      focusStore: { focus: jest.fn() },
    } as any)
    store.dragStore = new DragStore(store)
    jest.spyOn(StoreHook, 'useStore').mockReturnValue(store)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  const createTab = (overrides: Partial<any> = {}) => ({
    id: 42,
    groupId: -1,
    pinned: false,
    togglePin: jest.fn(),
    remove: jest.fn(),
    closeOtherTabs: jest.fn(),
    win: { canDrop: true, tabs: [{ id: 42 }, { id: 99 }] },
    sameDomainTabs: [{ id: 42 }, { id: 99 }],
    groupTab: jest.fn(),
    duplicatedTabCount: 1,
    closeDuplicatedTab: jest.fn(),
    isSelected: false,
    ...overrides,
  })

  it('keeps a search-owned tab menu open through Strict Mode effect replay', () => {
    const { actionStore } = StoreHook.useStore()
    const tab = createTab()
    const key = `search-tab-${tab.id}`
    const menu = {
      key,
      element: document.createElement('button'),
      searchTab: tab,
    }
    runInAction(() => {
      actionStore.menu = menu
      actionStore.menuAnchors.set(key, menu)
    })

    render(
      <React.StrictMode>
        <TabMenu tab={tab} menuKey={key} hideTrigger />
      </React.StrictMode>,
    )

    expect(screen.getByRole('menu')).toBeVisible()
    fireEvent.keyUp(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it.each([false, true])(
    'allows relative moves only when a private selection matches the destination (%s)',
    (incognito) => {
      const store = StoreHook.useStore()
      // Assert on the original mock before MobX wraps the assigned function.
      const move = jest.fn()
      store.dragStore.moveSelectedTabsRelativeToTab = move
      store.tabStore.selection.set(1, { id: 1, incognito: true } as any)
      render(
        <TabMenu
          tab={createTab({
            win: { canDrop: true, incognito, tabs: [{ id: 42 }, { id: 99 }] },
          })}
        />,
      )
      fireEvent.click(screen.getByRole('button', { name: 'Tab actions' }))

      for (const item of screen.getAllByRole('menuitem', {
        name: /^Move .*selected/,
      })) {
        expect(item).toHaveProperty('disabled', !incognito)
        if (!incognito) {
          fireEvent.click(item)
        }
      }
      expect(move).not.toHaveBeenCalled()
    },
  )

  it('disables both relative commands when a pin would be added to a group', () => {
    const store = StoreHook.useStore()
    const pin = { id: 1, pinned: true, groupId: -1 }
    const tab = createTab({ groupId: 7 })
    Object.assign(store, {
      tabGroupStore: {
        hasTabGroupsApi: () => true,
        canMutateGroups: () => true,
        getTabGroup: () => ({ id: 7, windowId: 3 }),
        getTabsForGroup: () => [tab],
      },
      windowStore: { windows: [{ id: 3, canDrop: true }] },
      tabStore: { selection: new Map([[pin.id, pin]]), sources: [pin] },
    })
    render(<TabMenu tab={tab} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tab actions' }))
    const reason = 'Unpin selected tabs before adding them to a group'
    expect(screen.getByText(reason)).toBeVisible()
    for (const position of ['before', 'after']) {
      const item = screen.getByTestId(
        `tab-menu-option-42-move-selected-${position}-this-tab`,
      )
      expect(item).toBeDisabled()
      expect(item).toHaveAccessibleDescription(reason)
    }
  })

  it('shows the same-domain move action when multiple ungrouped same-domain tabs exist', () => {
    render(<TabMenu tab={createTab()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Tab actions' }))

    expect(
      screen.getByRole('menuitem', {
        name: 'Move 2 ungrouped tabs from this site to the start of this window',
      }),
    ).toBeInTheDocument()
  })

  it('uses the existing groupTab action when the same-domain move action is clicked', async () => {
    const groupTab = jest.fn()
    render(<TabMenu tab={createTab({ groupTab })} />)

    fireEvent.click(screen.getByRole('button', { name: 'Tab actions' }))
    fireEvent.click(
      screen.getByRole('menuitem', {
        name: 'Move 2 ungrouped tabs from this site to the start of this window',
      }),
    )

    await waitFor(() => expect(groupTab).toHaveBeenCalledTimes(1))
  })
})
