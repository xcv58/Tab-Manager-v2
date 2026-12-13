import React, {
  useRef,
  useState,
  useMemo,
  useEffect,
  useLayoutEffect,
  useCallback,
} from 'react'
import { isSafari } from 'libs/browserCapabilities'
import { safariState } from 'safari/state'
import { observer } from 'mobx-react-lite'
import { useStore, useTabHeight } from 'components/hooks/useStore'
import { useSearchInputRef } from 'components/hooks/useSearchInputRef'
import { contextMenuHandlers } from 'components/hooks/useActionMenu'
import { useOptions } from 'components/hooks/useOptions'
import TabOption from './TabOption'
import TabMenu from 'components/Tab/TabMenu'
import { getDuplicateDescription } from 'components/Tab/duplicateDescription'
import parse from 'autosuggest-highlight/parse'
import match from 'autosuggest-highlight/match'
import Shortcuts from 'components/Shortcut/Shortcuts'
import HistoryItemTab from 'components/Tab/HistoryItemTab'
import HighlightNode from 'components/HighlightNode'
import Tab from 'stores/Tab'
import { HistoryItem } from 'stores/SearchStore'
import { openURL } from 'libs'
import { getChromeTabGroupColor } from 'libs/chromeTabGroupColors'
import { filterCommandOptions, type CommandOption } from './filterOptions'
import { useCombobox } from 'components/ui/Combobox'
import { FixedSizeList, type ListChildComponentProps } from 'react-window'
import { useAppTheme } from 'libs/appTheme'
import {
  getSearchMatchMode,
  matchItemsInMode,
  type SearchMatchMode,
} from 'libs/searchMatching'
import ControlIconButton from 'components/ControlIconButton'
import { CloseIcon } from 'icons/materialIcons'
import { BrowserWindowIcon, SearchIcon } from 'icons/actionIcons'
import { getWindowLabel } from 'libs/windowLabel'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { DEFAULT_CONTROL_SIZE } from 'libs/layoutMetrics'
import { plural, t } from 'libs/translation'
import { isImeKey } from 'libs/ime'
import { canMoveStartupFocus } from 'libs/startupFocus'
import { formatShortcutLabel, isAltOnlyClick } from 'libs/shortcutLabel'

// Keep the menu mounted if a group rename filters out its originating row.
const SearchTabMenu = observer(function SearchTabMenu() {
  const { actionStore, searchStore, userStore, shortcutStore } = useStore()
  const menu = actionStore.menu
  const tab = menu?.searchTab
  const liveTab = tab?.win?.getTabById(tab.id)
  const lastOpener = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const opener = lastOpener.current
    lastOpener.current = tab ? menu.element : null
    if (
      !opener ||
      menu ||
      actionStore.paletteOpen ||
      actionStore.groupCreation ||
      actionStore.groupEditorId != null ||
      userStore.dialogOpen ||
      shortcutStore.dialogOpen ||
      document.activeElement !== document.body
    )
      return
    const target = opener.isConnected ? opener : searchStore.getSearchInputEl()
    target?.focus({ preventScroll: true })
  }, [actionStore, menu, tab, searchStore, shortcutStore, userStore])

  useEffect(() => {
    if (tab && !liveTab && actionStore.menu === menu) actionStore.closeMenu()
  }, [actionStore, menu, tab, liveTab])

  useEffect(
    () => () => {
      if (actionStore.menu?.searchTab) actionStore.closeMenu()
    },
    [actionStore],
  )

  return liveTab ? (
    <TabMenu key={menu.key} tab={liveTab} menuKey={menu.key} hideTrigger />
  ) : null
})

const SEARCH_PLACEHOLDER = 'Search tabs or URLs'
const SEARCH_HINT = '/ search · > commands'

const commandFilter = (options, { inputValue }) => {
  return filterCommandOptions(options, inputValue.slice(1).trim())
}

