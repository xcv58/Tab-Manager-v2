import { canMoveTabs } from 'libs/browserCapabilities'
import React from 'react'
import { observer } from 'mobx-react-lite'
import ControlIconButton from 'components/ControlIconButton'
import Menu, { MenuDivider, MenuItem, MenuSection } from 'components/ui/Menu'
import { useActionMenu } from 'components/hooks/useActionMenu'
import Tooltip from 'components/ui/Tooltip'
import { useStore } from 'components/hooks/useStore'
import { WinProps } from 'components/types'
import {
  MoreHorizIcon,
  RefreshIcon,
  SortIcon,
  CloseIcon,
  ExpandMoreIcon,
  ChevronRightIcon,
} from 'icons/materialIcons'
import { ArrowDownIcon, ArrowUpIcon } from 'icons/actionIcons'
import { plural, t } from 'libs/translation'
import type { WindowEdge } from 'stores/DragStore'
import MoveShortcut from 'components/Shortcut/MoveShortcut'
import { getTabMoveAriaShortcut } from 'libs/tabMoveShortcuts'
import { getTabMoveDestinationHint } from 'libs/tabMovePlan'

export default observer(({ win }: WinProps) => {
  const { arrangeStore, dragStore, tabStore } = useStore()
  const menu = useActionMenu(`window-${win.id}`, win)
  const selectedCount = menu.open ? tabStore.selection.size : 0
  const moveScope = !menu.open
    ? ''
    : selectedCount
      ? plural(selectedCount, {
          one: '{count} selected tab',
          other: '{count} selected tabs',
        })
      : t('selected tabs')
  const tabCount = menu.open ? win.tabs?.length : undefined
  const actionsLabel = t('Window actions')
  const disabled =
    dragStore.pendingWindowEdgeDrop ||
    !selectedCount ||
    Boolean(getTabMoveDestinationHint(win, tabStore.selection.values()))
  const closeMenu = menu.onClose
  const moveToEdge = (position: WindowEdge) => {
    closeMenu()
    dragStore.moveSelectedTabsToWindowEdge(win.id, position)
  }
  const sortTabs = () => {
    closeMenu()
    arrangeStore.sortTabs(win.id)
  }
  const reloadTabs = () => {
    closeMenu()
    win.reload()
  }

  return (
    <>
      <Tooltip title={actionsLabel}>
        <span className="inline-flex">
          <ControlIconButton
            controlSize="compact"
            aria-label={actionsLabel}
            aria-haspopup="menu"
            aria-expanded={menu.open}
            onClick={menu.onOpen}
          >
            <MoreHorizIcon fontSize={16} />
          </ControlIconButton>
        </span>
      </Tooltip>
      <Menu {...menu} data-testid={`window-actions-menu-${win.id}`}>
        {menu.open && (
          <>
            <MenuSection>
              {tabCount === undefined
                ? t('This window')
                : plural(tabCount, {
                    one: 'This window · {count} tab',
                    other: 'This window · {count} tabs',
                  })}
            </MenuSection>
            {canMoveTabs && (
              <MenuItem disabled={win.hide} onClick={sortTabs}>
                <SortIcon fontSize={18} /> {t('Sort tabs')}
              </MenuItem>
            )}
            <MenuItem disabled={win.hide} onClick={reloadTabs}>
              <RefreshIcon fontSize={18} />{' '}
              {tabCount === undefined
                ? t('Reload all tabs')
                : plural(tabCount, {
                    one: 'Reload all {count} tab',
                    other: 'Reload all {count} tabs',
                  })}
            </MenuItem>
            <MenuItem
              onClick={() => {
                closeMenu()
                win.toggleHide()
              }}
            >
              {win.hide ? (
                <ChevronRightIcon fontSize={18} />
              ) : (
                <ExpandMoreIcon fontSize={18} />
              )}{' '}
              {t(win.hide ? 'Expand this window' : 'Collapse this window')}
            </MenuItem>
            {canMoveTabs && (
              <>
                <MenuDivider />
                <MenuSection>
                  {t('Move {scope} here', { scope: moveScope })}
                </MenuSection>
                <MenuItem
                  disabled={disabled}
                  onClick={() => moveToEdge('beginning')}
                  aria-keyshortcuts={getTabMoveAriaShortcut('beginning')}
                  aria-label={t('Move {scope} to beginning', {
                    scope: moveScope,
                  })}
                >
                  <ArrowUpIcon fontSize={18} />
                  <span className="flex-1">{t('Beginning')}</span>
                  <MoveShortcut position="beginning" />
                </MenuItem>
                <MenuItem
                  disabled={disabled}
                  onClick={() => moveToEdge('end')}
                  aria-keyshortcuts={getTabMoveAriaShortcut('end')}
                  aria-label={t('Move {scope} to end', { scope: moveScope })}
                >
                  <ArrowDownIcon fontSize={18} />
                  <span className="flex-1">{t('End')}</span>
                  <MoveShortcut position="end" />
                </MenuItem>
              </>
            )}
            <MenuDivider />
            <MenuItem
              onClick={() => {
                closeMenu()
                win.close()
              }}
            >
              <CloseIcon fontSize={18} /> {t('Close this window')}
            </MenuItem>
          </>
        )}
      </Menu>
    </>
  )
})
