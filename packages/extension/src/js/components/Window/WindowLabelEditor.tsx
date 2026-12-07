import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ControlIconButton from 'components/ControlIconButton'
import Tooltip from 'components/ui/Tooltip'
import { CheckActionIcon } from 'icons/actionIcons'
import { useAppTheme } from 'libs/appTheme'
import { isImeKey } from 'libs/ime'
import log from 'libs/log'
import { t } from 'libs/translation'
import {
  DISMISS_WINDOW_LABEL_EDITOR,
  MAX_WINDOW_LABEL_LENGTH,
} from 'libs/windowLabel'

type Props = {
  label: string
  onSave: (label: string) => Promise<void>
  onDismiss: (restoreFocus: boolean) => void
}

export default function WindowLabelEditor({ label, onSave, onDismiss }: Props) {
  const theme = useAppTheme()
  const editorRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pressedKey = useRef<'Enter' | 'Escape' | null>(null)
  const [draft, setDraft] = useState(label)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const saveLabel = t('Save window label')
  const saveError = t('Could not save the window label. Try again.')

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
    inputRef.current?.select()
  }, [])

  useEffect(() => {
    const dismiss = () => onDismiss(false)
    const dismissOnOutsidePointer = (event: PointerEvent) => {
      if (!editorRef.current?.contains(event.target as Node)) dismiss()
    }
    document.addEventListener('pointerdown', dismissOnOutsidePointer, true)
    document.addEventListener(DISMISS_WINDOW_LABEL_EDITOR, dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismissOnOutsidePointer, true)
      document.removeEventListener(DISMISS_WINDOW_LABEL_EDITOR, dismiss)
    }
  }, [onDismiss])

  const save = async () => {
    if (saving) return
    setSaving(true)
    setFailed(false)
    try {
      await onSave(draft)
      if (editorRef.current) onDismiss(true)
    } catch (error) {
      log.warn('Could not save window label', error)
      setFailed(true)
      setSaving(false)
    }
  }

  return (
    <div
      ref={editorRef}
      className="flex h-8 min-h-[30px] w-full min-w-0 items-center rounded-md border focus-within:ring-1"
      style={{
        backgroundColor: theme.palette.background.paper,
        borderColor: failed
          ? theme.palette.danger.activeColor
          : theme.palette.primary.main,
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          onDismiss(false)
        }
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (isImeKey(event.nativeEvent)) {
          pressedKey.current = null
          return
        }
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        event.preventDefault()
        if (!event.repeat) pressedKey.current = event.key
      }}
      onKeyUp={(event) => {
        event.stopPropagation()
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        const startedHere = pressedKey.current === event.key
        if (startedHere) pressedKey.current = null
        // The IME can finish composing before the key is released.
        if (!startedHere || isImeKey(event.nativeEvent) || saving) return
        event.preventDefault()
        // Keep focus inside the editor until Enter has stopped repeating.
        if (event.key === 'Enter') void save()
        else onDismiss(true)
      }}
      data-window-label-editor=""
      data-testid="window-label-editor"
    >
      <input
        ref={inputRef}
        type="text"
        dir="auto"
        autoComplete="off"
        aria-label={t('Window label')}
        aria-invalid={failed || undefined}
        placeholder={t('Window label')}
        value={draft}
        maxLength={MAX_WINDOW_LABEL_LENGTH}
        readOnly={saving}
        onChange={(event) => {
          setDraft(event.target.value)
          if (failed) setFailed(false)
        }}
        className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-sm outline-none"
      />
      {failed ? (
        <span className="sr-only" role="alert">
          {saveError}
        </span>
      ) : null}
      <Tooltip
        title={failed ? saveError : saveLabel}
        open={failed || undefined}
      >
        <ControlIconButton
          type="button"
          aria-label={saveLabel}
          controlSize="compact"
          disabled={saving}
          onClick={() => void save()}
        >
          <CheckActionIcon fontSize={16} />
        </ControlIconButton>
      </Tooltip>
    </div>
  )
}