const buildGroupedTabSections = (
  tabs,
  tabGroupStore,
  unnamedGroupTitle: string,
  minGroupMatchCount = 2,
) => {
  const sectionTabIds = new Set()

  if (!tabGroupStore?.hasTabGroupsApi?.()) {
    return { items: tabs, sectionTabIds }
  }

  const groupedTabs = new Map()
  tabs.forEach((tab) => {
    if (tabGroupStore.isNoGroupId(tab.groupId)) {
      return
    }
    const tabGroup = tabGroupStore.getTabGroup(tab.groupId)
    if (!tabGroup) {
      return
    }
    const groupTabs = groupedTabs.get(tab.groupId)
    if (groupTabs) groupTabs.push(tab)
    else groupedTabs.set(tab.groupId, [tab])
  })

  const qualifyingGroupIds = new Set(
    Array.from(groupedTabs.entries())
      .filter(([, groupTabs]) => groupTabs.length >= minGroupMatchCount)
      .map(([groupId]) => groupId),
  )
  if (!qualifyingGroupIds.size) {
    return { items: tabs, sectionTabIds }
  }

  const emittedGroupIds = new Set()
  const groupTitleCounts = new Map<string, number>()
  qualifyingGroupIds.forEach((groupId) => {
    const title = (
      tabGroupStore.getTabGroup(groupId)?.title || unnamedGroupTitle
    ).toLowerCase()
    groupTitleCounts.set(title, (groupTitleCounts.get(title) || 0) + 1)
  })
  const items = tabs.flatMap((tab) => {
    if (!qualifyingGroupIds.has(tab.groupId)) {
      return [tab]
    }
    if (emittedGroupIds.has(tab.groupId)) {
      return []
    }

    emittedGroupIds.add(tab.groupId)
    const tabGroup = tabGroupStore.getTabGroup(tab.groupId)
    const title = tabGroup?.title || unnamedGroupTitle
    const matchedTabs = groupedTabs.get(tab.groupId) || []
    matchedTabs.forEach((groupTab) => {
      sectionTabIds.add(groupTab.id)
    })
    return [
      {
        isDivider: true,
        dividerType: 'group',
        groupId: tab.groupId,
        title,
        windowTitle:
          groupTitleCounts.get(title.toLowerCase()) > 1
            ? getWindowLabel(tab.win)
            : undefined,
        color: tabGroup?.color,
        matchCount: matchedTabs.length,
      },
      ...matchedTabs,
    ]
  })

  return { items, sectionTabIds }
}

const getFilterOptions = (
  isCommand,
  tabGroupStore,
  groupedSectionTabIdsRef,
  searchMatchModeRef,
  searchStore,
  hasStaleWindowSnapshot: boolean,
  unnamedGroupTitle: string,
) => {
  if (isCommand) {
    return (options, state) => {
      groupedSectionTabIdsRef.current = new Set()
      searchMatchModeRef.current = 'fuzzy'
      return commandFilter(options, state)
    }
  }
  return (options, { inputValue }) => {
    groupedSectionTabIdsRef.current = new Set()
    const tabs = hasStaleWindowSnapshot
      ? []
      : options.filter((option) => !isHistoryItem(option))
    const history = options.filter(isHistoryItem)
    const trimmedValue = inputValue.trim()
    if (!trimmedValue) {
      searchMatchModeRef.current = 'none'
      const { items: groupedTabs, sectionTabIds } = buildGroupedTabSections(
        tabs,
        tabGroupStore,
        unnamedGroupTitle,
        1,
      )
      groupedSectionTabIdsRef.current = sectionTabIds
      if (history.length) {
        return [
          ...groupedTabs,
          {
            isDivider: true,
            dividerType: 'history',
            title: 'History',
          },
          ...history,
        ]
      }
      return groupedTabs
    }
    const searchMatchMode = hasStaleWindowSnapshot
      ? getSearchMatchMode(history, trimmedValue, {
          keys: searchStore.tabSearchKeys,
        })
      : searchStore.getMatchModeForQuery(trimmedValue)
    searchMatchModeRef.current = searchMatchMode
    // match-sorter's default rank/key/value ordering is the same ordering the
    // dropdown used previously. Share this work with the debounced workspace.
    const matchedTabs = hasStaleWindowSnapshot
      ? []
      : searchStore.inputMatchedTabs
    const { items: groupedTabs, sectionTabIds } = buildGroupedTabSections(
      matchedTabs,
      tabGroupStore,
      unnamedGroupTitle,
      1,
    )
    groupedSectionTabIdsRef.current = sectionTabIds
    const matchedHistory = matchItemsInMode(
      history,
      trimmedValue,
      searchMatchMode,
      { keys: searchStore.tabSearchKeys },
    )
    if (matchedHistory.length) {
      return [
        ...groupedTabs,
        {
          isDivider: true,
          dividerType: 'history',
          title: 'History',
        },
        ...matchedHistory,
      ]
    }
    return groupedTabs
  }
}

type DividerOption = {
  isDivider: boolean
  dividerType: 'history' | 'group'
  title: string
  groupId?: number
  color?: chrome.tabGroups.ColorEnum
  matchCount?: number
  windowTitle?: string
}

type SearchOption = HistoryItem | Tab | DividerOption | CommandOption

const getResultKey = (option: SearchOption) => {
  if (option instanceof Tab) return `tab-${option.id}`
  if (option.isDivider)
    return `divider-${option.dividerType}-${option.groupId ?? option.title}`
  if ('id' in option) return `history-${option.id}`
  return `command-${option.name}`
}
const isResultDisabled = (option: SearchOption) =>
  Boolean(option.isDivider) ||
  (option instanceof Tab &&
    (option.removing ||
      (isSafari && safariState.removingTabIDs.has(option.id))))

function isHistoryItem(option: SearchOption): option is HistoryItem {
  // Browser tab IDs are numeric; history IDs are strings. Visit counts are
  // optional API metadata, so zero/missing counts cannot identify the type.
  // Avoid subscribing the search component to every observable tab ID.
  if (option instanceof Tab) return false
  return 'id' in option && typeof option.id === 'string'
}

