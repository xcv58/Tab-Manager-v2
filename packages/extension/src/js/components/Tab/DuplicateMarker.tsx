import React from 'react'
import { observer } from 'mobx-react-lite'
import { useStore } from 'components/hooks/useStore'
import { useTheme } from 'components/hooks/useTheme'
import { TabProps } from 'components/types'

export default observer((props: TabProps) => {
  const { userStore } = useStore()
  const isDarkTheme = useTheme()
  const {
    tab: { isDuplicated, isFocused, isSelected },
  } = props
  const visible =
    userStore.highlightDuplicatedTab &&
    isDuplicated &&
    userStore.uiPreset !== 'classic'
  const emphasizeMarker = isFocused || isSelected
  const lineColor = isDarkTheme
    ? emphasizeMarker
      ? 'rgba(191, 205, 229, 0.96)'
      : 'rgba(179, 197, 223, 0.8)'
    : emphasizeMarker
      ? '#475569'
      : userStore.increaseContrast
        ? '#53647c'
        : '#64748b'

  return (
    <div
      className="flex h-10 shrink-0 items-center justify-end"
      style={{ width: 4, paddingRight: 1 }}
    >
      <span
        data-testid={`tab-duplicate-marker-${props.tab.id}`}
        aria-hidden="true"
        className="block rounded-full transition-opacity duration-150"
        style={{
          opacity: visible ? 1 : 0,
          backgroundColor: lineColor,
          width: 2,
          height: 12,
        }}
      />
    </div>
  )
})
