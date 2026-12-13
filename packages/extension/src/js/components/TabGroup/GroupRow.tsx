import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { observer } from 'mobx-react-lite'
import classNames from 'classnames'
import {
  contextMenuHandlers,
  useActionMenu,
} from 'components/hooks/useActionMenu'
import Menu, { MenuItem, MenuDivider } from 'components/ui/Menu'
import {
  MoreVertIcon,
  ChevronRightIcon,
  ExpandMoreIcon,
} from 'icons/materialIcons'
import { getDangerTextColor, useAppTheme } from 'libs/appTheme'
import { useStore } from 'components/hooks/useStore'
import CloseButton from 'components/CloseButton'
import RowActionSlot from 'components/RowActionSlot'
import RowActionRail from 'components/RowActionRail'
import { WindowRow } from 'stores/TabGroupStore'
import Window from 'stores/Window'
import GroupEditorPopover from './GroupEditorPopover'
import { getChromeTabGroupColor } from 'libs/chromeTabGroupColors'
import HeaderEdgeDropTarget from 'components/HeaderEdgeDropTarget'
import DropIndicator from 'components/DropIndicator'
import { BlockedDropIcon } from 'icons/actionIcons'
import GroupDragHandle from './GroupDragHandle'
import ControlIconButton from 'components/ControlIconButton'
import HighlightNode from 'components/HighlightNode'
import { browser } from 'libs'
import {
  DEFAULT_CONTROL_SIZE,
  MIN_INTERACTIVE_ROW_HEIGHT,
} from 'libs/layoutMetrics'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { plural, t } from 'libs/translation'
import { formatShortcutLabel, isAltOnlyClick } from 'libs/shortcutLabel'

type Props = {
  row: Extract<WindowRow, { kind: 'group' }>
  win: Window
}

