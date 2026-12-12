import React from 'react'
import { observer } from 'mobx-react-lite'
import { BlockedDropIcon } from 'icons/actionIcons'
import { useAppTheme } from 'libs/appTheme'
import { mixedDropHint } from 'libs/tabMovePlan'
import { plural, t } from 'libs/translation'
import { getUiColorTokens } from 'libs/uiColorTokens'
import CloseButton from 'components/CloseButton'
import { useStore } from 'components/hooks/useStore'

export default observer(function DropNotification() {
  const { dragStore, tabStore, userStore, actionStore } = useStore()
  const theme = useAppTheme()
  const failure = dragStore.dropFailure
  const previousFailure = React.useRef(failure)
  React.useEffect(() => {
    // Reselecting the same tabs later should not revive an old warning.
    if (!failure && previousFailure.current) dragStore.dismissDropFailure()
    previousFailure.current = failure
  }, [dragStore, failure])
  if (!failure) return null

  const dark = theme.mode === 'dark'
  const colors = getUiColorTokens(
    dark,
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  const retry = () => {
    actionStore.openPalette()
    if (!actionStore.paletteOpen) return
    actionStore.chooseAnotherMoveDestination()
    if (actionStore.choosingDestination) dragStore.dismissDropFailure()
  }

  return (
    <div
      data-testid="drop-notification"
      className="drop-notification pointer-events-auto flex shrink-0 items-start self-end border shadow-lg"
      style={{
        backgroundColor: colors.toolbarShellBackground,
        color: colors.primaryText,
        borderColor: colors.toolbarShellBorderColor,
        borderRadius: userStore.uiPreset === 'classic' ? 0 : 12,
      }}
    >
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-full"
        style={{
          width: 30,
          height: 30,
          backgroundColor: theme.palette.danger.hoverBg,
          color: theme.palette.danger.activeColor,
        }}
      >
        <BlockedDropIcon fontSize={18} />
      </span>
      <div className="drop-notification-body flex min-w-0 flex-1 flex-col self-stretch">
        <div
          role="alert"
          className="overflow-y-auto overscroll-contain font-medium leading-snug"
        >
          {t(failure)}
        </div>
        <div className="drop-notification-meta flex shrink-0 flex-wrap items-center justify-between">
          <span style={{ color: colors.mutedText }}>
            {plural(tabStore.selection.size, {
              one: '{count} tab selected',
              other: '{count} tabs selected',
            })}
          </span>
          {failure !== mixedDropHint && (
            <button
              type="button"
              className="rounded-md font-semibold hover:underline focus-visible:ring disabled:cursor-not-allowed"
              disabled={actionStore.busy}
              style={{
                padding: '4px 10px',
                color: actionStore.busy
                  ? colors.mutedText
                  : dark
                    ? '#bfdbfe'
                    : '#1d4ed8',
                backgroundColor: theme.palette.action.selected,
              }}
              onClick={retry}
            >
              {t('Try again')}
            </button>
          )}
        </div>
      </div>
      <CloseButton
        size="compact"
        tone="default"
        aria-label={t('Dismiss')}
        onClick={dragStore.dismissDropFailure}
      />
    </div>
  )
})
