import React, { useEffect, useImperativeHandle, useRef, useState } from 'react'
import Popover from 'components/ui/Popover'
import { useAppTheme } from 'libs/appTheme'
import { restoreDialogFocusTarget } from 'libs/dialogFocus'
import { observer } from 'mobx-react-lite'
import { isImeKey } from 'libs/ime'
import { t } from 'libs/translation'
import GroupColorPicker from './GroupColorPicker'

type Props = {
  anchorEl: HTMLElement | null
  groupId: number
  commitDraftRef?: React.Ref<() => void>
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
    commitDraftRef,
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
  useImperativeHandle(commitDraftRef, () => commitTitle)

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
      onClose={(reason) => {
        commitTitle()
        if (reason === 'escape') closeFromKeyboard()
        else onClose()
      }}
      className="tab-group-editor"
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
        onBlur={(event) => {
          if (skipBlurCommitRef.current) {
            skipBlurCommitRef.current = false
            return
          }
          // Some browsers leave focus unset on a color click. Outside clicks
          // save on close, so only commit when focus moves to another control.
          const { currentTarget, relatedTarget } = event
          if (relatedTarget && !currentTarget.contains(relatedTarget)) {
            commitTitle()
          }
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
        <GroupColorPicker
          selectedColor={initialColor}
          onSelect={onRecolor}
          colorsTestId={`tab-group-editor-colors-${groupId}`}
          optionTestId={(color) => `tab-group-editor-color-${groupId}-${color}`}
        />
      </div>
    </Popover>
  )
})
