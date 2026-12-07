import React from 'react'
import classNames from 'classnames'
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

export default (props: UrlProps) => {
  const {
    tab: { url },
    getHighlightNode,
    duplicated,
  } = props
  const { userStore } = useStore()
  const { increaseContrast } = userStore
  const isDarkTheme = useTheme()
  const uiColors = getUiColorTokens(
    isDarkTheme,
    duplicated ? 'classic' : 'modern',
    increaseContrast,
  )
  const urlColor = isDarkTheme
    ? increaseContrast
      ? '#d2dbe6'
      : '#c2ccd8'
    : increaseContrast
      ? uiColors.mutedText
      : '#53647c'
  return (
    <div
      className={classNames(
        'w-full overflow-hidden truncate text-xs transition-colors group-hover:opacity-100',
        duplicated && isDarkTheme ? 'opacity-100' : 'opacity-90',
        {
          'group-hover:text-gray-900': !isDarkTheme && !duplicated,
          'group-hover:text-gray-100': isDarkTheme && !duplicated,
        },
      )}
      style={{
        color: duplicated ? uiColors.duplicateUrl : urlColor,
      }}
    >
      {getHighlightNode(url)}
    </div>
  )
}