export default observer((props: Props) => {
  const { row, win } = props
  const {
    tabGroupStore,
    searchStore,
    windowStore,
    dragStore,
    focusStore,
    userStore,
    actionStore,
  } = useStore()
  const theme = useAppTheme()
  const uiColors = getUiColorTokens(
    theme.mode === 'dark',
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  const isDarkMode = theme.mode === 'dark'
  const isClassicUi = userStore.uiPreset === 'classic'
  const [editorAnchorEl, setEditorAnchorEl] = useState<HTMLElement | null>(null)
  const editorInterrupted = Boolean(editorAnchorEl && actionStore.groupCreation)
  const paletteReplacesEditor = Boolean(
    editorAnchorEl && actionStore.paletteOpen,
  )
  const editorCommitRef = useRef<(() => void) | null>(null)
  const [isHeaderHovered, setIsHeaderHovered] = useState(false)
  const [isHeaderFocusWithin, setIsHeaderFocusWithin] = useState(false)
  const [isToggleHovered, setIsToggleHovered] = useState(false)
  const [isToggleFocused, setIsToggleFocused] = useState(false)
  const tabGroup = tabGroupStore.getTabGroup(row.groupId)
  const groupTitle = tabGroup ? tabGroup.title || t('Unnamed group') : row.title
  const groupRow = win.getGroupRow(row.groupId)
  const menu = useActionMenu(`group-${row.groupId}`, groupRow)
  const menuAnchorEl = menu.anchorEl
  const closeMenu = menu.onClose
  const canMutateGroups = !!tabGroupStore?.canMutateGroups?.()
  const nodeRef = useRef<HTMLDivElement | null>(null)
  const titleRef = useRef<HTMLSpanElement>(null)
  const groupColorId = (tabGroup?.color ||
    row.color ||
    'grey') as chrome.tabGroups.ColorEnum
  const groupColor = getChromeTabGroupColor(groupColorId)
  const collapsed = tabGroup?.collapsed ?? row.collapsed
  const groupTabs =
    menu.open && canMutateGroups
      ? tabGroupStore.getTabsForGroup(row.groupId)
      : []
  const duplicatedTabsToRemoveInGroup = groupTabs.length
    ? windowStore.getDuplicateTabsToRemoveCount(groupTabs)
    : 0

  const onToggle = () => {
    if (!canMutateGroups) {
      return
    }
    tabGroupStore.toggleCollapsed(row.groupId)
  }

  const onToggleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    focusStore.focus(groupRow, { origin: 'mouse', reveal: false })
    if (
      canMutateGroups &&
      isAltOnlyClick(event) &&
      titleRef.current?.contains(event.target as Node)
    ) {
      event.preventDefault()
      setEditorAnchorEl(event.currentTarget)
      return
    }
    onToggle()
  }

  const onUngroup = () => {
    if (!canMutateGroups) {
      return
    }
    tabGroupStore.ungroup(row.groupId)
  }

  const onCleanDuplicatesInGroup = () => {
    if (!duplicatedTabsToRemoveInGroup) {
      return
    }
    windowStore.cleanDuplicateTabs(groupTabs, row.groupId)
  }

  const onCloseGroup = () => {
    const tabIds = tabGroupStore
      .getTabsForGroup(row.groupId)
      .map((tab) => tab.id)
    if (!tabIds.length) {
      return
    }
    windowStore.removeTabs(tabIds)
    browser.tabs.remove(tabIds)
  }

  const countLabel = useMemo(() => {
    if (searchStore.queryActive && row.matchedCount !== row.tabIds.length) {
      return `${row.matchedCount}/${row.tabIds.length}`
    }
    return `${row.tabIds.length}`
  }, [row.matchedCount, row.tabIds.length, searchStore.queryActive])

  const showGroupDragHandle =
    isClassicUi ||
    isHeaderHovered ||
    isHeaderFocusWithin ||
    (dragStore.dragging && dragStore.dragSource === 'group-header')
  const showGroupControls =
    !dragStore.dragging &&
    (isClassicUi ||
      isHeaderHovered ||
      isHeaderFocusWithin ||
      Boolean(menuAnchorEl) ||
      Boolean(editorAnchorEl))
  const showToggleAffordance =
    !dragStore.dragging && (isToggleHovered || isToggleFocused)
  const isFocused = groupRow.isFocused
  // Changing the source row during native dragstart cancels WebKit's drag.
  // It cannot be its own group destination, so keep its original header.
  const isDragOrigin = dragStore.dragOriginGroupId === row.groupId
  const blockedGroup =
    dragStore.dragging &&
    !isDragOrigin &&
    !win.dropBlockedHint &&
    !!dragStore.getGroupEdgeMoveHint(row.groupId)
  const edge = dragStore.groupDropEdge
  const showEdge = edge?.groupId === row.groupId
  const beforeGroup =
    showEdge && edge.destination === 'beginning' && dragStore.movingWholeGroups
  const joining =
    dragStore.dragging &&
    dragStore.dropPreviewTarget?.destination === 'tab' &&
    dragStore.dropPreviewTarget.groupId === row.groupId

  useEffect(() => {
    groupRow.setNodeRef(nodeRef)
  }, [groupRow])
  useLayoutEffect(() => {
    if (paletteReplacesEditor) editorCommitRef.current?.()
    if (editorInterrupted || paletteReplacesEditor) setEditorAnchorEl(null)
  }, [editorInterrupted, paletteReplacesEditor])
  useEffect(() => {
    if (isFocused && nodeRef.current) {
      if (groupRow.shouldMoveDomFocus) {
        nodeRef.current?.focus({ preventScroll: true })
      }
      if (
        groupRow.shouldMoveDomFocus &&
        groupRow.shouldRevealOnFocus &&
        focusStore.shouldRevealNode(nodeRef.current)
      ) {
        nodeRef.current?.scrollIntoView({
          behavior: 'auto',
          block: 'nearest',
          inline: 'nearest',
        })
      }
    }
  }, [
    focusStore,
    groupRow,
    groupRow.focusRequestId,
    groupRow.shouldMoveDomFocus,
    groupRow.shouldRevealOnFocus,
    isFocused,
  ])

  return (
    <>
      <div
        ref={nodeRef}
        tabIndex={-1}
        className={classNames(
          'group/tab-group group-drop-header sticky relative border-b',
          {
            'z-20': isFocused,
          },
        )}
        {...contextMenuHandlers(actionStore, `group-${row.groupId}`, groupRow)}
        onMouseEnter={() => setIsHeaderHovered(true)}
        onMouseLeave={() => setIsHeaderHovered(false)}
        onFocusCapture={() => {
          setIsHeaderFocusWithin(true)
          if (!groupRow.isFocused) {
            focusStore.focus(groupRow, {
              origin: 'keyboard',
              reveal: false,
              moveDomFocus: false,
            })
          }
        }}
        onBlurCapture={(event) => {
          const nextTarget = event.relatedTarget as Node | null
          if (!event.currentTarget.contains(nextTarget)) {
            setIsHeaderFocusWithin(false)
          }
        }}
        style={{
          backgroundColor: uiColors.headerSurface,
          borderColor: theme.palette.divider,
        }}
        data-testid={`tab-group-header-${row.groupId}`}
      >
        {beforeGroup && <DropIndicator position="before" />}
        <div
          className="flex min-h-10 items-center gap-1"
          style={{
            minHeight: MIN_INTERACTIVE_ROW_HEIGHT,
            // Keep the native drag source rendered while its overlay is active.
            opacity: dragStore.dragging && !isDragOrigin ? 0 : undefined,
            pointerEvents:
              dragStore.dragging && !isDragOrigin ? 'none' : undefined,
          }}
        >
          <button
            className="flex h-10 min-w-0 flex-1 items-center rounded-sm text-left focus:outline-none"
            onClick={onToggleClick}
            disabled={dragStore.dragging}
            onFocus={() => setIsToggleFocused(true)}
            onMouseEnter={() => setIsToggleHovered(true)}
            onMouseLeave={() => setIsToggleHovered(false)}
            onBlur={() => setIsToggleFocused(false)}
            data-testid={`tab-group-toggle-${row.groupId}`}
            style={{ minHeight: MIN_INTERACTIVE_ROW_HEIGHT }}
          >
            <span
              className="mr-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150"
              style={{
                width: DEFAULT_CONTROL_SIZE,
                height: DEFAULT_CONTROL_SIZE,
                backgroundColor: showToggleAffordance
                  ? theme.palette.action.hover
                  : 'transparent',
                color: showToggleAffordance
                  ? theme.palette.text.primary
                  : theme.palette.text.secondary,
              }}
            >
              {collapsed ? (
                <ChevronRightIcon fontSize={18} />
              ) : (
                <ExpandMoreIcon fontSize={18} />
              )}
            </span>
            <span
              className="inline-flex h-6 max-w-[14rem] items-center truncate px-2 text-sm font-medium leading-5"
              style={{
                backgroundColor: groupColor.line,
                color: groupColor.chipText,
                borderRadius: 9,
              }}
              ref={titleRef}
              title={
                canMutateGroups
                  ? t('{modifier}-click to edit the group', {
                      modifier: formatShortcutLabel('alt'),
                    })
                  : undefined
              }
              data-testid={`tab-group-title-${row.groupId}`}
            >
              <HighlightNode
                query={searchStore.tabHighlightQuery}
                text={groupTitle}
                mode={searchStore.tabHighlightMatchMode}
                inline
              />
            </span>
            <span
              className="ml-2 text-xs"
              style={{ color: uiColors.tabSecondaryText }}
              data-testid={`tab-group-count-${row.groupId}`}
            >
              {countLabel}
            </span>
            {tabGroup?.shared && (
              <span
                className="ml-2 px-1 py-0.5 text-xs border rounded opacity-80"
                style={{
                  color: theme.palette.text.secondary,
                  borderColor: isDarkMode ? theme.palette.grey[700] : undefined,
                }}
                data-testid={`tab-group-shared-${row.groupId}`}
              >
                {t('Shared')}
              </span>
            )}
          </button>
          <RowActionRail>
            <RowActionSlot visible={showGroupControls}>
              <ControlIconButton
                onClick={menu.onOpen}
                aria-haspopup="menu"
                aria-expanded={menu.open}
                controlSize="compact"
                aria-label={t('Group actions')}
                data-testid={`tab-group-menu-${row.groupId}`}
              >
                <MoreVertIcon fontSize={16} />
              </ControlIconButton>
            </RowActionSlot>
            <RowActionSlot visible={canMutateGroups && showGroupDragHandle}>
              {canMutateGroups && (
                <GroupDragHandle
                  groupId={row.groupId}
                  className={classNames('transition-opacity')}
                />
              )}
            </RowActionSlot>
            <RowActionSlot visible={showGroupControls}>
              <CloseButton
                onClick={onCloseGroup}
                size="compact"
                aria-label={t('Close all tabs in this group')}
              />
            </RowActionSlot>
          </RowActionRail>
        </div>
        {dragStore.dragging && !isDragOrigin && (
          <div
            className="group-header-drop-targets window-header-drop-targets absolute inset-0 z-30 flex text-sm font-semibold"
            style={
              {
                '--window-header-full-count-width': 'clamp(5rem, 32%, 10rem)',
                '--window-header-compact-count-width':
                  'clamp(5rem, 32%, 10rem)',
              } as React.CSSProperties
            }
            data-testid={`group-header-drop-targets-${row.groupId}`}
            data-drop-muted={
              !!(win.dropBlockedHint || blockedGroup) || undefined
            }
          >
            <HeaderEdgeDropTarget
              win={win}
              groupId={row.groupId}
              position="beginning"
            />
            <HeaderEdgeDropTarget
              win={win}
              groupId={row.groupId}
              position="end"
            />
            <span
              className="window-header-drop-count group-header-drop-identity pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center gap-1 rounded px-1.5 py-1"
              style={{
                backgroundColor: groupColor.line,
                color: groupColor.chipText,
                outline: joining
                  ? `2px solid ${theme.palette.primary.main}`
                  : undefined,
                outlineOffset: 2,
              }}
              aria-label={t('{title}, {tabs}', {
                title: groupTitle,
                tabs: plural(row.tabIds.length, {
                  one: '{count} tab',
                  other: '{count} tabs',
                }),
              })}
            >
              {collapsed && (
                <ChevronRightIcon fontSize={14} className="shrink-0" />
              )}
              <span className="min-w-0 truncate">{groupTitle}</span>
              <span className="shrink-0 text-xs">{countLabel}</span>
            </span>
            {blockedGroup && (
              <span
                className="pointer-events-none absolute inset-y-0 right-2 flex items-center"
                style={{ color: theme.palette.text.secondary }}
              >
                <BlockedDropIcon fontSize={17} />
              </span>
            )}
          </div>
        )}
        <div
          className="mx-0 h-px"
          style={{ backgroundColor: groupColor.line }}
          data-testid={`tab-group-bar-${row.groupId}`}
        />
        {showEdge &&
          !beforeGroup &&
          (edge.lastTabId == null || edge.destination === 'beginning') && (
            <DropIndicator position="after" />
          )}
        {isFocused && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 rounded-sm"
            style={{
              boxShadow: `0 0 0 2px ${uiColors.focusRing}`,
            }}
          />
        )}
      </div>
      <Menu
        {...menu}
        data-testid={`group-actions-menu-${row.groupId}`}
        style={{ zIndex: theme.zIndex.tooltip + 1 }}
      >
        {menu.open && canMutateGroups && (
          <>
            <MenuItem
              data-testid={`tab-group-menu-toggle-${row.groupId}`}
              onClick={() => {
                closeMenu()
                onToggle()
              }}
            >
              {t(collapsed ? 'Expand group' : 'Collapse group')}
            </MenuItem>
            <MenuItem
              data-testid={`tab-group-menu-rename-${row.groupId}`}
              onClick={() => {
                setEditorAnchorEl(menuAnchorEl)
                closeMenu()
              }}
            >
              {t('Edit group…')}
            </MenuItem>
          </>
        )}
        {menu.open && canMutateGroups && (
          <>
            {duplicatedTabsToRemoveInGroup > 0 && (
              <>
                <MenuDivider />
                <MenuItem
                  data-testid={`tab-group-menu-clean-duplicates-${row.groupId}`}
                  style={{ color: getDangerTextColor(theme) }}
                  onClick={() => {
                    closeMenu()
                    onCleanDuplicatesInGroup()
                  }}
                >
                  {plural(duplicatedTabsToRemoveInGroup, {
                    one: 'Close {count} duplicate tab',
                    other: 'Close {count} duplicate tabs',
                  })}
                </MenuItem>
              </>
            )}
            <MenuDivider />
            <MenuItem
              data-testid={`tab-group-menu-ungroup-${row.groupId}`}
              onClick={() => {
                closeMenu()
                onUngroup()
              }}
            >
              {t('Ungroup tabs')}
            </MenuItem>
          </>
        )}
      </Menu>
      {canMutateGroups && (
        <GroupEditorPopover
          anchorEl={editorAnchorEl}
          commitDraftRef={editorCommitRef}
          groupId={row.groupId}
          initialColor={groupColorId}
          initialTitle={tabGroup?.title ?? ''}
          open={Boolean(editorAnchorEl) && !editorInterrupted}
          onClose={() => setEditorAnchorEl(null)}
          onRename={(title) => {
            tabGroupStore.renameGroup(row.groupId, title)
          }}
          onRecolor={(color) => {
            tabGroupStore.recolorGroup(row.groupId, color)
          }}
        />
      )}
    </>
  )
})
