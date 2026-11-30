import React, { useEffect, useRef, useState } from 'react'
import Popover from 'components/ui/Popover'
import { useAppTheme } from 'libs/appTheme'
import { restoreDialogFocusTarget } from 'libs/dialogFocus'
import { observer } from 'mobx-react-lite'
import { isImeKey } from 'libs/ime'
import { t } from 'libs/translation'
import {
  CHROME_TAB_GROUP_COLOR_ORDER,
  getChromeTabGroupColor,
} from 'libs/chromeTabGroupColors'

type Props = {
  anchorEl: HTMLElement | null
  groupId: number
  initialColor: chrome.tabGroups.ColorEnum
  initialTitle: string
  open: boolean
  onClose: () => void
  onRecolor: (color: chrome.tabGroups.ColorEnum) => void
  onRename: (title: string) => void
}

export default observer((props: Props) => {
  const {
    anchorEl,
    groupId,
    initialColor,
    initialTitle,
    open,
    onClose,
    onRename,
    onRecolor,
  } = props
  const [title, setTitle] = useState(initialTitle)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const committedTitleRef = useRef(initialTitle)
  const skipBlurCommitRef = useRef(false)
  const theme = useAppTheme()

  useEffect(() => {
    if (!open) {
      return
    }
    setTitle(initialTitle)
    committedTitleRef.current = initialTitle
    skipBlurCommitRef.current = false
    window.requestAnimationFrame(() => {
      titleInputRef.current?.focus()
      titleInputRef.current?.select()
    })
  }, [open, initialTitle])

  const commitTitle = () => {
    if (title === committedTitleRef.current) {
      return
    }
    committedTitleRef.current = title
    onRename(title)
  }
  const closeFromKeyboard = () => {
    onClose()
    restoreDialogFocusTarget(anchorEl, () =>
      document.querySelector<HTMLInputElement>('.toolbar-search-field'),
    )
  }

  if (!open) return null

  return (
    <Popover
      anchorEl={anchorEl}
      open={open}
      onClose={() => {
        commitTitle()
        onClose()
      }}
      style={{
        width: 320,
        maxWidth: 'calc(100vw - 32px)',
        borderRadius: 12,
        padding: 12,
        overflow: 'visible',
      }}
    >
      <div
        data-testid={`tab-group-editor-${groupId}`}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || isImeKey(event.nativeEvent)) return
          event.preventDefault()
          event.stopPropagation()
          commitTitle()
          closeFromKeyboard()
        }}
      >
        <input
          ref={titleInputRef}
          className="w-full rounded-2xl border-2 px-4 py-2 text-2xl font-medium outline-none"
          style={{
            backgroundColor: 'transparent',
            borderColor: theme.palette.primary.main,
            caretColor: theme.palette.text.primary,
            color: theme.palette.text.primary,
            colorScheme: theme.mode,
          }}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            if (skipBlurCommitRef.current) {
              skipBlurCommitRef.current = false
              return
            }
            commitTitle()
          }}
          onKeyDown={(event) => {
            if (isImeKey(event.nativeEvent)) return
            if (event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              commitTitle()
              closeFromKeyboard()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              skipBlurCommitRef.current = true
              setTitle(initialTitle)
              closeFromKeyboard()
            }
          }}
          data-testid={`tab-group-editor-title-${groupId}`}
          aria-label={t('Group name')}
        />
        <div
          className="mt-3 grid grid-cols-9 gap-1"
          data-testid={`tab-group-editor-colors-${groupId}`}
          role="group"
          aria-label={t('Group color')}
        >
          {CHROME_TAB_GROUP_COLOR_ORDER.map((color) => {
            const colorMeta = getChromeTabGroupColor(color)
            const selected = color === initialColor
            const colorLabel = t(color)
            return (
              <button
                key={color}
                className="group-color-option relative grid aspect-square w-full place-items-center rounded-full"
                aria-label={colorLabel}
                aria-pressed={selected}
                style={
                  {
                    '--group-color-focus': theme.palette.text.primary,
                    '--group-color-hover': theme.palette.action.hover,
                  } as React.CSSProperties
                }
                onClick={() => onRecolor(color)}
                data-testid={`tab-group-editor-color-${groupId}-${color}`}
                title={colorLabel}
              >
                <span
                  className="pointer-events-none relative rounded-full"
                  style={{
                    width: 20,
                    height: 20,
                    backgroundColor: colorMeta.line,
                  }}
                >
                  {selected && (
                    <span
                      className="absolute rounded-full"
                      style={{
                        inset: 3,
                        border: `2px solid ${theme.palette.background.paper}`,
                      }}
                    />
                  )}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </Popover>
  )
})
