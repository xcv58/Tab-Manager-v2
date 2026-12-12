import { isSafari, isSupportedCommand } from 'libs/browserCapabilities'
import { makeAutoObservable, observable, reaction, runInAction } from 'mobx'
import type Store from 'stores'
import type Focusable from './Focusable'
import Tab from './Tab'
import {
  browser,
  openFullTabManager,
  openInNewTab,
  openOrTogglePopup,
} from 'libs'
import { isLitePopupMode } from 'libs/litePopup'
import type { TabFileFormat } from 'libs/tabExport'
import { getTabSelectionLabel } from 'libs/tabSelectionLabel'
import {
  getNewWindowMoveHint,
  getTabMoveDestinationHint,
} from 'libs/tabMovePlan'
import { restoreDialogFocusTarget } from 'libs/dialogFocus'
import TabGroupRow from './TabGroupRow'
import { getWindowLabel } from 'libs/windowLabel'
import type { SavedGroupCreationFailure, TabLocation } from 'libs/groupCreation'
import { getMountedTabDetailsSurface } from 'libs/tabTooltip'
import { TOOLBAR_FOCUS_SHORTCUT_LABEL } from 'libs/toolbarFocusShortcut'
import { englishTranslation, getTranslation, t } from 'libs/translation'

export type ActionMenuAnchor = {
  key: string
  element: HTMLElement
  position?: { top: number; left: number }
  searchTab?: Tab
  keepAfterSearchRename?: boolean
  searchFocusTarget?: HTMLElement
}

export type PaletteIconName =
  | 'search'
  | 'tab'
  | 'details'
  | 'close-others'
  | 'close-window'
  | 'edit'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'invert'
  | 'reload'
  | 'copy'
  | 'url'
  | 'title'
  | 'title-url'
  | 'csv'
  | 'tsv'
  | 'json'
  | 'markdown'
  | 'export'
  | 'move'
  | 'new-window'
  | 'window'
  | 'group'
  | 'pin'
  | 'unpin'
  | 'close'
  | 'ungroup'
  | 'expand'
  | 'collapse'
  | 'sort'
  | 'select'
  | 'deselect'
  | 'clean-duplicates'
  | 'cluster'
  | 'sync'
  | 'settings'
  | 'keyboard'
  | 'theme'

export type PaletteCommand = {
  id: string
  icon: PaletteIconName
  label: string
  selectionLabel?: string
  menuLabel?: string
  section: string
  detail?: string
  groupColor?: string
  aliases?: string
  shortcut?: string
  disabledReason?: string
  danger?: boolean
  afterClose?: boolean
  keepOpen?: boolean
  moveTarget?: PaletteMoveTarget
  run: () => void | Promise<unknown>
}

type PaletteMoveTarget =
  | { kind: 'window'; id: number; edge: 'beginning' | 'end' }
  | { kind: 'group'; id: number }
  | { kind: 'tab'; id: number; before: boolean }

class PaletteMoveError extends Error {}

const commandsWithoutWindowSnapshot = new Set([
  'sync',
  'search',
  'settings',
  'settings-full',
  'help',
  'help-full',
  'theme',
  'focus-toolbar',
  'open-app-tab',
  'open-full-mode',
  'clear-selection',
])

const spreadsheetLabel = 'spreadsheets (TSV)'
const spreadsheetAliases = 'tab separated values excel sheets table'

const copyFormats: Array<{
  format: TabFileFormat
  icon: PaletteIconName
  label: string
  detail: string
  aliases: string
}> = [
  {
    format: 'csv',
    icon: 'csv',
    label: 'CSV',
    detail: 'Table with titles, URLs, windows, groups and pinned state',
    aliases: 'comma separated values table',
  },
  {
    format: 'tsv',
    icon: 'tsv',
    label: spreadsheetLabel,
    detail: 'Tab-separated table for spreadsheet columns',
    aliases: spreadsheetAliases,
  },
  {
    format: 'json',
    icon: 'json',
    label: 'JSON',
    detail: 'Structured windows, tabs and group metadata',
    aliases: 'structured data script',
  },
  {
    format: 'markdown',
    icon: 'markdown',
    label: 'Markdown links',
    detail: 'A readable list of titled links for notes',
    aliases: 'md notes links',
  },
]

/** App-local overlays. These shortcuts never enter the browser manifest. */
export default class ActionStore {
  store: Store
  menu: ActionMenuAnchor | null = null
  menuAnchors = new Map<string, ActionMenuAnchor>()
  paletteOpen = false
  selectionPaletteOpen = false
  toolbarFocusRequest = 0
  toolbarFocusTarget: HTMLElement | null = null
  query = ''
  choosingDestination = false
  formatAction: 'copy' | 'export' | null = null
  feedback = ''
  busy = false
  error = ''
  failedMove: { target: PaletteMoveTarget; tabIds: number[] } | null = null
  failedSync: PaletteCommand | null = null
  groupEditorId: number | null = null
  groupEditorCommitRef = { current: null as (() => void) | null }
  groupEditorSearchAnchor: HTMLElement | null = null
  groupCreation: {
    tabs: TabLocation[]
    windowId: number
    chooseDestination: boolean
    incognito: boolean
    recovery?: SavedGroupCreationFailure
    fromSelectionPalette: boolean
    caller: HTMLElement | null
    searchResultKey: string | undefined
    busy: boolean
  } | null = null
  destinationEdge: 'beginning' | 'end' = 'end'
  paletteFocusTarget: HTMLElement | null = null
  paletteToolbarFocusTarget = false
  paletteSearchFocusTarget: { rowId: string; detailsAnchor: boolean } | null =
    null
  paletteDetailsTarget: { tabId: number; surface: 'search' | 'list' } | null =
    null

  constructor(store: Store) {
    this.store = store
    makeAutoObservable(this, {
      store: false,
      menu: observable.ref,
      menuAnchors: observable.shallow,
      paletteFocusTarget: false,
      toolbarFocusTarget: false,
      paletteSearchFocusTarget: false,
      failedMove: observable.ref,
      failedSync: observable.ref,
      // Preserve one plain snapshot while the dialog submits or retries.
      groupCreation: observable.ref,
      groupEditorSearchAnchor: observable.ref,
      groupEditorCommitRef: false,
    })
    reaction(
      () => !!this.failedMove && !this.busy && !this.failedMoveMatchesSelection,
      (stale) => {
        // This panel is nonmodal: a new selection starts a new action rather
        // than letting Retry silently restore an earlier set of tabs.
        if (stale) this.back()
      },
    )
  }

  get liteMode() {
    return isLitePopupMode(this.store.userStore.litePopupMode)
  }

  openFullView = (panel?: 'settings' | 'shortcuts') => openFullTabManager(panel)

