import React, { useEffect, useId, useState } from 'react'
import { observer } from 'mobx-react-lite'
import Dialog, { DialogTitle, DialogContent } from 'components/ui/Dialog'
import { useStore } from 'components/hooks/useStore'
import { useAppTheme } from 'libs/appTheme'
import CloseButton from 'components/CloseButton'
import useReduceMotion from 'libs/useReduceMotion'
import { defaultTransitionDuration } from 'libs/transition'
import Help from './Help'
import { normalizeSearchText } from 'libs/searchMatching'
import { t } from 'libs/translation'

export default observer(() => {
  const theme = useAppTheme()
  const [search, setSearch] = useState('')
  const headingId = useId()
  const [fullScreen, setFullScreen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 600,
  )
  const { shortcutStore } = useStore()
  const { dialogOpen, closeDialog } = shortcutStore
  const reduceMotion = useReduceMotion()

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const updateFullScreen = () => {
      setFullScreen(window.innerWidth < 600)
    }

    updateFullScreen()
    window.addEventListener('resize', updateFullScreen)

    return () => {
      window.removeEventListener('resize', updateFullScreen)
    }
  }, [])

  return (
    <Dialog
      open={dialogOpen}
      aria-labelledby={headingId}
      disableRestoreFocus
      transitionDuration={reduceMotion ? 1 : defaultTransitionDuration}
      onClose={closeDialog}
      fullWidth
      maxWidth="lg"
      fullScreen={fullScreen}
      style={{
        backgroundColor: theme.palette.background.paper,
        color: theme.palette.text.primary,
      }}
    >
      <DialogTitle style={{ flexShrink: 0 }}>
        <div className="flex items-end flex-wrap gap-x-6 gap-y-3 pr-8">
          <h2 id={headingId}>{t('Keyboard Shortcuts')}</h2>
          <div className="flex-1" style={{ minWidth: 160 }}>
            <input
              type="search"
              aria-label={t('Search shortcuts')}
              placeholder={t('Search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: '100%',
                border: 'none',
                borderBottom: '1px solid',
                borderColor: theme.palette.divider,
                background: 'transparent',
                color: 'inherit',
                fontSize: '1rem',
                padding: '4px 0',
                outline: 'none',
              }}
            />
          </div>
          <div className="absolute top-0 right-0 p-2">
            <CloseButton onClick={closeDialog} aria-label={t('Close')} />
          </div>
        </div>
      </DialogTitle>
      <DialogContent style={{ minHeight: 0 }}>
        <Help search={normalizeSearchText(search.normalize('NFKC').trim())} />
      </DialogContent>
    </Dialog>
  )
})
