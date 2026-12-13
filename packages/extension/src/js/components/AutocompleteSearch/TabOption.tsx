import { t } from 'libs/translation'
import React, { SyntheticEvent, useCallback } from 'react'
import { observer } from 'mobx-react-lite'
import classNames from 'classnames'
import { useAppTheme } from 'libs/appTheme'
import CloseButton from 'components/CloseButton'
import HighlightNode from 'components/HighlightNode'
import RowActionSlot from 'components/RowActionSlot'
import RowActionRail from 'components/RowActionRail'
import ContainerOrGroupIndicator from 'components/Tab/ContainerOrGroupIndicator'
import DuplicateMarker from 'components/Tab/DuplicateMarker'
import Icon from 'components/Tab/Icon'
import Pin from 'components/Tab/Pin'
import { contextMenuHandlers } from 'components/hooks/useActionMenu'
import TabTools from 'components/Tab/TabTools'
import { useStore } from 'components/hooks/useStore'
import { getChromeTabGroupColor } from 'libs/chromeTabGroupColors'
import { MIN_INTERACTIVE_ROW_HEIGHT } from 'libs/layoutMetrics'
import { matchesSearchText, type SearchMatchMode } from 'libs/searchMatching'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { getTabLabel } from 'libs/windowLabel'
import Tab from 'stores/Tab'
import TabDetailsAnchor from 'components/Tab/TabDetailsAnchor'
import TabTitle from 'components/Tab/TabTitle'

type Props = {
  tab: Tab
  showInlineGroupBadge?: boolean
  matchMode?: SearchMatchMode
}

export default observer(function TabOption(props: Props) {
  const { tab, showInlineGroupBadge = true, matchMode = 'fuzzy' } = props
  const { searchStore, tabGroupStore, userStore, actionStore } = useStore()
  const { query } = searchStore
  const theme = useAppTheme()
  const uiColors = getUiColorTokens(
    theme.mode === 'dark',
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  const classicDuplicate =
    userStore.uiPreset === 'classic' &&
    userStore.highlightDuplicatedTab &&
    tab.isDuplicated
  const urlOpacity = classicDuplicate
    ? theme.mode === 'dark'
      ? 'opacity-100'
      : 'opacity-90'
    : 'opacity-75'
  const hasTabGroupsApi = !!tabGroupStore?.hasTabGroupsApi?.()
  const tabGroup =
    hasTabGroupsApi && !tabGroupStore.isNoGroupId(tab.groupId)
      ? tabGroupStore.getTabGroup(tab.groupId)
      : null
  const groupLabel = tabGroup ? tab.groupTitle || t('Unnamed group') : ''
  const showGroupContext = !!groupLabel
  const showInlineGroupContext = showGroupContext && showInlineGroupBadge
  const groupColor = getChromeTabGroupColor(tabGroup?.color)
  const showGroupTitle = matchesSearchText(groupLabel, query, matchMode)

  const removeTab = () => {
    if (tab.removing) return
    actionStore.finishSearchResultInteraction(true)
    tab.remove()
  }

  const onRemove = (event: React.SyntheticEvent) => {
    event.stopPropagation()
    removeTab()
  }

  const onAuxClick = (event: SyntheticEvent) => {
    if (event.button === 1) removeTab()
  }

  const getHighlightNode = useCallback(
    (text) => {
      if (!query) {
        return text
      }
      return <HighlightNode query={query} text={text} mode={matchMode} />
    },
    [matchMode, query],
  )

  const rowButton = (
    <button
      className="group m-0 flex h-12 flex-1 flex-col justify-center overflow-hidden rounded-sm text-left text-base"
      style={{
        minHeight: MIN_INTERACTIVE_ROW_HEIGHT,
        color: classicDuplicate ? uiColors.duplicateTitle : undefined,
      }}
      onAuxClick={onAuxClick}
    >
      <TabTitle
        showDuplicateIcon={classicDuplicate && userStore.increaseContrast}
      >
        {getHighlightNode(getTabLabel(tab))}
      </TabTitle>
      {(userStore.showUrl || showInlineGroupContext) && (
        <div
          className={classNames(
            'flex w-full items-center gap-1 overflow-hidden text-xs transition-colors group-hover:opacity-100',
            urlOpacity,
            {
              'group-hover:text-gray-900':
                theme.mode !== 'dark' && !classicDuplicate,
              'group-hover:text-gray-100':
                theme.mode === 'dark' && !classicDuplicate,
            },
          )}
          style={{
            color: classicDuplicate
              ? uiColors.duplicateUrl
              : uiColors.mutedText,
          }}
        >
          {showInlineGroupContext && (
            <span
              className={classNames(
                'inline-flex h-5 min-w-0 items-center truncate rounded-md px-1.5 text-[0.68rem] font-medium leading-4',
                {
                  'max-w-[45%] shrink-0': userStore.showUrl,
                  'max-w-full': !userStore.showUrl,
                },
              )}
              style={{
                backgroundColor: groupColor.line,
                color: groupColor.chipText,
              }}
              data-testid={`search-tab-group-chip-${tab.id}`}
            >
              {showGroupTitle ? getHighlightNode(groupLabel) : groupLabel}
            </span>
          )}
          {userStore.showUrl && (
            <div
              className={classNames('min-w-0 overflow-hidden truncate', {
                'flex-1': showInlineGroupContext,
                'w-full': !showInlineGroupContext,
              })}
            >
              {getHighlightNode(tab.url)}
            </div>
          )}
        </div>
      )}
    </button>
  )

  return (
    <div
      tabIndex={-1}
      className="relative flex items-center w-full"
      data-testid={`search-tab-row-${tab.id}`}
      onMouseDown={(event) => {
        // Let the context menu capture the clicked tab before the draft saves.
        if (event.button === 2 && actionStore.groupEditorSearchAnchor)
          event.stopPropagation()
      }}
      {...contextMenuHandlers(actionStore, `search-tab-${tab.id}`, tab)}
    >
      {tab.pinned && <Pin />}
      <Icon tab={tab} faked liveIcon />
      <TabDetailsAnchor tab={tab} surface="search">
        {rowButton}
      </TabDetailsAnchor>
      <RowActionRail tail={<DuplicateMarker tab={tab} faked />}>
        <TabTools tab={tab} faked />
        <RowActionSlot>
          <CloseButton
            onClick={onRemove}
            disabled={tab.removing}
            size="compact"
          />
        </RowActionSlot>
      </RowActionRail>
      <ContainerOrGroupIndicator
        groupId={tab.groupId}
        cookieStoreId={tab.cookieStoreId}
      />
    </div>
  )
})