  getLiteCommands = (
    tab = this.store.focusStore.focusedTab,
    { t } = getTranslation(),
  ): PaletteCommand[] => {
    const commands: PaletteCommand[] = [
      {
        id: 'search',
        icon: 'search',
        label: t('Search tabs'),
        section: 'Application',
        afterClose: true,
        run: this.store.searchStore.focus,
      },
      {
        id: 'open-full-mode',
        icon: 'window',
        label: t('Open full Tab Manager'),
        detail: isSafari
          ? t('See all available windows and manage selected tabs')
          : t('Organize, group, move and export tabs in full view'),
        aliases: isSafari
          ? t('full view windows tabs settings export')
          : t(
              'organize group move sort bulk export csv tsv json markdown selection',
            ),
        section: 'Application',
        run: () => this.openFullView(),
      },
      {
        id: 'settings-full',
        icon: 'settings',
        label: t('Settings in full view'),
        section: 'Application',
        run: () => this.openFullView('settings'),
      },
      {
        id: 'help-full',
        icon: 'keyboard',
        label: t('Keyboard shortcuts in full view'),
        section: 'Application',
        run: () => this.openFullView('shortcuts'),
      },
      {
        id: 'theme',
        icon: 'theme',
        label: t('Cycle theme'),
        section: 'Application',
        aliases: t('theme system dark light appearance'),
        run: this.store.userStore.selectNextTheme,
      },
    ]
    if (!tab || this.store.windowStore?.hasStaleWindowSnapshot) return commands
    const surface = getMountedTabDetailsSurface(tab.id, 'search')
    return [
      {
        id: 'activate-tab',
        icon: 'tab',
        label: t('Go to this tab'),
        section: 'This tab',
        afterClose: true,
        run: () => tab.activate(),
      },
      {
        id: 'reload-tab',
        icon: 'reload',
        label: t('Reload this tab'),
        section: 'This tab',
        run: tab.reload,
      },
      {
        id: 'pin-tab',
        icon: tab.pinned ? 'unpin' : 'pin',
        label: tab.pinned ? t('Unpin this tab') : t('Pin this tab'),
        section: 'This tab',
        run: tab.togglePin,
      },
      {
        id: 'copy-tab',
        icon: 'url',
        label: t('Copy this tab’s URL'),
        section: 'This tab',
        run: () => this.copyTabUrl(tab),
      },
      {
        id: 'copy-title-tab',
        icon: 'title',
        label: t('Copy this tab’s title'),
        section: 'This tab',
        run: () => this.copyTabTitle(tab),
      },
      {
        id: 'copy-title-url-tab',
        icon: 'title-url',
        label: t('Copy this tab’s title and URL'),
        section: 'This tab',
        run: () => this.copyTabTitleAndUrl(tab),
      },
      {
        id: 'tab-details',
        icon: 'details',
        label: t('Show this tab’s title and URL'),
        section: 'This tab',
        afterClose: true,
        disabledReason: !this.store.userStore.showTabTooltip
          ? t('Enable tab tooltips in Settings first')
          : !surface
            ? t('Find this tab in search first')
            : undefined,
        run: () => {
          if (surface) this.store.hoverStore.openTooltip(tab.id, true, surface)
        },
      },
      {
        id: 'close-tab',
        icon: 'close',
        label: t('Close this tab'),
        section: 'This tab',
        danger: true,
        run: tab.remove,
      },
      ...commands,
    ]
  }

  setDestinationEdge = (edge: 'beginning' | 'end') => {
    this.destinationEdge = edge
  }
  editGroup = (id: number, searchAnchor: HTMLElement | null = null) => {
    if (searchAnchor) {
      this.commitAndCloseGroupEditor()
      this.closeMenu()
    }
    this.groupEditorSearchAnchor = searchAnchor
    this.groupEditorId = id
  }
  closeGroupEditor = () => {
    this.groupEditorId = null
    this.groupEditorSearchAnchor = null
  }
  commitAndCloseGroupEditor = () => {
    if (this.groupEditorId == null) return
    this.groupEditorCommitRef.current?.()
    this.closeGroupEditor()
  }

  finishSearchResultInteraction = (restoreSearchFocus = false) => {
    if (this.menu?.searchTab) this.closeMenu()
    const searchAnchor = this.groupEditorSearchAnchor
    if (!searchAnchor) return
    this.commitAndCloseGroupEditor()
    if (restoreSearchFocus) searchAnchor.focus({ preventScroll: true })
  }

  private getGroupDestinations = (incognito: boolean) =>
    this.store.windowStore.windows.filter(
      (win) =>
        win.type === 'normal' &&
        !getTabMoveDestinationHint(win, [{ incognito }]),
    )

  private getGroupCreationDisabledReason = (tabs: Tab[]) => {
    if (!this.store.tabGroupStore?.canMutateGroups?.())
      return t('Tab groups are unavailable in this browser')
    if (tabs.length < 2 || tabs.some((tab) => typeof tab.windowId !== 'number'))
      return t('Select at least two tabs')
    if (tabs.every((tab) => tab.windowId === tabs[0].windowId)) return

    const hint = getTabMoveDestinationHint(
      { incognito: tabs[0].incognito },
      tabs,
    )
    if (hint) return t(hint)
    if (!this.getGroupDestinations(Boolean(tabs[0].incognito)).length)
      return t('That destination is no longer available.')
  }

  private describeGroupDestinations = (
    tabs: TabLocation[],
    incognito: boolean,
  ) => {
    const windowCounts = new Map<number, number>()
    for (const tab of tabs)
      windowCounts.set(tab.windowId, (windowCounts.get(tab.windowId) ?? 0) + 1)
    const countInWindow = (id: number) => windowCounts.get(id) ?? 0
    const destinations = this.getGroupDestinations(incognito).map(
      (win, index) => ({
        id: win.id,
        label: getWindowLabel(win),
        number: index + 1,
      }),
    )
    return destinations
      .sort((a, b) => countInWindow(b.id) - countInWindow(a.id))
      .map(({ id, label, number }) => {
        const identifier = t('Window {number}', { number })
        return {
          id,
          label: `${identifier} · ${label}`,
          identifier,
        }
      })
  }

  get groupCreationDestinations() {
    const draft = this.groupCreation
    if (draft?.chooseDestination)
      return this.describeGroupDestinations(draft.tabs, draft.incognito)
  }

  updateGroupCreationTabs = (tabs: TabLocation[]) => {
    const draft = this.groupCreation
    if (!draft) return
    const needsDestination =
      !draft.chooseDestination &&
      tabs.some((tab) => tab.windowId !== draft.windowId)
    this.groupCreation = {
      ...draft,
      tabs,
      chooseDestination: draft.chooseDestination || needsDestination,
    }
    if (needsDestination) return this.groupCreationDestinations?.[0]?.id
  }

  openGroupCreation = () => {
    const { tabStore } = this.store
    const tabs = tabStore.sources
    if (this.groupCreation || this.getGroupCreationDisabledReason(tabs)) return

    const incognito = Boolean(tabs[0].incognito)
    const chooseDestination = tabs.some(
      (tab) => tab.windowId !== tabs[0].windowId,
    )
    const destinations = chooseDestination
      ? this.describeGroupDestinations(tabs, incognito)
      : undefined

    const active = document.activeElement
    const caller =
      this.menu?.element || (active instanceof HTMLElement ? active : null)
    const searchResult = caller?.closest<HTMLElement>(
      '.toolbar-search [role="option"][data-result-key]',
    )
    this.groupCreation = {
      tabs: tabs.map(({ id, windowId }) => ({ id, windowId })),
      windowId: destinations?.[0]?.id ?? tabs[0].windowId,
      chooseDestination,
      incognito,
      fromSelectionPalette: !!caller?.closest('[data-selection-palette]'),
      caller,
      searchResultKey: searchResult?.dataset.resultKey,
      busy: false,
    }
    this.closeMenu()
    this.closeGroupEditor()
    this.store.hoverStore.hideTooltip()
  }

  restoreToolbarGroupCreation = (
    recovery: SavedGroupCreationFailure,
    toolbarIncognito: boolean,
  ) => {
    if (this.groupCreation) return
    const { tabStore, windowStore } = this.store
    const { draft } = recovery.failure
    const incognito = recovery.tabsIncognito ?? toolbarIncognito
    if (
      toolbarIncognito &&
      !incognito &&
      !windowStore.windows.some(
        (win) => win.id === recovery.privateToolbarWindowId && win.incognito,
      )
    )
      return false

    const ids = new Set(draft.tabs.map((tab) => tab.id))
    const tabs = windowStore.windows
      .flatMap((win) => win.tabs)
      .filter((tab) => ids.has(tab.id) && Boolean(tab.incognito) === incognito)
    if (!tabs.length) return false
    tabStore.selectAll(tabs)
    const chooseDestination =
      draft.chooseDestination ||
      draft.pendingMove != null ||
      draft.tabs.some((tab) => tab.windowId !== draft.windowId)
    this.closeMenu()
    this.closeGroupEditor()
    this.groupCreation = {
      tabs: draft.tabs,
      chooseDestination,
      windowId: draft.windowId,
      incognito,
      recovery,
      caller: null,
      busy: false,
      fromSelectionPalette: false,
      searchResultKey: undefined,
    }
  }