const renderTabOption = (
  tab: SearchOption,
  theme,
  groupedSectionTabIds,
  matchMode: SearchMatchMode,
  query: string,
  onEditGroup?: (groupId: number) => void,
) => {
  if (tab.isDivider) {
    if (tab.dividerType === 'group') {
      const groupColor = getChromeTabGroupColor(tab.color)
      const groupId = tab.groupId
      const editGroup =
        groupId != null && onEditGroup
          ? (event: React.MouseEvent<HTMLDivElement>) => {
              if (!isAltOnlyClick(event)) return
              event.preventDefault()
              event.stopPropagation()
              onEditGroup(groupId)
            }
          : undefined
      const editHint = editGroup
        ? t('{modifier}-click to edit the group', {
            modifier: formatShortcutLabel('alt'),
          })
        : null
      return (
        <div
          className="flex items-center justify-between w-full h-full px-2 text-sm font-medium border-t"
          style={{ borderTopColor: theme.palette.divider }}
          data-testid={`search-group-header-${tab.groupId}`}
        >
          <div className="flex items-center min-w-0 gap-2 flex-1">
            <div
              className="inline-flex min-w-0 items-center rounded-md px-2 py-0.5 text-xs font-semibold"
              title={editHint ? `${tab.title} · ${editHint}` : tab.title}
              onClick={editGroup}
              style={{
                backgroundColor: groupColor.line,
                color: groupColor.chipText,
                maxWidth: tab.windowTitle ? '55%' : '100%',
                flexShrink: tab.windowTitle ? 0 : undefined,
              }}
              data-testid={`search-group-header-chip-${tab.groupId}`}
            >
              <span className="truncate">
                <HighlightNode
                  query={query}
                  text={tab.title}
                  mode={matchMode}
                  inline
                />
              </span>
            </div>
            {tab.windowTitle && (
              <span
                className="inline-flex min-w-0 items-center gap-1 text-xs"
                style={{ color: theme.palette.text.secondary }}
                title={t('Window: {title}', { title: tab.windowTitle })}
                data-testid={`search-group-window-${tab.groupId}`}
              >
                <BrowserWindowIcon
                  aria-hidden="true"
                  fontSize={14}
                  style={{ flexShrink: 0 }}
                />
                <span className="truncate">{tab.windowTitle}</span>
              </span>
            )}
          </div>
          <div
            className="ml-2 text-xs shrink-0"
            style={{ color: 'var(--toolbar-search-tab-secondary)' }}
          >
            {plural(tab.matchCount, {
              one: '{count} tab',
              other: '{count} tabs',
            })}
          </div>
        </div>
      )
    }
    return (
      <div className="flex items-center justify-between w-full h-full pl-2 font-bold border-t-2">
        <div className="text-lg">{t('History')}</div>
        <div className="text-sm text-right">
          <div>{t('Last visited time')}</div>
          <div>{t('Typed visits / All visits')}</div>
        </div>
      </div>
    )
  }
  if (isHistoryItem(tab)) {
    return <HistoryItemTab tab={tab} matchMode={matchMode} />
  }
  return (
    <TabOption
      tab={tab}
      showInlineGroupBadge={!groupedSectionTabIds.has(tab.id)}
      matchMode={matchMode}
    />
  )
}

const renderCommand = (
  command: CommandOption,
  state: { inputValue: string },
) => {
  const { shortcut } = command
  const matches = match(command.name, state.inputValue.slice(1))
  const parts = parse(command.name, matches)
  return (
    <div className="flex justify-between w-full px-4 h-full items-center">
      <span>
        {parts.map((part, index) => (
          <span key={index} style={{ fontWeight: part.highlight ? 700 : 400 }}>
            {part.text}
          </span>
        ))}
      </span>
      <div>
        <Shortcuts shortcut={shortcut} />
      </div>
    </div>
  )
}

type Props = {
  autoFocus?: boolean
  open?: boolean
  bottomInset?: number
  showResultMenu?: boolean
}

const LISTBOX_PADDING_TOP = 4
const LISTBOX_PADDING_BOTTOM = 8
const LISTBOX_VERTICAL_PADDING = LISTBOX_PADDING_TOP + LISTBOX_PADDING_BOTTOM

export const getAutocompleteListHeight = ({
  itemCount,
  tabHeight,
  maxHeight = Number.POSITIVE_INFINITY,
}: {
  itemCount: number
  tabHeight: number
  maxHeight?: number
}) => {
  if (!itemCount) {
    return 0
  }

  const naturalHeight =
    Math.min(20, itemCount) * tabHeight + LISTBOX_VERTICAL_PADDING
  return Math.max(0, Math.min(naturalHeight, maxHeight))
}

