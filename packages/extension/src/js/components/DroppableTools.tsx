import { canMoveTabs } from 'libs/browserCapabilities'
import React from 'react'
import { observer } from 'mobx-react-lite'
import { useDrop } from 'react-dnd'
import { useAppTheme } from 'libs/appTheme'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { OpenInNewIcon } from 'icons/materialIcons'
import { ItemTypes } from 'libs/react-dnd'
import { getNewWindowMoveHint } from 'libs/tabMovePlan'
import { useStore } from './hooks/useStore'
import Tools from './Tools'
import { t } from 'libs/translation'

type Props = {
  showSearchResultMenu: boolean
}

export default observer(({ showSearchResultMenu }: Props) => {
  const { dragStore, tabStore, userStore } = useStore()
  const theme = useAppTheme()
  const dark = theme.mode === 'dark'
  const highContrast = userStore.increaseContrast
  const colors = getUiColorTokens(dark, userStore.uiPreset, highContrast)
  const accent = dark ? '129, 140, 248' : '79, 70, 229'
  const getBlockedHint = () => getNewWindowMoveHint(tabStore.sources)
  const blockedHint = getBlockedHint()
  const [dropProps, drop] = useDrop({
    accept: ItemTypes.TAB,
    drop: () => {
      dragStore.dropToNewWindow()
    },
    canDrop: () => canMoveTabs && !getBlockedHint(),
    hover: (_, monitor) => {
      const targetId = monitor.getHandlerId()
      if (targetId) {
        dragStore.setDropPreviewTarget({
          targetId,
          destination: 'new-window',
          blockedHint: getBlockedHint(),
        })
      }
    },
    collect: (monitor) => {
      return {
        draggingTab: monitor.getItemType() === ItemTypes.TAB,
        targetId: monitor.getHandlerId(),
        isOver: monitor.isOver({ shallow: true }),
      }
    },
  })
  const { draggingTab, isOver, targetId } = dropProps
  const tintOpacity =
    isOver && !blockedHint
      ? highContrast
        ? 0.25
        : 0.16
      : highContrast
        ? 0.08
        : 0.03
  if (canMoveTabs && draggingTab) {
    const label = t(blockedHint || 'Drop to create a new window')
    return (
      <div
        ref={drop}
        onDragLeave={(event) => {
          const toolbar = event.currentTarget
          // A rejected drop can fire dragleave while the pointer is still
          // over the toolbar. Use the pointer position if no target is named.
          const next =
            event.relatedTarget ??
            toolbar.ownerDocument.elementFromPoint(event.clientX, event.clientY)
          if (!targetId || (next instanceof Node && toolbar.contains(next))) {
            return
          }
          // React DnD can retain the last hover when the pointer leaves the frame.
          dragStore.clearDropPreviewTarget(targetId)
        }}
        data-testid="new-window-drop-target"
        aria-label={label}
        aria-disabled={blockedHint ? true : undefined}
        className="search-header-drop-target flex items-center justify-center gap-2 h-12 px-3 text-sm font-medium shrink-0 z-10"
        style={{
          backgroundColor: colors.toolbarShellBackground,
          backgroundImage: blockedHint
            ? undefined
            : `linear-gradient(rgba(${accent}, ${tintOpacity}), rgba(${accent}, ${tintOpacity}))`,
          boxShadow: blockedHint
            ? undefined
            : `inset 0 0 0 ${isOver ? 2 : 1}px rgba(${accent}, ${isOver ? 1 : highContrast ? 0.6 : 0.35})`,
          color: blockedHint
            ? theme.palette.text.secondary
            : colors.primaryText,
          transition: 'box-shadow 140ms ease',
        }}
      >
        {!blockedHint && (
          <OpenInNewIcon style={{ fontSize: 18, color: `rgb(${accent})` }} />
        )}
        <span>{label}</span>
      </div>
    )
  }
  return <Tools showSearchResultMenu={showSearchResultMenu} />
})