  setGroupCreationBusy = (busy: boolean) => {
    if (this.groupCreation) this.groupCreation = { ...this.groupCreation, busy }
  }

  clearRestoredToolbarGroupCreation = (id: string) => {
    const draft = this.groupCreation
    if (draft?.recovery?.id === id && !draft.busy)
      this.closeGroupCreation(false)
  }

  closeGroupCreation = (created: boolean, restoreFocus = true) => {
    const draft = this.groupCreation
    this.groupCreation = null
    if (!draft) return
    const { tabStore, focusStore, searchStore } = this.store
    if (created) {
      tabStore.unselectAll(draft.tabs)
      if (!this.selectionPaletteOpen || !tabStore.selection.size) {
        const paletteRestoresFocus =
          this.paletteOpen || draft.fromSelectionPalette
        this.closePalette(restoreFocus, draft.fromSelectionPalette)
        if (paletteRestoresFocus) return
      }
    }
    if (!restoreFocus || this.paletteOpen) return

    const { caller, searchResultKey } = draft
    restoreDialogFocusTarget(() => {
      if (
        this.groupCreation ||
        this.paletteOpen ||
        this.store.userStore.dialogOpen ||
        this.store.shortcutStore.dialogOpen
      )
        return null
      if (searchResultKey) {
        const result = document.querySelector<HTMLElement>(
          `.toolbar-search [role="option"][data-result-key="${CSS.escape(searchResultKey)}"]:not([aria-disabled="true"])`,
        )
        if (result?.contains(caller)) return caller
        return result || searchStore.getSearchInputEl()
      }
      if (
        caller?.isConnected &&
        !caller.hasAttribute('disabled') &&
        (caller.tabIndex >= 0 || caller.hasAttribute('tabindex'))
      )
        return caller
      return (
        focusStore.focusedItem?.nodeRef?.current ||
        searchStore.getSearchInputEl()
      )
    })
  }

  openMenu = (anchor: ActionMenuAnchor, target?: Focusable) => {
    if (this.store.dragStore.dragging || this.busy || this.groupCreation) return
    const searchTab =
      anchor.key.startsWith('search-tab-') && target instanceof Tab
        ? target
        : undefined
    const searchEditorAnchor = this.groupEditorSearchAnchor
    let menu = anchor
    if (searchTab) {
      menu = {
        ...anchor,
        searchTab,
        keepAfterSearchRename: Boolean(searchEditorAnchor),
      }
    } else if (anchor.key === 'workspace' && searchEditorAnchor) {
      menu = { ...anchor, searchFocusTarget: searchEditorAnchor }
    }
    this.closePalette(false)
    if (searchEditorAnchor) {
      this.commitAndCloseGroupEditor()
    } else {
      this.closeGroupEditor()
    }
    this.closeMenu()
    this.store.hoverStore.hideTooltip()
    if (target) {
      this.store.focusStore.focus(target, {
        origin: 'mouse',
        surface: searchTab ? 'search' : 'list',
        reveal: false,
        moveDomFocus: false,
      })
    }
    this.menu = menu
    this.menuAnchors.set(menu.key, menu)
  }

  closeMenu = () => {
    if (this.menu) this.menuAnchors.delete(this.menu.key)
    this.menu = null
  }

  focusToolbar = () => {
    if (
      this.liteMode ||
      this.busy ||
      this.paletteOpen ||
      this.store.dragStore.dragging ||
      this.store.userStore.dialogOpen ||
      this.store.shortcutStore.dialogOpen
    )
      return
    const target = document.activeElement
    if (target instanceof HTMLElement && !target.closest('.toolbar'))
      this.toolbarFocusTarget = target
    // Settle the workspace search's blur/focus reactions before focusing the
    // dock. Otherwise they can take focus back to the previously focused tab.
    this.store.searchStore.blur()
    this.closeMenu()
    this.store.hoverStore.hideTooltip()
    this.store.userStore.showToolbar()
    if (this.store.tabStore.selection.size) this.openSelectionPalette()
    this.toolbarFocusRequest += 1
  }

  openSelectionPalette = () => {
    if (
      this.selectionPaletteOpen ||
      this.paletteOpen ||
      this.busy ||
      this.liteMode ||
      !this.store.tabStore.selection.size
    )
      return
    this.closeMenu()
    this.back()
    this.selectionPaletteOpen = true
  }

  closeSelectionPalette = () => {
    if (this.busy || !this.selectionPaletteOpen) return
    this.selectionPaletteOpen = false
    this.back()
  }

  openPalette = (query = '') => {
    if (
      this.busy ||
      this.store.dragStore.dragging ||
      this.store.userStore.dialogOpen ||
      this.store.shortcutStore.dialogOpen
    )
      return
    this.closeSelectionPalette()
    if (!this.paletteOpen) {
      const tabId = this.store.focusStore.focusedTab?.id
      const surface =
        tabId != null ? getMountedTabDetailsSurface(tabId) : undefined
      // Remember the caller's visible details surface across overlay actions.
      this.paletteDetailsTarget = surface ? { tabId, surface } : null
      this.paletteFocusTarget =
        this.menu?.element ||
        this.groupEditorSearchAnchor ||
        (document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null)
      this.paletteToolbarFocusTarget =
        !!this.paletteFocusTarget?.closest('.toolbar')
      const searchRow = this.paletteFocusTarget?.closest<HTMLElement>(
        '[data-testid^="search-tab-row-"]',
      )
      this.paletteSearchFocusTarget = searchRow
        ? {
            rowId: searchRow.dataset.testid!,
            detailsAnchor:
              this.paletteFocusTarget?.matches(
                'button[aria-haspopup="dialog"]',
              ) || false,
          }
        : null
    }
    this.closeMenu()
    this.commitAndCloseGroupEditor()
    this.store.hoverStore.hideTooltip()
    this.query = query
    this.choosingDestination = false
    this.destinationEdge = 'end'
    this.formatAction = null
    this.feedback = ''
    this.error = ''
    this.failedMove = null
    this.failedSync = null
    this.paletteOpen = true
  }

  closePalette = (restoreFocus = true, fromSelectionDialog = false) => {
    if (this.busy) return
    const fromSelection =
      fromSelectionDialog ||
      (this.selectionPaletteOpen &&
        document.activeElement instanceof HTMLElement &&
        !!document.activeElement.closest('[data-selection-palette]'))
    this.closeSelectionPalette()
    const wasOpen = this.paletteOpen
    this.paletteOpen = false
    this.choosingDestination = false
    this.formatAction = null
    this.failedMove = null
    this.failedSync = null
    this.error = ''
    if (
      (wasOpen || fromSelection) &&
      restoreFocus &&
      !this.store.userStore.dialogOpen &&
      !this.store.shortcutStore.dialogOpen
    ) {
      const target = wasOpen ? this.paletteFocusTarget : null
      const searchTarget = wasOpen ? this.paletteSearchFocusTarget : null
      const toolbarTarget = fromSelection || this.paletteToolbarFocusTarget
      // Resolve after React removes the background's inert state. Use a search
      // replacement if browser updates removed the original row in the meantime.
      // Inline afterClose actions also need a stable caller before a new dialog
      // captures focus; their search field is removed when the panel collapses.
      restoreDialogFocusTarget(() => {
        if (
          this.paletteOpen ||
          this.store.userStore.dialogOpen ||
          this.store.shortcutStore.dialogOpen
        )
          return null
        if (target?.isConnected) return target
        if (toolbarTarget)
          return (
            document.querySelector<HTMLElement>(
              '[data-selection-palette-handle]',
            ) ||
            document.querySelector<HTMLElement>(
              '[data-toolbar-base] button:not(:disabled), [data-toolbar-base] input:not(:disabled)',
            ) ||
            this.store.searchStore.getSearchInputEl()
          )
        if (searchTarget) {
          const row = document.querySelector<HTMLElement>(
            `[data-testid="${searchTarget.rowId}"]`,
          )
          return (
            (searchTarget.detailsAnchor
              ? row?.querySelector<HTMLElement>(
                  'button[aria-haspopup="dialog"]',
                )
              : row) ||
            this.store.searchStore.searchEl?.current ||
            null
          )
        }
        return this.store.focusStore.focusedItem?.nodeRef?.current || null
      })
    }
  }