// Keep the virtual row component stable when its highlight or overlay changes.
// Remounting it would destroy an open search-result context menu.
const SearchResultRow = observer(function SearchResultRow({
  index,
  style,
  data,
}: ListChildComponentProps) {
  const { actionStore, userStore } = useStore()
  const option = data.options[index]
  // A search menu outlives the row only when a rename is about to re-filter it.
  useEffect(
    () => () => {
      const menu = actionStore.menu
      if (
        menu?.searchTab &&
        menu.searchTab === option &&
        !menu.keepAfterSearchRename &&
        !menu.element.isConnected
      )
        actionStore.closeMenu()
    },
    [actionStore, option],
  )
  const itemProps = data.getItemProps({ index, item: option })
  const isHighlighted = data.highlightedIndex === index
  // Arrow navigation focuses the option itself. Its descendants keep their
  // existing menu handlers, which stop propagation when they handle an event.
  const menuProps =
    option instanceof Tab
      ? contextMenuHandlers(
          actionStore,
          `search-tab-${option.id}`,
          option,
          isResultDisabled(option),
        )
      : {}

  return (
    <li
      {...itemProps}
      {...menuProps}
      aria-description={
        option instanceof Tab
          ? getDuplicateDescription(option, userStore.highlightDuplicatedTab)
          : undefined
      }
      onKeyDownCapture={(event) => {
        // Reveal the retained row before a nested control or the row itself
        // opens an overlay and measures its anchor.
        const opensMenu =
          event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
        const opensDetails =
          event.altKey && event.key === 'ArrowDown' && userStore.showTabTooltip
        if (
          (opensMenu || opensDetails) &&
          !isImeKey(event.nativeEvent) &&
          option instanceof Tab &&
          event.currentTarget.contains(event.target as Node)
        )
          event.currentTarget.scrollIntoView({ block: 'nearest' })
      }}
      style={{
        ...style,
        margin: 0,
        padding: 0,
        listStyle: 'none',
        cursor: option.isDivider ? 'default' : 'pointer',
        backgroundColor: isHighlighted
          ? 'var(--dropdown-hover-bg, rgba(0,0,0,0.08))'
          : 'transparent',
        opacity: option.isDivider ? 1 : undefined,
      }}
    >
      {data.isCommand
        ? renderCommand(option, { inputValue: data.query })
        : renderTabOption(
            option,
            data.theme,
            data.groupedSectionTabIds,
            data.searchMatchMode,
            data.query,
            data.onEditGroup,
          )}
    </li>
  )
})

type SearchRowElement = React.ReactElement<
  ListChildComponentProps<{
    options: SearchOption[]
    retainedIndex: number
    tabHeight: number
  }>
>

// react-window normally unmounts everything outside its overscan range.
// Keep one extra row in the same keyed array so the browser retains the
// actual focused control or overlay opener as the visible range changes.
const SearchResultList = React.forwardRef<
  HTMLUListElement,
  { children: SearchRowElement[] }
>(function SearchResultList({ children, ...props }, ref) {
  const first = children[0]
  const data = first?.props.data
  const index = data?.retainedIndex ?? -1
  let rows = children
  if (first && data && index >= 0) {
    const before = index < first.props.index
    if (before || index > children[children.length - 1].props.index) {
      const { style } = first.props
      const retained = React.cloneElement(first, {
        key: getResultKey(data.options[index]),
        index,
        style: { ...style, top: index * data.tabHeight },
      })
      rows = before ? [retained, ...children] : [...children, retained]
    }
  }
  return (
    <ul {...props} ref={ref}>
      {rows}
    </ul>
  )
})

