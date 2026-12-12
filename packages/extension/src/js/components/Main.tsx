import { isSafari } from 'libs/browserCapabilities'
import { browser, managerURLForOrigin } from 'libs'
import actions from 'libs/actions'
import {
  groupCreationFailureKey,
  type SavedGroupCreationFailure,
} from 'libs/groupCreation'
import log from 'libs/log'
import SafariStatus from 'safari/SafariStatus'
import React, { useEffect, lazy } from 'react'
import { observer } from 'mobx-react-lite'
import classNames from 'classnames'
import { useAppTheme } from 'libs/appTheme'
import WorkspaceMenu from './WorkspaceMenu'
import PaletteGroupEditor from './PaletteGroupEditor'
import GroupCreateDialog from './TabGroup/GroupCreateDialog'
import WinList from 'components/WinList'
import Shortcut from 'components/Shortcut'
import Toolbar from 'components/Toolbar'
import { useStore, useFontSize } from './hooks/useStore'
import DragLayer from './DragLayer'
import { useTextClasses } from './hooks/useTheme'
import DroppableTools from './DroppableTools'
import { isPopupMode } from 'libs/popupMode'
import PopupView from './PopupView'
import { getUiColorTokens } from 'libs/uiColorTokens'
import DeferredContent from './DeferredContent'
import { useTranslation } from './hooks/useTranslation'

const CommandPalette = lazy(() => import('./CommandPalette'))

const SettingsDialog = lazy(() => import('./Toolbar/SettingsDialog'))

export default observer(() => {
  const isPopup = isPopupMode()
  const { t } = useTranslation()
  const theme = useAppTheme()
  const {
    windowStore,
    shortcutStore,
    tabGroupStore,
    userStore,
    actionStore,
    dragStore,
    searchStore,
  } = useStore()
  const { litePopupMode } = userStore
  const liteMode = isPopup && litePopupMode
  // The preference applies only to the full-page view; popup results stay on.
  const showSearchResultMenu = isPopup || userStore.showSearchResultMenu
  const fontSize = useFontSize()
  const uiColors = getUiColorTokens(
    theme.mode === 'dark',
    userStore.uiPreset,
    userStore.increaseContrast,
  )
  useEffect(() => {
    tabGroupStore?.didMount?.()
    windowStore.didMount()
    shortcutStore.didMount()
    return () => {
      shortcutStore.willUnmount()
      tabGroupStore?.willUnmount?.()
      windowStore.willUnmount()
    }
  }, [])
  const windowsReady = !windowStore.initialLoading
  useEffect(() => {
    const session = browser.storage.session
    if (
      !isPopup ||
      !windowsReady ||
      isSafari ||
      'isDemoBrowser' in browser ||
      !session
    )
      return

    let mounted = true
    let unsubscribe: (() => void) | undefined
    void (async () => {
      const win = await browser.windows.getCurrent()
      if (!mounted) return
      const incognito = Boolean(win.incognito)
      const key = groupCreationFailureKey(incognito)
      const restore = (recovery?: SavedGroupCreationFailure) => {
        if (!mounted || !recovery) return
        if (
          actionStore.restoreToolbarGroupCreation(recovery, incognito) === false
        ) {
          void browser.runtime
            .sendMessage({
              action: actions.dismissGroupCreationFailure,
              id: recovery.id,
              incognito,
            })
            .catch((cause) =>
              log.warn('Could not discard an obsolete group draft', cause),
            )
        }
      }
      let changed = false
      const onChanged = (
        changes: Record<string, chrome.storage.StorageChange>,
      ) => {
        const change = changes[key]
        if (!mounted || !change) return
        changed = true
        if (change.newValue) restore(change.newValue)
        else if (change.oldValue)
          actionStore.clearRestoredToolbarGroupCreation(change.oldValue.id)
      }
      session.onChanged.addListener(onChanged)
      unsubscribe = () => session.onChanged.removeListener(onChanged)
      const initial = (await session.get(key))[key]
      if (!changed) restore(initial)
    })().catch((cause) =>
      log.warn('Could not restore the toolbar group creation error', cause),
    )

    return () => {
      mounted = false
      unsubscribe?.()
    }
  }, [actionStore, isPopup, windowsReady])
  useEffect(() => {
    document.getElementsByTagName('html')[0].style.fontSize = `${fontSize}px`
  }, [fontSize])
  useEffect(() => {
    if (liteMode || !userStore.loaded || windowStore.initialLoading) return
    const url = new URL(window.location.href)
    const panel = url.searchParams.get('panel')
    if (panel !== 'settings' && panel !== 'shortcuts') return
    url.searchParams.delete('panel')
    window.history.replaceState(null, '', url.href)
    if (panel === 'settings') userStore.openDialog()
    else shortcutStore.openDialog()
  }, [
    liteMode,
    userStore.loaded,
    windowStore.initialLoading,
    userStore,
    shortcutStore,
  ])
  return (
    <main
      tabIndex={isSafari ? -1 : undefined}
      onContextMenu={(event) => {
        const target = event.target as Element
        if (
          liteMode ||
          !(target instanceof Element) ||
          target.closest(
            'button, a, input, textarea, select, [contenteditable], [role="dialog"], [role="menu"], [data-testid^="tab-row-"], [data-testid^="search-tab-row-"], [data-testid^="tab-group-row-"]',
          ) ||
          dragStore.dragging
        )
          return
        event.preventDefault()
        event.stopPropagation()
        actionStore.openMenu({
          key: 'workspace',
          element: event.currentTarget,
          position: { top: event.clientY, left: event.clientX },
        })
      }}
      className={classNames(
        'flex flex-col h-screen overflow-hidden',
        useTextClasses(),
      )}
      data-increase-contrast={userStore.increaseContrast ? 'true' : 'false'}
      style={{
        paddingBottom: liteMode ? 0 : 44,
        backgroundColor: uiColors.appCanvasSurface,
        color: theme.palette.text.primary,
      }}
    >
      {isSafari && <SafariStatus />}
      {liteMode ? (
        <PopupView />
      ) : (
        <>
          <div className="shrink-0">
            {!isPopup &&
              searchStore.searchContext === 'unclassified' &&
              userStore.loaded &&
              userStore.preserveSearch && (
                <div className="flex shrink-0 flex-wrap items-baseline gap-x-2 px-3 pb-1 pt-4 text-sm">
                  <span role="status">
                    {t('Saved searches are off in this view.')}
                  </span>
                  <a
                    className="font-semibold underline"
                    href={managerURLForOrigin(false)}
                  >
                    {t('Reopen with saved searches')}
                  </a>
                </div>
              )}
            <DroppableTools showSearchResultMenu={showSearchResultMenu} />
          </div>
          <WinList />
          <Toolbar />
          <DragLayer />
        </>
      )}
      {!liteMode && <WorkspaceMenu />}
      <PaletteGroupEditor />
      <Shortcut />
      <DeferredContent open={actionStore.paletteOpen}>
        <CommandPalette />
      </DeferredContent>
      {actionStore.groupCreation && (
        <GroupCreateDialog
          {...actionStore.groupCreation}
          destinations={actionStore.groupCreationDestinations}
        />
      )}
      <DeferredContent open={userStore.dialogOpen}>
        <SettingsDialog />
      </DeferredContent>
    </main>
  )
})