  setQuery = (query: string) => {
    this.query = query
    this.feedback = ''
  }

  back = () => {
    if (this.busy) return
    this.choosingDestination = false
    this.formatAction = null
    this.feedback = ''
    this.query = ''
    this.error = ''
    this.failedMove = null
    this.failedSync = null
  }

  get moveDestinationAvailable() {
    const target = this.failedMove?.target
    if (!target) return false
    if (target.kind === 'group')
      return !!this.store.tabGroupStore.getTabGroup(target.id)
    if (target.kind === 'window')
      return this.store.windowStore.windows.some((win) => win.id === target.id)
    const tab = this.store.windowStore.tabs.find(
      (tab) => tab.id === target.id && !tab.removing,
    )
    return !!tab && !this.store.dragStore.getRelativeTabMoveHint(tab)
  }

  get failedMoveMatchesSelection() {
    const failed = this.failedMove
    const selection = this.store.tabStore.selection
    return (
      !!failed &&
      selection.size === failed.tabIds.length &&
      failed.tabIds.every((id) => selection.has(id))
    )
  }

  runMove = async (target: PaletteMoveTarget) => {
    const { windowStore, tabGroupStore, dragStore } = this.store
    if (
      (target.kind === 'window' &&
        !windowStore.windows.some((win) => win.id === target.id)) ||
      (target.kind === 'group' && !tabGroupStore.getTabGroup(target.id))
    )
      throw new PaletteMoveError('That destination is no longer available.')
    const tab =
      target.kind === 'tab'
        ? windowStore.tabs.find((tab) => tab.id === target.id && !tab.removing)
        : null
    if (target.kind === 'tab' && !tab)
      throw new PaletteMoveError('That destination is no longer available.')
    const hint =
      target.kind === 'window'
        ? await dragStore.moveSelectedTabsToWindowEdge(target.id, target.edge)
        : target.kind === 'group'
          ? await dragStore.moveSelectedTabsToGroup(target.id)
          : await dragStore.moveSelectedTabsRelativeToTab(tab, target.before)
    if (hint)
      throw new PaletteMoveError(
        hint === 'Could not move tabs. Please try again.'
          ? 'Couldn’t move these tabs.'
          : hint,
      )
  }

  retryMove = async () => {
    const failed = this.failedMove
    if (!failed || this.busy) return
    this.busy = true
    try {
      await this.store.windowStore.syncAllWindows()
      runInAction(() => {
        this.busy = false
        if (!this.failedMoveMatchesSelection) this.back()
      })
      if (this.failedMove !== failed) return
      if (!this.moveDestinationAvailable) {
        runInAction(() => {
          this.error = 'That destination is no longer available.'
        })
        return
      }
      await this.execute({
        id: 'retry-move',
        icon: 'move',
        label: t('Retry move'),
        section: 'Selected tabs',
        moveTarget: failed.target,
        run: () => this.runMove(failed.target),
      })
    } catch {
      runInAction(() => {
        this.busy = false
        this.error = 'Couldn’t refresh your tabs. Please try again.'
      })
    }
  }

  chooseAnotherMoveDestination = () => {
    if (this.busy) return
    this.failedMove = null
    this.error = ''
    this.choosingDestination = true
    this.formatAction = null
    this.query = ''
  }

  moveToTab = (tab: Tab, before: boolean) => {
    const target: PaletteMoveTarget = { kind: 'tab', id: tab.id, before }
    this.openPalette()
    return this.execute({
      id: before ? 'move-before' : 'move-after',
      icon: before ? 'up' : 'down',
      label: before ? t('Move before this tab') : t('Move after this tab'),
      section: 'Focused tab',
      moveTarget: target,
      run: () => this.runMove(target),
    })
  }

  showFeedback = (message: string) => {
    if ((this.paletteOpen || this.selectionPaletteOpen) && this.formatAction)
      this.feedback = message
    else this.store.shortcutStore.showMoveHint(message)
  }

  copyTabUrl = (tab: Tab) => this.store.copyTabs([tab], 'url')

  copyTabTitle = (tab: Tab) => this.store.copyTabs([tab], 'title')

  copyTabTitleAndUrl = (tab: Tab) => this.store.copyTabs([tab], 'title-url')

  chooseFormat = (action: 'copy' | 'export') => {
    this.formatAction = action
    this.choosingDestination = false
    this.query = ''
    this.feedback = ''
  }

  moveTabToNewWindow = (tab: Tab) =>
    this.store.windowStore.createNewWindow([tab])

  canUseCommand = (id: string) =>
    !this.store.windowStore?.hasStaleWindowSnapshot ||
    commandsWithoutWindowSnapshot.has(id)

  retrySync = () => {
    if (this.failedSync) void this.execute(this.failedSync)
  }