const AutocompleteSearch = observer((props: Props) => {
  const {
    autoFocus,
    open: propOpen,
    bottomInset = 0,
    showResultMenu = true,
  } = props
  const theme = useAppTheme()
  const searchInputRef = useSearchInputRef()
  const {
    userStore,
    searchStore,
    tabGroupStore,
    actionStore,
    shortcutStore,
    hoverStore,
    focusStore,
    windowStore,
  } = useStore()
  const hasStaleWindowSnapshot = !!windowStore?.hasStaleWindowSnapshot
  const uiColors = getUiColorTokens(
    theme.mode === 'dark',
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  const { search, query, startType, stopType, isCommand } = searchStore
  const resultMenuEnabled = showResultMenu || isCommand
  const options = useOptions(resultMenuEnabled)
  const tabHeight = useTabHeight()
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollGesture = useRef<'pan' | { wheelY: number } | null>(null)
  const [dismissed, setDismissed] = useState(false)
  // A dialog or the toolbar can borrow focus and return it to a nested
  // control. Keep that row mounted until focus moves within search again.
  const [focusedKey, setFocusedKey] = useState<string>()
  const isOpenControlled = propOpen !== undefined

  const [uncontrolledIsOpen, setUncontrolledIsOpen] = useState(
    propOpen || false,
  )
  const [availableListHeight, setAvailableListHeight] = useState<number>(
    Number.POSITIVE_INFINITY,
  )
  const requestedOpen = isOpenControlled ? propOpen : uncontrolledIsOpen
  const isOpen = resultMenuEnabled && !dismissed && (requestedOpen || isCommand)
  const handleOpenChange = useCallback(
    (nextOpen: boolean, outsideClick = false) => {
      // Keep the mounted results and scroll offset while a dialog overlays search.
      if (
        !nextOpen &&
        (actionStore.paletteOpen ||
          actionStore.groupCreation ||
          (actionStore.groupEditorSearchAnchor && !outsideClick))
      )
        return
      if (nextOpen) setDismissed(false)
      // The portal menu receives focus while its search result remains mounted.
      // Closing that result list would also unmount the menu being used.
      if (!nextOpen && actionStore.menu?.key.startsWith('search-tab-')) return
      if (
        !nextOpen &&
        hoverStore.hovered &&
        hoverStore.hoveredSurface === 'search'
      )
        return
      if (!isOpenControlled && (!nextOpen || resultMenuEnabled)) {
        setUncontrolledIsOpen(nextOpen)
      }
    },
    [actionStore, hoverStore, isOpenControlled, resultMenuEnabled],
  )

  useEffect(() => {
    hoverStore.hideTooltip(undefined, 'search')
  }, [query, hoverStore])
  useEffect(() => {
    if (!isOpen) {
      setFocusedKey(undefined)
      hoverStore.hideTooltip(undefined, 'search')
    }
  }, [isOpen, hoverStore])

  useEffect(() => {
    if (!isOpen || isOpenControlled) return
    const dismissOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (
        rootRef.current?.contains(target) ||
        target.closest?.(
          '[data-tab-details-panel], .tab-group-editor, [role="menu"]',
        )
      )
        return
      hoverStore.hideTooltip(undefined, 'search')
      handleOpenChange(false, true)
    }
    document.addEventListener('mousedown', dismissOutside)
    return () => document.removeEventListener('mousedown', dismissOutside)
  }, [isOpen, isOpenControlled, hoverStore, handleOpenChange])

  const groupedSectionTabIdsRef = useRef(new Set())
  const searchMatchModeRef = useRef<SearchMatchMode>('none')
  const unnamedGroupTitle = t('Unnamed group')
  const filterOptions = useMemo(
    () =>
      getFilterOptions(
        isCommand,
        tabGroupStore,
        groupedSectionTabIdsRef,
        searchMatchModeRef,
        searchStore,
        hasStaleWindowSnapshot,
        unnamedGroupTitle,
      ),
    [
      isCommand,
      tabGroupStore,
      searchStore,
      hasStaleWindowSnapshot,
      unnamedGroupTitle,
    ],
  )

  const filteredOptions = useMemo(() => {
    if (!resultMenuEnabled) {
      return []
    }
    return filterOptions(options, { inputValue: query })
  }, [options, query, filterOptions, resultMenuEnabled])

  const itemCount = filteredOptions.length
  const borderWidth = theme.mode === 'dark' ? 1 : 0
  const listHeight = getAutocompleteListHeight({
    itemCount,
    tabHeight,
    maxHeight: availableListHeight - 2 * borderWidth,
  })
  const rowViewportHeight = Math.max(0, listHeight - LISTBOX_VERTICAL_PADDING)

  const handleSelect = (option: SearchOption) => {
    if (!option || typeof option === 'string') return
    if ('isDivider' in option && option.isDivider) return

    // Retain the option before saving a draft that can change the results.
    actionStore.finishSearchResultInteraction()

    if (isCommand && 'command' in option) {
      option.command()
    } else {
      if ('activate' in option && option.activate) {
        if (windowStore?.hasStaleWindowSnapshot) return
        option.activate({ origin: 'search', reveal: true })
      } else if ('url' in option) {
        openURL(option.url)
      }
    }
    search('')
    handleOpenChange(false)
  }

  const onResultFocus = useCallback(
    (option: SearchOption | null) => {
      setFocusedKey(option ? getResultKey(option) : undefined)
      if (option instanceof Tab)
        focusStore.focus(option, {
          surface: 'search',
          origin: 'keyboard',
          moveDomFocus: false,
        })
      else focusStore.defocus()
    },
    [focusStore],
  )

  const {
    focusItem,
    focusList,
    hasResultFocus,
    hoverItem,
    highlightedIndex,
    listRef,
    getRootProps,
    getInputProps,
    getListboxProps,
    getItemProps,
  } = useCombobox({
    items: filteredOptions,
    listHeight: rowViewportHeight,
    inputValue: query,
    onInputValueChange: (value) => {
      if (value.startsWith('>')) {
        actionStore.openPalette(value.slice(1).trimStart())
        return
      }
      setDismissed(false)
      search(value)
    },
    onSelect: handleSelect,
    isItemDisabled: isResultDisabled,
    resultNavigation: !isCommand,
    getItemKey: getResultKey,
    onItemFocus: onResultFocus,
    isOpen,
    onOpenChange: handleOpenChange,
  })

  useLayoutEffect(() => {
    if (!isOpen || isCommand) return
    const controller = {
      hasFocus: hasResultFocus,
      focusTab: (id?: number) => {
        let index = filteredOptions.findIndex(
          (option) =>
            option instanceof Tab &&
            option.id === id &&
            !isResultDisabled(option),
        )
        if (index < 0)
          index = filteredOptions.findIndex(
            (option) => !isResultDisabled(option),
          )
        if (index < 0) focusList()
        else focusItem(index)
        return true
      },
    }
    searchStore.resultFocusController = controller
    return () => {
      if (searchStore.resultFocusController === controller)
        searchStore.resultFocusController = null
    }
  }, [
    isOpen,
    isCommand,
    filteredOptions,
    focusItem,
    focusList,
    hasResultFocus,
    searchStore,
  ])

  const menuTab = actionStore.menu?.searchTab
  const inputProps = getInputProps({ revealOnFocus: !menuTab })
  const rootProps = getRootProps()
  const listboxProps = getListboxProps()

  const paletteResultKey = actionStore.paletteOpen
    ? actionStore.paletteFocusTarget?.closest<HTMLElement>('[data-result-key]')
        ?.dataset.resultKey
    : undefined
  // A right-click menu can open the palette without focusing its row.
  // Keep that opener mounted until the palette restores focus next frame.
  useLayoutEffect(() => {
    if (paletteResultKey) setFocusedKey(paletteResultKey)
  }, [paletteResultKey])
  const retainedKey =
    actionStore.groupCreation?.searchResultKey ?? paletteResultKey ?? focusedKey
  const retainedIndex = useMemo(() => {
    if (menuTab) return filteredOptions.indexOf(menuTab)
    return retainedKey
      ? filteredOptions.findIndex((item) => getResultKey(item) === retainedKey)
      : -1
  }, [filteredOptions, menuTab, retainedKey])
  useLayoutEffect(() => {
    if (retainedIndex >= 0) listRef.current?.scrollToItem(retainedIndex)
  }, [listRef, retainedIndex, rowViewportHeight])

  // A Safari error can move the field after autofocus without resizing it.
  const safariError = isSafari && safariState.error
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!isOpen || !root) return

    const updateAvailableHeight = () => {
      const { bottom } = root.getBoundingClientRect()
      setAvailableListHeight(
        Math.floor(window.innerHeight - bottom - bottomInset),
      )
    }

    updateAvailableHeight()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(updateAvailableHeight)
    observer?.observe(root)
    if (safariError) {
      root
        .closest('main')
        ?.querySelectorAll('[data-safari-action-controls]')
        .forEach((notice) => observer?.observe(notice))
    }
    window.addEventListener('resize', updateAvailableHeight)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateAvailableHeight)
    }
  }, [bottomInset, isOpen, safariError])

  const handleScrollGesture = (event: React.WheelEvent | React.TouchEvent) => {
    // The details card renders outside the list but its events bubble here.
    const target = event.target as Node
    if (!event.currentTarget.contains(target)) return
    if (actionStore.menu?.searchTab) {
      // User scrolling releases the opener. A resize can scroll it into
      // view programmatically without dismissing the menu.
      searchInputRef.current?.focus({ preventScroll: true })
      actionStore.closeMenu()
    }
    const scroller = scrollRef.current
    const wheel = 'deltaY' in event
    if (
      !scroller?.contains(target) ||
      (wheel && (!event.deltaY || event.ctrlKey))
    )
      return
    if (
      hoverStore.hoveredSurface === 'search' &&
      document.activeElement?.closest('[data-tab-details-panel]') &&
      scroller.scrollHeight > scroller.clientHeight
    ) {
      // Move focus before the card unmounts so Enter follows the scrolled
      // selection instead of the global shortcut for the previous tab.
      searchInputRef.current?.focus({ preventScroll: true })
      hoverStore.hideTooltip(undefined, 'search')
    }
    if (document.activeElement === searchInputRef.current)
      scrollGesture.current = wheel ? { wheelY: event.clientY } : 'pan'
  }

  useLayoutEffect(() => {
    scrollGesture.current = null
  }, [isOpen, query, rowViewportHeight, tabHeight])

  const updateScrollHighlight = (scrollOffset: number) => {
    // At fractional display scales, a rounded keyboard scroll can come back
    // from react-window as unrequested. Only follow an actual user gesture.
    const gesture = scrollGesture.current
    const scroller = scrollRef.current
    if (
      !gesture ||
      !scroller ||
      document.activeElement !== searchInputRef.current
    )
      return
    const bottom = scrollOffset + scroller.clientHeight
    const first = Math.floor(scrollOffset / tabHeight)
    const end = Math.min(itemCount, Math.ceil(bottom / tabHeight))

    if (gesture === 'pan') {
      // A touch pan (including momentum) has no hover target. Keep a visible
      // selection, otherwise choose the nearest fully visible enabled row.
      if (highlightedIndex < 0) return
      const top = highlightedIndex * tabHeight
      if (top >= scrollOffset && top + tabHeight <= bottom) return
      const forward = top < scrollOffset
      let partial = -1
      for (
        let i = forward ? first : end - 1;
        i >= first && i < end;
        i += forward ? 1 : -1
      ) {
        if (isResultDisabled(filteredOptions[i])) continue
        if (i * tabHeight >= scrollOffset && (i + 1) * tabHeight <= bottom)
          return hoverItem(i)
        if (partial < 0) partial = i
      }
      if (partial >= 0) hoverItem(partial)
      return
    }

    // react-window disables pointer events while scrolling. Use the actual
    // offset, including partial rows and wheel deltas clamped at either end.
    const y = gesture.wheelY - scroller.getBoundingClientRect().top
    if (y < 0 || y >= scroller.clientHeight) return
    const index = Math.floor((scrollOffset + y) / tabHeight)
    if (!filteredOptions[index]) return
    if (!isResultDisabled(filteredOptions[index])) return hoverItem(index)

    // A group heading cannot be selected. Keep a visible selection or use
    // the next visible tab, falling back to the one above the heading.
    if (highlightedIndex >= first && highlightedIndex < end) return
    for (let i = index + 1; i < end; i++)
      if (!isResultDisabled(filteredOptions[i])) return hoverItem(i)
    for (let i = index - 1; i >= first; i--)
      if (!isResultDisabled(filteredOptions[i])) return hoverItem(i)
  }

  const handleEscape = () => {
    search('')
    setDismissed(true)
    handleOpenChange(false)
    searchInputRef.current?.blur()
  }

  return (
    <div
      {...rootProps}
      onKeyDown={(event) => {
        // Menus/details consume their own Escape. Once focus returns to a
        // result row, reset search exactly as when the input owns focus.
        if (event.key !== 'Escape' || isImeKey(event.nativeEvent)) return
        event.preventDefault()
        event.stopPropagation()
        handleEscape()
      }}
      onKeyUp={(event) => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      {...(actionStore.paletteOpen ? { inert: '' } : {})}
      aria-hidden={actionStore.paletteOpen || undefined}
      ref={(node) => {
        rootRef.current = node
        if (typeof rootProps.ref === 'function') {
          rootProps.ref(node)
        } else if (rootProps.ref) {
          rootProps.ref.current = node
        }
      }}
      className="toolbar-search"
      style={
        {
          '--toolbar-search-focus': uiColors.focusRing,
          '--toolbar-search-muted': uiColors.mutedText,
          '--toolbar-search-tab-secondary': uiColors.tabSecondaryText,
          color: uiColors.primaryText,
        } as React.CSSProperties
      }
    >
      {/* Input Field */}
      <div
        data-testid="toolbar-search-input"
        className="toolbar-search-input"
        onMouseDown={(event) => {
          // Decorative areas focus the field without briefly blurring it.
          if (event.target !== searchInputRef.current) event.preventDefault()
        }}
        onClick={() => {
          inputProps.onFocus()
          searchInputRef.current?.focus()
        }}
      >
        <span
          className="toolbar-search-icon"
          aria-hidden="true"
          style={{ width: DEFAULT_CONTROL_SIZE }}
        >
          <SearchIcon fontSize={20} />
        </span>
        <input
          ref={(node) => {
            searchInputRef.current = node
            if (typeof inputProps.ref === 'function') {
              inputProps.ref(node)
            } else if (inputProps.ref) {
              inputProps.ref.current = node
            }
          }}
          type="text"
          className="toolbar-search-field"
          value={inputProps.value}
          onChange={inputProps.onChange}
          onKeyDown={(event) => {
            scrollGesture.current = null
            if (isImeKey(event.nativeEvent)) return
            const highlighted = filteredOptions[highlightedIndex]
            if (
              event.altKey &&
              event.key === 'ArrowDown' &&
              highlighted instanceof Tab &&
              userStore.showTabTooltip
            ) {
              event.preventDefault()
              event.stopPropagation()
              hoverStore.openTooltip(highlighted.id, true, 'search')
              return
            }
            inputProps.onKeyDown(event)
          }}
          onFocus={() => {
            // Scrolling dismisses a menu by focusing search before closing it.
            // Stay at the menu's row instead of revealing an older selection.
            if (menuTab) hoverItem(retainedIndex)
            else if (focusedKey && highlightedIndex >= 0)
              listRef.current?.scrollToItem(highlightedIndex)
            setFocusedKey(undefined)
            setDismissed(false)
            startType()
            inputProps.onFocus()
          }}
          onBlur={(e) => {
            scrollGesture.current = null
            // Firefox can deliver input blur before the result's focus event.
            // Update the model first: ending typing otherwise lets the old
            // workspace row reclaim DOM focus during this transition.
            const nextRow =
              e.relatedTarget instanceof Element
                ? e.relatedTarget.closest<HTMLElement>('[role="option"]')
                : null
            const enteringResult =
              !isCommand && nextRow && rootRef.current?.contains(nextRow)
            if (enteringResult) {
              const option = filteredOptions.find(
                (option) =>
                  String(getResultKey(option)) === nextRow.dataset.resultKey,
              )
              if (option && !isResultDisabled(option)) onResultFocus(option)
            }
            stopType()
            // A delayed input blur must not close the list if the result
            // immediately opens a dialog or moves focus to the toolbar.
            if (!enteringResult) inputProps.onBlur(e as any)
          }}
          autoFocus={
            (autoFocus ?? userStore.autoFocusSearch) &&
            canMoveStartupFocus() &&
            !userStore.dialogOpen &&
            !shortcutStore.dialogOpen &&
            !actionStore.paletteOpen
          }
          placeholder={t(SEARCH_PLACEHOLDER)}
          aria-activedescendant={inputProps['aria-activedescendant']}
          aria-autocomplete={inputProps['aria-autocomplete']}
          aria-expanded={inputProps['aria-expanded']}
          role={inputProps.role}
        />
        {query && (
          <ControlIconButton
            aria-label={t('Clear search')}
            controlSize="compact"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation()
              searchInputRef.current?.focus()
              search('')
              setDismissed(true)
              handleOpenChange(false)
            }}
            style={{ width: 24, minWidth: 24, height: 24, minHeight: 24 }}
          >
            <CloseIcon fontSize={16} />
          </ControlIconButton>
        )}
        {!query && (
          <span className="toolbar-search-hint">{t(SEARCH_HINT)}</span>
        )}
      </div>

      <SearchTabMenu />

      {/* Dropdown Paper */}
      {isOpen && (itemCount > 0 || query.trim()) && (
        <div
          {...listboxProps}
          onMouseDown={(event) => {
            // Keep the clicked result available until its click handler runs.
            if (
              event.button < 2 &&
              actionStore.groupEditorSearchAnchor &&
              event.currentTarget.contains(event.target as Node)
            )
              event.stopPropagation()
          }}
          onClick={(event) => {
            // Inert headings and empty areas do not go through onSelect.
            if (event.currentTarget.contains(event.target as Node))
              actionStore.finishSearchResultInteraction(true)
          }}
          onWheel={handleScrollGesture}
          onMouseLeave={() => {
            // A wheel scroll may finish after the pointer leaves the list.
            if (scrollGesture.current) scrollGesture.current = 'pan'
          }}
          onMouseMove={(event) => {
            const gesture = scrollGesture.current
            if (!gesture || gesture === 'pan') return
            gesture.wheelY = event.clientY
            // During a wheel gesture the scroller receives moves instead of its rows.
            const scroller = scrollRef.current
            if (scroller && event.target === scroller)
              updateScrollHighlight(scroller.scrollTop)
          }}
          onPointerDown={(event) => {
            // Dragging the native scrollbar has no result under the pointer.
            if (event.target === scrollRef.current)
              scrollGesture.current = 'pan'
          }}
          onTouchMove={handleScrollGesture}
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 1300,
            backgroundColor: theme.palette.background.paper,
            color: theme.palette.text.primary,
            border: borderWidth
              ? `${borderWidth}px solid ${theme.palette.divider}`
              : undefined,
            // Keep react-window's row offsets and scrollToItem aligned.
            paddingTop: itemCount ? LISTBOX_PADDING_TOP : 0,
            paddingBottom: itemCount ? LISTBOX_PADDING_BOTTOM : 0,
            borderRadius: '0 0 4px 4px',
            boxShadow:
              '0 5px 5px -3px rgba(0,0,0,0.2), 0 8px 10px 1px rgba(0,0,0,0.14), 0 3px 14px 2px rgba(0,0,0,0.12)',
          }}
        >
          {itemCount === 0 ? (
            <div
              role="status"
              className="px-3 py-4 text-sm"
              style={{ color: theme.palette.text.secondary }}
            >
              {isCommand
                ? t('No matching commands')
                : hasStaleWindowSnapshot
                  ? t('Refresh to search open tabs')
                  : t('No matching tabs')}
            </div>
          ) : (
            <FixedSizeList
              ref={listRef}
              outerRef={scrollRef}
              onScroll={({ scrollOffset, scrollUpdateWasRequested }) => {
                if (!scrollUpdateWasRequested)
                  updateScrollHighlight(scrollOffset)
              }}
              itemData={{
                options: filteredOptions,
                retainedIndex,
                tabHeight,
                highlightedIndex,
                getItemProps,
                isCommand,
                query,
                theme,
                groupedSectionTabIds: groupedSectionTabIdsRef.current,
                onEditGroup: tabGroupStore?.canMutateGroups?.()
                  ? (groupId: number) => {
                      const anchor = searchInputRef.current
                      if (!anchor) return
                      hoverStore.hideTooltip(undefined, 'search')
                      // The search input stays mounted if a rename changes the results.
                      actionStore.editGroup(groupId, anchor)
                    }
                  : undefined,
                searchMatchMode: searchMatchModeRef.current,
              }}
              height={rowViewportHeight}
              width="100%"
              innerElementType={SearchResultList}
              itemSize={tabHeight}
              overscanCount={5}
              itemCount={itemCount}
              itemKey={(index, data) => getResultKey(data.options[index])}
            >
              {SearchResultRow}
            </FixedSizeList>
          )}
        </div>
      )}
    </div>
  )
})

export default AutocompleteSearch
