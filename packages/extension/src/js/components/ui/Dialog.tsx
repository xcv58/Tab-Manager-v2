import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Fade } from 'components/ui/Transition'
import { OverlayContainerContext } from './OverlayContainer'
import { useAppTheme } from 'libs/appTheme'
import { isSafari } from 'libs/browserCapabilities'
import { isImeKey } from 'libs/ime'

const openDialogStack: HTMLDivElement[] = []

const removeDialogFromStack = (dialogNode: HTMLDivElement | null) => {
  if (!dialogNode) {
    return
  }

  const index = openDialogStack.lastIndexOf(dialogNode)
  if (index >= 0) {
    openDialogStack.splice(index, 1)
  }
}

export interface DialogProps {
  open: boolean
  onClose: () => void
  children: React.ReactNode
  fullWidth?: boolean
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl'
  fullScreen?: boolean
  disableRestoreFocus?: boolean
  transitionDuration?: number | { enter: number; exit: number }
  style?: React.CSSProperties
  'data-testid'?: string
  'aria-labelledby'?: string
}

const maxWidthMap: Record<string, number> = {
  sm: 600,
  md: 900,
  lg: 1200,
  xl: 1536,
}

/**
 * Local dialog replacing MUI `Dialog`.
 * Portal-based modal with backdrop, focus trapping, Escape key, and fade transition.
 */
export default function Dialog({
  open,
  onClose,
  children,
  fullWidth,
  maxWidth = 'sm',
  fullScreen,
  disableRestoreFocus,
  transitionDuration = 225,
  style,
  'data-testid': testId,
  'aria-labelledby': ariaLabelledBy,
}: DialogProps) {
  const theme = useAppTheme()
  const dialogRef = useRef<HTMLDivElement>(null)
  const [overlayContainer, setOverlayContainer] = useState<HTMLElement | null>(
    null,
  )
  const setDialogRef = useCallback((node: HTMLDivElement | null) => {
    dialogRef.current = node
    setOverlayContainer(node)
  }, [])
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const isTopmostDialog = useCallback(() => {
    const dialogNode = dialogRef.current
    return (
      !!dialogNode && openDialogStack[openDialogStack.length - 1] === dialogNode
    )
  }, [])

  const getFocusableElements = useCallback(() => {
    const dialogNode = dialogRef.current
    if (!dialogNode) {
      return []
    }

    const selector = [
      'button',
      '[href]',
      'input',
      'select',
      'textarea',
      '[contenteditable]:not([contenteditable="false"])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ')

    return Array.from(
      dialogNode.querySelectorAll<HTMLElement>(selector),
    ).filter((element) => {
      if (
        element.tabIndex < 0 ||
        element.closest('[hidden], [aria-hidden="true"], [inert]')
      ) {
        return false
      }
      if ('disabled' in element && element.disabled) {
        return false
      }
      return true
    })
  }, [])

  const focusInitialElement = useCallback(() => {
    const focusableElements = getFocusableElements()
    if (focusableElements.length) {
      focusableElements[0].focus()
      return
    }
    dialogRef.current?.focus()
  }, [getFocusableElements])

  const restoreFocus = useCallback(() => {
    if (disableRestoreFocus) {
      return
    }
    previousFocusRef.current?.focus()
  }, [disableRestoreFocus])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented || isImeKey(e) || !isTopmostDialog()) {
        return
      }

      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }

      if (e.key !== 'Tab') {
        return
      }

      const focusableElements = getFocusableElements()
      if (!focusableElements.length) {
        e.preventDefault()
        dialogRef.current?.focus()
        return
      }

      const firstElement = focusableElements[0]
      const lastElement = focusableElements[focusableElements.length - 1]
      const activeElement = document.activeElement as HTMLElement | null
      const isFocusInsideDialog = !!(
        activeElement && dialogRef.current?.contains(activeElement)
      )

      // Safari's default keyboard setting skips buttons during native Tab
      // navigation. Move focus explicitly so every modal control is reachable.
      if (isSafari) {
        e.preventDefault()
        const index = activeElement
          ? focusableElements.indexOf(activeElement)
          : -1
        const nextIndex =
          index < 0
            ? e.shiftKey
              ? focusableElements.length - 1
              : 0
            : (index + (e.shiftKey ? -1 : 1) + focusableElements.length) %
              focusableElements.length
        focusableElements[nextIndex].focus()
        return
      }

      if (e.shiftKey) {
        if (!isFocusInsideDialog || activeElement === firstElement) {
          e.preventDefault()
          lastElement.focus()
        }
        return
      }

      if (!isFocusInsideDialog || activeElement === lastElement) {
        e.preventDefault()
        firstElement.focus()
      }
    },
    [getFocusableElements],
  )

  useEffect(() => {
    if (open) {
      if (!wasOpenRef.current) {
        previousFocusRef.current = document.activeElement as HTMLElement
        removeDialogFromStack(dialogRef.current)
        if (dialogRef.current) {
          openDialogStack.push(dialogRef.current)
        }
        requestAnimationFrame(() => {
          focusInitialElement()
        })
      }
      document.addEventListener('keydown', handleKeyDown)
    } else if (wasOpenRef.current) {
      removeDialogFromStack(dialogRef.current)
      restoreFocus()
    }

    wasOpenRef.current = open

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [focusInitialElement, handleKeyDown, open, restoreFocus])

  useEffect(() => {
    return () => {
      removeDialogFromStack(dialogRef.current)
      if (wasOpenRef.current) {
        restoreFocus()
      }
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleKeyDown, restoreFocus])

  const enterMs =
    typeof transitionDuration === 'number'
      ? transitionDuration
      : transitionDuration.enter

  if (!open) return null

  return createPortal(
    <Fade in={open} timeout={enterMs}>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1300,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* Backdrop */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
          }}
          onClick={onClose}
          aria-hidden="true"
        />
        {/* Dialog paper */}
        <div
          ref={setDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={ariaLabelledBy}
          tabIndex={-1}
          data-testid={testId}
          style={{
            position: 'relative',
            outline: 'none',
            borderRadius: fullScreen ? 0 : 8,
            boxShadow:
              '0 11px 15px -7px rgba(0,0,0,0.2), 0 24px 38px 3px rgba(0,0,0,0.14)',
            backgroundColor: theme.palette.background.paper,
            color: theme.palette.text.primary,
            margin: fullScreen ? 0 : 32,
            width: fullScreen ? '100vw' : fullWidth ? '100%' : undefined,
            maxWidth: fullScreen
              ? '100vw'
              : fullWidth
                ? maxWidthMap[maxWidth] || maxWidthMap.sm
                : undefined,
            height: fullScreen ? '100vh' : undefined,
            maxHeight: fullScreen ? '100vh' : 'calc(100% - 64px)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            ...style,
          }}
        >
          <OverlayContainerContext.Provider value={overlayContainer}>
            {children}
          </OverlayContainerContext.Provider>
        </div>
      </div>
    </Fade>,
    document.body,
  )
}

/* -------------------------------------------------------------------------- */
/*  DialogTitle                                                                */
/* -------------------------------------------------------------------------- */

export function DialogTitle({
  children,
  style,
}: {
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  return (
    <div
      style={{
        padding: '16px 24px',
        fontSize: '1.25rem',
        fontWeight: 500,
        lineHeight: 1.6,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  DialogContent                                                              */
/* -------------------------------------------------------------------------- */

export function DialogContent({
  children,
  style,
}: {
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  return (
    <div
      style={{
        flex: 1,
        overflowY: 'auto',
        padding: '8px 24px 20px',
        ...style,
      }}
    >
      {children}
    </div>
  )
}