  execute = async (command: PaletteCommand) => {
    if (
      this.busy ||
      command.disabledReason ||
      !isSupportedCommand(command.id) ||
      !this.canUseCommand(command.id)
    )
      return
    this.error = ''
    this.feedback = ''
    this.busy = true
    const tabIds = Array.from(this.store.tabStore.selection.keys()) as number[]
    this.failedMove = null
    this.failedSync = null
    try {
      if (command.afterClose) {
        this.busy = false
        this.closePalette()
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        )
        if (!this.canUseCommand(command.id)) return
      }
      await command.run()
      runInAction(() => {
        this.busy = false
        if (!command.keepOpen) {
          if (this.selectionPaletteOpen) {
            if (!this.store.tabStore.selection.size)
              this.closeSelectionPalette()
            else if (this.choosingDestination || this.formatAction) this.back()
          } else this.closePalette()
        }
      })
    } catch (error) {
      runInAction(() => {
        this.busy = false
        if (
          command.id === 'sync' &&
          this.paletteOpen &&
          this.store.windowStore?.windowLoadState === 'failed'
        ) {
          this.failedSync = command
          this.error = 'Couldn’t refresh your tabs.'
          return
        }
        this.error =
          error instanceof PaletteMoveError
            ? error.message
            : 'Could not complete this action. Please try again.'
        if (command.moveTarget)
          this.failedMove = { target: command.moveTarget, tabIds }
        if (!this.paletteOpen && !this.selectionPaletteOpen)
          this.store.shortcutStore.showMoveHint(this.error)
      })
    }
  }

  getCommands = (
    options: { includeSteps?: boolean; selectionOnly?: boolean } = {},
    translation = getTranslation(),
  ) =>
    this.getUnfilteredCommands(options, translation).filter(
      (command) =>
        isSupportedCommand(command.id) && this.canUseCommand(command.id),
    )

  get commands(): PaletteCommand[] {
    return this.getCommands()
  }

  get selectionCommands(): PaletteCommand[] {
    return this.getCommands({ selectionOnly: true })
  }

  get englishCommandsById() {
    return new Map(
      this.getCommands({}, englishTranslation).map((command) => [
        command.id,
        command,
      ]),
    )
  }

  get englishSelectionCommandsById() {
    return new Map(
      this.getCommands({ selectionOnly: true }, englishTranslation).map(
        (command) => [command.id, command],
      ),
    )
  }

  get selectionControls(): PaletteCommand[] {
    return this.getSelectionControls()
  }

  getSelectionControls({ t } = getTranslation()): PaletteCommand[] {
    const { tabStore, searchStore } = this.store
    return [
      {
        id: 'clear-selection',
        icon: 'deselect',
        label: t('Clear selection'),
        section: 'Selection',
        aliases: t('deselect unselect none'),
        disabledReason: !tabStore.selection.size
          ? t('Select tabs first')
          : undefined,
        run: tabStore.unselectAll,
      },
      {
        id: 'invert-selection',
        icon: 'invert',
        label: searchStore.queryActive
          ? t('Invert selection of matching tabs')
          : t('Invert selection'),
        section: 'Selection',
        shortcut: 'Ctrl U',
        disabledReason: !searchStore.matchedTabs.length
          ? t('No tabs to select')
          : undefined,
        run: searchStore.invertSelect,
      },
    ]
  }

  getUnfilteredCommands(
    { selectionOnly = false, includeSteps = true } = {},
    translation = getTranslation(),
  ): PaletteCommand[] {
    const { t, plural } = translation
    if (this.liteMode) return this.getLiteCommands(undefined, translation)
    const {
      tabStore,
      focusStore,
      windowStore,
      dragStore,
      arrangeStore,
      searchStore,
      userStore,
      shortcutStore,
      tabGroupStore,
    } = this.store
    const count = tabStore.selection.size
    const selectedScope = plural(count, {
      one: '{count} selected tab',
      other: '{count} selected tabs',
    })
    const copySources =
      selectionOnly && !count
        ? []
        : count
          ? tabStore.sources
          : this.store._getFocusedOrSelectedTab?.() ||
            (focusStore.focusedTab ? [focusStore.focusedTab] : [])
    const copyScope = count
      ? selectedScope
      : focusStore.focusedTab
        ? t('this tab')
        : focusStore.focusedItem instanceof TabGroupRow
          ? t('this group')
          : focusStore.focusedWindow
            ? t('this window')
            : t('selected tabs')
    const copyReason = !copySources.length
      ? t('Select tabs or focus a tab, group or window')
      : undefined
    const selectionReason = !count ? t('Select tabs first') : undefined
    const moveReason = dragStore.pendingWindowEdgeDrop
      ? t('A tab move is already in progress')
      : selectionReason
    const spreadsheetSearchTerms = `${t(spreadsheetLabel)} ${t(
      spreadsheetAliases,
    )} Microsoft Excel Google Sheets`
    if (includeSteps && this.formatAction) {
      const exporting = this.formatAction === 'export'
      return copyFormats.map((option) => ({
        id: `${this.formatAction}-${option.format}`,
        icon: option.icon,
        label: exporting
          ? t('Export {format}', {
              format:
                option.format === 'markdown'
                  ? 'Markdown'
                  : option.format.toUpperCase(),
            })
          : option.format === 'tsv'
            ? t('Copy for {format}', { format: t(option.label) })
            : t('Copy as {format}', { format: t(option.label) }),
        detail: t(option.detail),
        aliases:
          option.format === 'tsv' ? spreadsheetSearchTerms : t(option.aliases),
        section: t(exporting ? 'Export {scope}' : 'Copy {scope}', {
          scope: copyScope,
        }),
        disabledReason: copyReason,
        keepOpen: true,
        run: () => {
          if (exporting) {
            return this.store.exportTabs(copySources, option.format)
          }
          return this.store.copyTabs(copySources, option.format)
        },
      }))
    }
    if (includeSteps && this.choosingDestination) {
      const windows = new Map(windowStore.windows.map((win) => [win.id, win]))
      // Group metadata includes collapsed groups whose tab rows are hidden.
      const groups: PaletteCommand[] = Array.from(
        tabGroupStore.tabGroupMap.values(),
      )
        .filter((group) => windows.has(group.windowId))
        .map((group) => {
          const parent = windows.get(group.windowId)!
          const tabs = tabGroupStore.getTabsForGroup(group.id)
          const parentTitle = getWindowLabel(parent, t)
          return {
            id: `move-group-${group.id}`,
            icon: 'group',
            groupColor: group.color,
            label: group.title || t('Unnamed group'),
            detail: [
              parentTitle,
              plural(tabs.length, {
                one: '{count} tab',
                other: '{count} tabs',
              }),
              group.collapsed && t('Collapsed'),
            ]
              .filter(Boolean)
              .join(' · '),
            section: 'Groups · Add to group',
            aliases: [
              parentTitle,
              parent.label && getWindowLabel({ tabs: parent.tabs }, t),
              t(group.color),
              group.collapsed && t('Collapsed'),
            ]
              .filter(Boolean)
              .join(' '),
            disabledReason: moveReason || dragStore.getGroupMoveHint(group.id),
            moveTarget: { kind: 'group', id: group.id },
            run: () => this.runMove({ kind: 'group', id: group.id }),
          }
        })
      const windowCommands: PaletteCommand[] = windowStore.windows.map(
        (win) => ({
          id: `move-window-${win.id}`,
          icon: 'window',
          label: getWindowLabel(win, t),
          detail: [
            plural(win.tabs.length, {
              one: '{count} tab',
              other: '{count} tabs',
            }),
            focusStore.focusedWindow?.id === win.id && t('Current window'),
          ]
            .filter(Boolean)
            .join(' · '),
          section:
            this.destinationEdge === 'beginning'
              ? 'Windows · Move to beginning'
              : 'Windows · Move to end',
          aliases: [
            win.label && getWindowLabel({ tabs: win.tabs }, t),
            ...win.tabs.slice(0, 3).map((tab) => tab.url),
          ]
            .filter(Boolean)
            .join(' '),
          disabledReason:
            moveReason ||
            getTabMoveDestinationHint(win, tabStore.selection.values()) ||
            undefined,
          moveTarget: {
            kind: 'window',
            id: win.id,
            edge: this.destinationEdge,
          },
          run: () =>
            this.runMove({
              kind: 'window',
              id: win.id,
              edge: this.destinationEdge,
            }),
        }),
      )
      return [...groups, ...windowCommands]
    }
    const tab = focusStore.focusedTab
    const win = focusStore.focusedWindow
    const focusedItem = focusStore.focusedItem
    const commands: PaletteCommand[] = []
    if (count) {
      commands.push(
        {
          id: 'reload-selection',
          icon: 'reload',
          label: t('Reload {scope}', { scope: selectedScope }),
          selectionLabel: t('Reload'),
          section: 'Selected tabs',
          aliases: t('refresh'),
          shortcut: 'Ctrl R',
          run: this.store.reload,
        },
        {
          id: 'copy-selection',
          icon: 'url',
          label: t('Copy URLs of {scope}', { scope: selectedScope }),
          selectionLabel: t('Copy links'),
          section: 'Selected tabs',
          aliases: t('clipboard links'),
          shortcut: 'c → c',
          run: () => this.store.copyTabs(tabStore.sources, 'url'),
        },
        {
          id: 'copy-titles-selection',
          icon: 'title',
          label: t('Copy titles of {scope}', { scope: selectedScope }),
          selectionLabel: t('Copy titles'),
          section: 'Selected tabs',
          aliases: t('clipboard names'),
          run: () => this.store.copyTabs(tabStore.sources, 'title'),
        },
        {
          id: 'copy-titles-urls-selection',
          icon: 'title-url',
          label: t('Copy titles and URLs of {scope}', { scope: selectedScope }),
          selectionLabel: t('Copy titles and links'),
          section: 'Selected tabs',
          aliases: t('clipboard names links'),
          shortcut: 'c → t',
          run: () => this.store.copyTabs(tabStore.sources, 'title-url'),
        },
        {
          id: 'new-window-selection',
          icon: 'new-window',
          label: t('Move {scope} to a new window', { scope: selectedScope }),
          selectionLabel: t('Move to new window'),
          section: 'Selected tabs',
          shortcut: 'Shift N',
          disabledReason: moveReason || getNewWindowMoveHint(tabStore.sources),
          run: dragStore.dropToNewWindow,
        },
        {
          id: 'pin-selection',
          icon: 'pin',
          label: t('Toggle pin for {scope}', { scope: selectedScope }),
          selectionLabel: t('Toggle pin'),
          section: 'Selected tabs',
          shortcut: 'Ctrl P',
          run: this.store.togglePin,
        },
        {
          id: 'close-selection',
          icon: 'close',
          label: t('Close {scope}', { scope: selectedScope }),
          selectionLabel: plural(count, {
            one: 'Close {count} tab',
            other: 'Close {count} tabs',
          }),
          section: 'Selected tabs',
          danger: true,
          shortcut: 'd → d',
          run: this.store.remove,
        },
      )
    }
    commands.push(
      {
        id: 'copy-format-selection',
        icon: 'copy',
        label: t('Copy {scope} as…', { scope: copyScope }),
        selectionLabel: t('Copy as…'),
        section: count ? 'Selected tabs' : 'Selection',
        aliases: `${t(
          'copy csv copy tsv spreadsheet copy json copy markdown clipboard table',
        )} ${spreadsheetSearchTerms}`,
        disabledReason: copyReason,
        keepOpen: true,
        run: () => this.chooseFormat('copy'),
      },
      {
        id: 'export-selection',
        icon: 'export',
        label: t('Export {scope}…', { scope: copyScope }),
        selectionLabel: t('Export…'),
        section: count ? 'Selected tabs' : 'Selection',
        aliases: `${t(
          'export csv export tsv export json export markdown download file save',
        )} ${spreadsheetSearchTerms}`,
        disabledReason: copyReason,
        keepOpen: true,
        run: () => this.chooseFormat('export'),
      },
    )
    commands.push({
      id: 'move-selection',
      icon: 'move',
      label: count
        ? t('Move {scope} to…', { scope: selectedScope })
        : t('Move selected tabs to…'),
      selectionLabel: t('Move to window or group…'),
      section: count ? 'Selected tabs' : 'Selection',
      disabledReason: moveReason,
      keepOpen: true,
      aliases: t('window group destination send'),
      run: () => {
        this.choosingDestination = true
        this.query = ''
      },
    })
    const creationTabs = count ? tabStore.sources : tab ? [tab] : []
    const createGroupCommand: PaletteCommand = {
      id: 'create-group',
      icon: 'group',
      label: count
        ? t('Create a group from {scope}', { scope: selectedScope })
        : t('Create a group from selected tabs'),
      section: count ? 'Selected tabs' : 'Selection',
      aliases: t('Create a new group from selected/focused tabs'),
      disabledReason: this.getGroupCreationDisabledReason(creationTabs),
      shortcut: 'Alt Shift G',
      keepOpen: true,
      run: this.openGroupCreation,
    }
    const selectionControls = this.getSelectionControls(translation)
    if (selectionOnly)
      return [...commands, createGroupCommand, ...selectionControls]
    const duplicateCount = windowStore.getDuplicateTabsToRemoveCount()
    const hasTabs = windowStore.windows.some((window) => window.tabs?.length)
    if (tab) {
      commands.push(
        {
          id: 'reload-tab',
          icon: 'reload',
          label: t('Reload this tab'),
          section: 'Focused tab',
          aliases: t('refresh'),
          run: tab.reload,
        },
        {
          id: 'copy-tab',
          icon: 'url',
          label: t('Copy this tab’s URL'),
          section: 'Focused tab',
          aliases: t('clipboard link'),
          run: () => this.copyTabUrl(tab),
        },
        {
          id: 'copy-title-tab',
          icon: 'title',
          label: t('Copy this tab’s title'),
          section: 'Focused tab',
          aliases: t('clipboard name'),
          run: () => this.copyTabTitle(tab),
        },
        {
          id: 'copy-title-url-tab',
          icon: 'title-url',
          label: t('Copy this tab’s title and URL'),
          section: 'Focused tab',
          aliases: t('clipboard name link'),
          run: () => this.copyTabTitleAndUrl(tab),
        },
        {
          id: 'new-window-tab',
          icon: 'new-window',
          label: t('Move this tab to a new window'),
          section: 'Focused tab',
          disabledReason: dragStore.pendingWindowEdgeDrop
            ? t('A tab move is already in progress')
            : undefined,
          run: () => this.moveTabToNewWindow(tab),
        },
        {
          id: 'pin-tab',
          icon: tab.pinned ? 'unpin' : 'pin',
          label: tab.pinned ? t('Unpin this tab') : t('Pin this tab'),
          section: 'Focused tab',
          run: tab.togglePin,
        },
        {
          id: 'close-tab',
          icon: 'close',
          label: t('Close this tab'),
          section: 'Focused tab',
          danger: true,
          run: tab.remove,
        },
      )
      if (
        tabGroupStore?.canMutateGroups?.() &&
        !tabGroupStore.isNoGroupId(tab.groupId)
      ) {
        commands.push({
          id: 'ungroup-tab',
          icon: 'ungroup',
          label: t('Remove this tab from its group'),
          section: 'Focused tab',
          aliases: t('ungroup'),
          run: () => tabGroupStore.ungroupTab(tab.id),
        })
      }
    }
    if (focusedItem instanceof TabGroupRow) {
      const groupTabs: Tab[] =
        tabGroupStore?.getTabsForGroup(focusedItem.groupId) || []
      commands.push({
        id: 'reload-group',
        icon: 'reload',
        label: plural(groupTabs.length, {
          one: 'Reload {count} tab in this group',
          other: 'Reload {count} tabs in this group',
        }),
        section: 'Focused group',
        aliases: t('refresh'),
        run: () => Promise.all(groupTabs.map((tab) => tab.reload())),
      })
    }

    if (win) {
      commands.push(
        {
          id: 'sort-window',
          icon: 'sort',
          label: plural(win.tabs.length, {
            one: 'Sort {count} tab in this window',
            other: 'Sort {count} tabs in this window',
          }),
          section: 'Focused window',
          disabledReason: win.hide ? t('Expand this window first') : undefined,
          run: () => arrangeStore.sortTabs(win.id),
        },
        {
          id: 'reload-window',
          icon: 'reload',
          label: plural(win.tabs.length, {
            one: 'Reload {count} tab in this window',
            other: 'Reload {count} tabs in this window',
          }),
          section: 'Focused window',
          disabledReason: win.hide ? t('Expand this window first') : undefined,
          aliases: t('refresh'),
          run: win.reload,
        },
        {
          id: 'collapse-window',
          icon: win.hide ? 'expand' : 'collapse',
          label: win.hide ? t('Expand this window') : t('Collapse this window'),
          section: 'Focused window',
          run: win.toggleHide,
        },
      )
    }
    commands.push(
      {
        id: 'select-matching',
        icon: searchStore.allTabSelected ? 'deselect' : 'select',
        label: getTabSelectionLabel(
          searchStore.matchedTabs.length,
          searchStore.allTabSelected,
          searchStore.queryActive,
          plural,
        ),
        section: 'Selection',
        disabledReason: !searchStore.matchedTabs.length
          ? searchStore.queryActive
            ? t('No matching tabs')
            : t('No tabs to select')
          : undefined,
        run: () => searchStore.toggleSelectAll(),
      },
      selectionControls[0],
      {
        id: 'clean-duplicates',
        icon: 'clean-duplicates',
        label: plural(duplicateCount, {
          one: 'Close {count} duplicate tab',
          other: 'Close {count} duplicate tabs',
        }),
        section: 'Across windows',
        aliases: t('clean duplicates deduplicate'),
        danger: true,
        disabledReason: !duplicateCount ? t('No duplicate tabs') : undefined,
        shortcut: 'Ctrl Shift C',
        run: () => windowStore.cleanDuplicatedTabs(),
      },
      {
        id: 'sort-all',
        icon: 'sort',
        label: t('Sort tabs within each window'),
        section: 'Across windows',
        disabledReason: !hasTabs ? t('No tabs to sort') : undefined,
        shortcut: 'Ctrl S',
        run: () => arrangeStore.sortTabs(),
      },
      {
        id: 'cluster-all',
        icon: 'cluster',
        label: t(
          'Gather ungrouped tabs by site across windows, then sort all tabs',
        ),
        section: 'Across windows',
        disabledReason: !hasTabs ? t('No tabs to organize') : undefined,
        aliases: t('domain organize'),
        shortcut: 'Ctrl Shift S',
        run: () => arrangeStore.groupTabs(),
      },
      {
        id: 'sync',
        icon: 'sync',
        label: isSafari ? t('Refresh Safari tabs') : t('Sync all windows'),
        section: 'Application',
        shortcut: 's',
        run: () => windowStore.syncAllWindows(),
      },
      {
        id: 'settings',
        afterClose: true,
        icon: 'settings',
        label: t('Open Settings'),
        section: 'Application',
        aliases: t('preferences appearance'),
        shortcut: 'Ctrl ,',
        run: userStore.openDialog,
      },
      {
        id: 'help',
        afterClose: true,
        icon: 'keyboard',
        label: t('Show keyboard shortcuts'),
        section: 'Application',
        aliases: t('help hotkeys'),
        shortcut: '?',
        run: shortcutStore.openDialog,
      },
      {
        id: 'focus-toolbar',
        icon: 'keyboard',
        label: t('Focus toolbar'),
        section: 'Application',
        aliases: t('selection palette actions dock'),
        shortcut: TOOLBAR_FOCUS_SHORTCUT_LABEL,
        afterClose: true,
        run: this.focusToolbar,
      },
      {
        id: 'theme',
        icon: 'theme',
        label: t('Cycle theme'),
        detail: t('Current: {theme}', {
          theme: t(
            userStore.theme === 'system'
              ? 'System'
              : userStore.theme === 'dark'
                ? 'Dark'
                : 'Light',
          ),
        }),
        section: 'Application',
        aliases: t('theme system dark light appearance'),
        shortcut: 'Ctrl I',
        run: userStore.selectNextTheme,
      },
    )
    const groupId =
      focusedItem instanceof TabGroupRow ? focusedItem.groupId : tab?.groupId
    const focusedGroup = tabGroupStore?.getTabGroup?.(groupId)
    const focusedGroupTabs = focusedGroup
      ? tabGroupStore.getTabsForGroup(groupId)
      : []
    const groupReason = !tabGroupStore?.canMutateGroups?.()
      ? t('Tab groups are unavailable in this browser')
      : !focusedGroup
        ? t('Focus a grouped tab or group first')
        : undefined
    const focusedLabel = tab
      ? t('this tab')
      : focusedItem instanceof TabGroupRow
        ? t('this group')
        : win
          ? t('this window')
          : t('the focused item')
    const containerLabel =
      focusedItem instanceof TabGroupRow || focusedGroup
        ? t('this group')
        : t('this window')
    commands.push(
      {
        id: 'search',
        icon: 'search',
        label: t('Search tabs'),
        section: 'Application',
        shortcut: '/',
        afterClose: true,
        run: () => searchStore.focus(),
      },
      {
        id: 'open-app-tab',
        icon: 'window',
        label: t('Open Tab Manager in a browser tab'),
        section: 'Application',
        shortcut: 'Ctrl O',
        run: openInNewTab,
      },
      {
        id: 'open-full-mode',
        icon: 'new-window',
        label: isSafari
          ? t('Open Tab Manager window')
          : t('Open full feature mode'),
        section: 'Application',
        shortcut: isSafari ? 'Ctrl T' : undefined,
        run: openOrTogglePopup,
      },
      this.selectionControls[1],
      {
        id: 'select-all-matching',
        icon: 'select',
        label: t('Select all matching tabs'),
        section: 'Selection',
        shortcut: 'Ctrl M',
        disabledReason: !searchStore.matchedTabs.length
          ? t('No matching tabs')
          : undefined,
        run: () => searchStore.selectAll(),
      },
      {
        id: 'select-focused',
        icon: 'select',
        label: t('Toggle selection for {scope}', { scope: focusedLabel }),
        section: tab
          ? 'Focused tab'
          : focusedGroup
            ? 'Focused group'
            : 'Focused window',
        disabledReason: !focusedItem
          ? t('Focus a tab, group or window first')
          : undefined,
        shortcut: 'Space',
        run: () => focusStore.select(),
      },
      {
        id: 'select-container',
        icon: 'select',
        label: t('Toggle selection in {scope}', { scope: containerLabel }),
        section:
          focusedItem instanceof TabGroupRow
            ? 'Focused group'
            : 'Focused window',
        disabledReason: !win
          ? t('Focus a window or one of its tabs first')
          : undefined,
        shortcut: 'Shift X',
        run: () => focusStore.selectWindow(),
      },
      createGroupCommand,
      {
        id: 'collapse-all',
        icon: 'collapse',
        label: t('Collapse all windows'),
        section: 'Across windows',
        shortcut: 'w → c',
        disabledReason: !windowStore.windows.length
          ? t('No windows to collapse')
          : undefined,
        run: () => this.store.hiddenWindowStore.updateHideForAllWindows(true),
      },
      {
        id: 'expand-all',
        icon: 'expand',
        label: t('Expand all windows'),
        section: 'Across windows',
        shortcut: 'w → e',
        disabledReason: !windowStore.windows.length
          ? t('No windows to expand')
          : undefined,
        run: () => this.store.hiddenWindowStore.updateHideForAllWindows(false),
      },
      {
        id: 'toggle-all-windows',
        icon: 'window',
        label: t('Toggle collapse for all windows'),
        section: 'Across windows',
        shortcut: 'w → t',
        disabledReason: !windowStore.windows.length
          ? t('No windows to toggle')
          : undefined,
        run: () => this.store.hiddenWindowStore.toggleHideForAllWindows(),
      },
      {
        id: 'copy-comma',
        icon: 'url',
        label: count
          ? t('Copy URLs of {scope}, comma-separated', { scope: selectedScope })
          : t('Copy URLs in {scope}, comma-separated', { scope: focusedLabel }),
        section: count
          ? 'Selected tabs'
          : tab
            ? 'Focused tab'
            : focusedGroup
              ? 'Focused group'
              : 'Focused window',
        shortcut: 'c → ,',
        disabledReason:
          !count && !focusedItem
            ? t('Select tabs or focus a tab, group or window')
            : undefined,
        run: () => this.store.copyTabsInfo({ delimiter: ', ' }),
      },
    )
    const detailsSurface = tab
      ? getMountedTabDetailsSurface(tab.id) ||
        (this.paletteOpen && this.paletteDetailsTarget?.tabId === tab.id
          ? this.paletteDetailsTarget.surface
          : undefined)
      : undefined
    if (tab)
      commands.push(
        {
          id: 'activate-tab',
          afterClose: true,
          icon: 'tab',
          label: t('Go to this tab'),
          section: 'Focused tab',
          shortcut: 'Enter',
          run: () => tab.activate(),
        },
        {
          id: 'tab-details',
          icon: 'details',
          label: t('Show this tab’s title and URL'),
          section: 'Focused tab',
          aliases: t('tooltip details inspect'),
          disabledReason: !userStore.showTabTooltip
            ? t('Enable tab tooltips in Settings first')
            : !detailsSurface
              ? t('Reveal this tab in the workspace or search results first')
              : undefined,
          shortcut: 'Alt Down',
          afterClose: true,
          run: () => {
            if (detailsSurface)
              this.store.hoverStore.openTooltip(tab.id, true, detailsSurface)
          },
        },
        {
          id: 'close-other-tabs',
          icon: 'close-others',
          label: plural(Math.max(0, (tab.win?.tabs.length || 1) - 1), {
            one: 'Close {count} other tab in this window',
            other: 'Close {count} other tabs in this window',
          }),
          section: 'Focused tab',
          danger: true,
          disabledReason:
            (tab.win?.tabs.length || 0) < 2
              ? t('No other tabs in this window')
              : undefined,
          run: () => tab.closeOtherTabs(),
        },
        {
          id: 'close-tab-duplicates',
          icon: 'clean-duplicates',
          label: t('Close duplicates of this tab'),
          section: 'Focused tab',
          danger: true,
          disabledReason: !tab.isDuplicated
            ? t('This tab has no duplicates')
            : undefined,
          run: () => tab.closeDuplicatedTab(),
        },
        {
          id: 'bring-same-site',
          icon: 'cluster',
          label: t(
            'Move ungrouped tabs from this site to the start of this window',
          ),
          section: 'Focused tab',
          shortcut: 'Ctrl G',
          aliases: t('domain gather cluster'),
          run: () => focusStore.groupTab(),
        },
      )
    if (win)
      commands.push({
        id: 'close-window',
        icon: 'close-window',
        label: plural(win.tabs.length, {
          one: 'Close this window · {count} tab',
          other: 'Close this window · {count} tabs',
        }),
        menuLabel: t('Close this window'),
        section: 'Focused window',
        danger: true,
        shortcut: 'Alt D',
        run: () => win.close(),
      })
    if (focusedGroup) {
      if (tab)
        commands.push({
          id: 'reload-group',
          icon: 'reload',
          label: plural(focusedGroupTabs.length, {
            one: 'Reload {count} tab in this group',
            other: 'Reload {count} tabs in this group',
          }),
          section: 'Focused group',
          run: () => Promise.all(focusedGroupTabs.map((item) => item.reload())),
        })
      commands.push(
        {
          id: 'edit-group',
          icon: 'edit',
          label: t('Edit group “{title}”', {
            title: focusedGroup.title || t('Unnamed group'),
          }),
          section: 'Focused group',
          disabledReason: groupReason,
          afterClose: true,
          run: () => {
            this.editGroup(groupId)
          },
        },
        {
          id: 'collapse-group',
          icon: focusedGroup.collapsed ? 'expand' : 'collapse',
          label: focusedGroup.collapsed
            ? t('Expand this group')
            : t('Collapse this group'),
          section: 'Focused group',
          disabledReason: groupReason,
          shortcut: 'Alt G',
          run: () => tabGroupStore.toggleCollapsed(groupId),
        },
        {
          id: 'ungroup-group',
          icon: 'ungroup',
          label: t('Ungroup tabs in this group'),
          section: 'Focused group',
          disabledReason: groupReason,
          shortcut: 'Alt U',
          run: () => tabGroupStore.ungroup(groupId),
        },
        {
          id: 'close-group',
          icon: 'close',
          label: plural(focusedGroupTabs.length, {
            one: 'Close {count} tab in this group',
            other: 'Close all {count} tabs in this group',
          }),
          menuLabel: t('Close all tabs in this group'),
          section: 'Focused group',
          danger: true,
          run: () => {
            const ids = focusedGroupTabs.map((item) => item.id)
            const next = this.store.prepareFocusForRemovedTabs(focusedGroupTabs)
            windowStore.removeTabs(ids)
            this.store.restoreDomFocusAfterRemoval(next)
            return browser.tabs.remove(ids)
          },
        },
        {
          id: 'clean-group-duplicates',
          icon: 'clean-duplicates',
          label: t('Close duplicates in this group'),
          section: 'Focused group',
          danger: true,
          disabledReason: !windowStore.getDuplicateTabsToRemoveCount(
            focusedGroupTabs,
          )
            ? t('This group has no duplicates')
            : undefined,
          run: () => windowStore.cleanDuplicateTabs(focusedGroupTabs, groupId),
        },
      )
    }
    if (!count && (focusedItem instanceof TabGroupRow || (win && !tab))) {
      const scopeTabs =
        focusedItem instanceof TabGroupRow ? focusedGroupTabs : win.tabs
      const section =
        focusedItem instanceof TabGroupRow ? 'Focused group' : 'Focused window'
      commands.push(
        {
          id: 'copy-scope',
          icon: 'url',
          label: t('Copy URLs in {scope}', { scope: focusedLabel }),
          section,
          run: () => this.store.copyTabs(scopeTabs, 'url'),
        },
        {
          id: 'copy-title-scope',
          icon: 'title',
          label: t('Copy titles in {scope}', { scope: focusedLabel }),
          section,
          run: () => this.store.copyTabs(scopeTabs, 'title'),
        },
        {
          id: 'copy-title-url-scope',
          icon: 'title-url',
          label: t('Copy titles and URLs in {scope}', { scope: focusedLabel }),
          section,
          run: () => this.store.copyTabs(scopeTabs, 'title-url'),
        },
        {
          id: 'pin-scope',
          icon: 'pin',
          label: t('Toggle pin for {scope}', { scope: focusedLabel }),
          section,
          run: () => this.store.togglePin(),
        },
      )
    }
    for (const position of ['beginning', 'end', 'before', 'after'] as const) {
      const relative = position === 'before' || position === 'after'
      const destination = relative ? tab?.win : win
      const reason =
        moveReason ||
        (!destination
          ? relative
            ? t('Focus a destination tab')
            : t('Focus a destination window')
          : relative
            ? dragStore.getRelativeTabMoveHint(tab)
            : getTabMoveDestinationHint(
                destination,
                tabStore.selection.values(),
              ) || undefined)
      commands.push({
        id: `move-${position}`,
        icon: position === 'beginning' || position === 'before' ? 'up' : 'down',
        label: t(
          position === 'before'
            ? 'Move {scope} before this tab'
            : position === 'after'
              ? 'Move {scope} after this tab'
              : position === 'beginning'
                ? 'Move {scope} to this window’s beginning'
                : 'Move {scope} to this window’s end',
          { scope: count ? selectedScope : t('selected tabs') },
        ),
        section: relative ? 'Focused tab' : 'Focused window',
        disabledReason: reason,
        moveTarget: relative
          ? { kind: 'tab', id: tab?.id, before: position === 'before' }
          : {
              kind: 'window',
              id: win?.id,
              edge: position as 'beginning' | 'end',
            },
        run: () =>
          this.runMove(
            relative
              ? { kind: 'tab', id: tab.id, before: position === 'before' }
              : {
                  kind: 'window',
                  id: win.id,
                  edge: position as 'beginning' | 'end',
                },
          ),
      })
    }
    for (const [id, label, callback, shortcut] of [
      ['left', 'Focus tab to the left', focusStore.left, 'h'],
      ['right', 'Focus tab to the right', focusStore.right, 'l'],
      ['down', 'Focus next tab', focusStore.down, 'j'],
      ['up', 'Focus previous tab', focusStore.up, 'k'],
      ['first', 'Focus first tab', focusStore.firstTab, 'g → g'],
      ['last', 'Focus last tab', focusStore.lastTab, 'Shift G'],
    ] as const)
      commands.push({
        id: 'navigate-' + id,
        icon:
          id === 'left' || id === 'right'
            ? id
            : id === 'up' || id === 'first'
              ? 'up'
              : 'down',
        label: t(label),
        section: 'Navigation',
        shortcut,
        afterClose: true,
        disabledReason: !hasTabs ? t('No tabs to navigate') : undefined,
        run: () => callback(),
      })
    if (process.env.TARGET_BROWSER === 'firefox')
      commands.push(
        {
          id: 'new-window-container',
          icon: 'new-window',
          label: t('Move tabs from this Firefox container to a new window'),
          section: 'Focused tab',
          disabledReason: !tab ? t('Focus a tab first') : undefined,
          run: () => tab.openSameContainerTabs(),
        },
        {
          id: 'select-container-tabs',
          icon: 'select',
          label: t('Toggle selection for tabs in this Firefox container'),
          section: 'Focused tab',
          shortcut: 'Alt X',
          disabledReason: !tab ? t('Focus a tab first') : undefined,
          run: () => focusStore.selectTabsInSameContainer(),
        },
        {
          id: 'group-containers',
          icon: 'group',
          label: t('Gather tabs into one window per Firefox container'),
          section: 'Across windows',
          shortcut: 'Alt C',
          disabledReason: !hasTabs ? t('No tabs to organize') : undefined,
          run: () => this.store.containerStore.groupTabsByContainer(),
        },
      )

    {
      const sectionOrder = hasTabs
        ? [
            'Selected tabs',
            'Focused tab',
            'Focused group',
            'Focused window',
            'Selection',
            'Across windows',
            'Application',
            'Navigation',
          ]
        : [
            'Application',
            'Selection',
            'Across windows',
            'Focused tab',
            'Focused group',
            'Focused window',
            'Navigation',
          ]
      commands.sort(
        (a, b) =>
          sectionOrder.indexOf(a.section) - sectionOrder.indexOf(b.section),
      )
    }
    return commands
  }
}
