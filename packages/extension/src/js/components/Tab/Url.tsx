import React from 'react'
import { observer } from 'mobx-react-lite'
import { useTheme } from 'components/hooks/useTheme'
import { useStore } from 'components/hooks/useStore'
import { getUiColorTokens } from 'libs/uiColorTokens'

export interface UrlProps {
  tab: {
    /**
     * The tab's URL.
     */
    url: string
  }
  /**
   * Whether the tab should use the classic duplicate cue.
   */
  duplicated?: boolean
  /**
   * Get the highlight node based on the query.
   */
  getHighlightNode: (url: string) => React.ReactNode
}

export default observer(function Url(props: UrlProps) {
  const {
    tab: { url },
    getHighlightNode,
    duplicated,
  } = props
  const { userStore } = useStore()
  const isDarkTheme = useTheme()
  const uiColors = getUiColorTokens(
    isDarkTheme,
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  return (
    <div
      className="w-full overflow-hidden truncate text-xs transition-colors"
      style={{
        color: duplicated
          ? uiColors.duplicateAccent
          : uiColors.tabSecondaryText,
      }}
    >
      {getHighlightNode(url)}
    </div>
  )
})
