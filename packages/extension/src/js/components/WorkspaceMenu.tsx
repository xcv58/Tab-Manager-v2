import React, { useLayoutEffect, useRef } from 'react'
import { observer } from 'mobx-react-lite'
import Menu, { MenuDivider, MenuItem, MenuSection } from './ui/Menu'
import { useActionMenu } from './hooks/useActionMenu'
import { useStore } from './hooks/useStore'
import CommandPaletteIcon from './CommandPaletteIcon'
import { plural, t } from 'libs/translation'

export default observer(function WorkspaceMenu() {
  const { actionStore, tabStore, userStore, shortcutStore } = useStore()
  const menu = useActionMenu('workspace')
  const { open, restoreFocus } = menu
  const searchFocusTarget =
    actionStore.menuAnchors.get('workspace')?.searchFocusTarget
  const lastSearchFocus = useRef<HTMLElement | undefined>(undefined)

  useLayoutEffect(() => {
    const target = lastSearchFocus.current
    lastSearchFocus.current = searchFocusTarget
    // Restore focus as the menu closes so another Escape reaches search.
    if (
      !open &&
      target?.isConnected &&
      document.activeElement === document.body &&
      restoreFocus() &&
      !userStore.dialogOpen &&
      !shortcutStore.dialogOpen
    ) {
      target.focus({ preventScroll: true })
    }
  }, [open, restoreFocus, searchFocusTarget, shortcutStore, userStore])

  if (!open) return null
  const ids = new Set([
    'select-matching',
    'invert-selection',
    'clear-selection',
    ...(tabStore.selection.size
      ? ['copy-format-selection', 'export-selection', 'move-selection']
      : []),
    'collapse-all',
    'expand-all',
    'sync',
    'settings',
    'help',
  ])
  const commands = actionStore.commands.filter((command) => ids.has(command.id))
  const count = tabStore.selection.size
  return (
    <Menu {...menu} data-testid="workspace-menu">
      <MenuSection>
        {t('Workspace')}
        {count > 0 &&
          ` · ${plural(count, { one: '{count} selected tab', other: '{count} selected tabs' })}`}
      </MenuSection>
      <MenuItem onClick={() => actionStore.openPalette()}>
        <CommandPaletteIcon name="keyboard" />
        {t('Command palette')}
      </MenuItem>
      <MenuDivider />
      {commands.map((command) => (
        <MenuItem
          key={command.id}
          disabled={!!command.disabledReason}
          aria-label={command.label}
          onClick={() => {
            if (command.keepOpen) actionStore.openPalette()
            else menu.onClose()
            void actionStore.execute(command)
          }}
        >
          <CommandPaletteIcon name={command.icon} />
          {command.label}
        </MenuItem>
      ))}
    </Menu>
  )
})
