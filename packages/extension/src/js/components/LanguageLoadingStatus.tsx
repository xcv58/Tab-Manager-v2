import React from 'react'
import { observer } from 'mobx-react-lite'
import { useAppTheme } from 'libs/appTheme'
import { isLanguageLoading, t } from 'libs/translation'

export default observer(function LanguageLoadingStatus() {
  const { palette, zIndex } = useAppTheme()
  if (!isLanguageLoading()) return null

  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-3 left-3 flex items-center gap-2 rounded border px-2 py-1 text-xs"
      style={{
        zIndex: zIndex.tooltip + 1,
        backgroundColor: palette.background.paper,
        borderColor: palette.divider,
        color: palette.text.primary,
      }}
    >
      <span
        aria-hidden="true"
        className="h-3 w-3 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
      />
      {t('Loading translation…')}
    </div>
  )
})
