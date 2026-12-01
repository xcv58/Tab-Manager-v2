import React from 'react'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { AppThemeContext, darkAppTheme, lightAppTheme } from 'libs/appTheme'
import { browser } from 'libs'
import { loadLanguage } from 'libs/translation'
import SettingsDialog from '../SettingsDialog'
import { useStore } from 'components/hooks/useStore'

jest.mock('components/hooks/useStore', () => ({
  useStore: jest.fn(),
}))

jest.mock('libs/useReduceMotion', () => ({
  __esModule: true,
  default: () => false,
}))

jest.mock('../SponsorButton', () => ({
  __esModule: true,
  default: () => <button type="button">Sponsor</button>,
}))

jest.mock('../FeedbackButton', () => ({
  __esModule: true,
  default: () => <button type="button">Feedback</button>,
}))

jest.mock('../TabRowPreview', () => ({
  __esModule: true,
  default: () => <div data-testid="tab-row-preview" />,
  TabRowsPreview: () => <div data-testid="tab-rows-preview" />,
}))

jest.mock('../SettingsPopupPreview', () => ({
  __esModule: true,
  default: () => <div data-testid="settings-popup-preview" />,
}))

const mockUseStore = useStore as jest.Mock

const renderSettingsDialog = (theme = lightAppTheme, overrides = {}) => {
  const userStore = {
    dialogOpen: true,
    closeDialog: jest.fn(),
    highlightDuplicatedTab: false,
    toggleHighlightDuplicatedTab: jest.fn(),
    highlightActiveTabsInAllWindows: false,
    toggleHighlightActiveTabsInAllWindows: jest.fn(),
    increaseContrast: false,
    toggleIncreaseContrast: jest.fn(),
    showTabTooltip: false,
    toggleShowTabTooltip: jest.fn(),
    tabTooltipTitleLines: 3,
    selectTabTooltipTitleLines: jest.fn(),
    tabTooltipUrlLines: 3,
    selectTabTooltipUrlLines: jest.fn(),
    preserveSearch: false,
    togglePreserveSearch: jest.fn(),
    searchHistory: false,
    toggleSearchHistory: jest.fn(),
    showSearchResultMenu: true,
    toggleShowSearchResultMenu: jest.fn(),
    showAppWindow: false,
    toggleShowAppWindow: jest.fn(),
    showUnmatchedTab: false,
    toggleShowUnmatchedTab: jest.fn(),
    autoFitColumns: false,
    toggleAutoFitColumns: jest.fn(),
    litePopupMode: false,
    toggleLitePopupMode: jest.fn(),
    actionTabCountMode: 'off',
    selectActionTabCountMode: jest.fn(),
    windowOrder: 'default',
    selectWindowOrder: jest.fn(),
    showShortcutHint: false,
    toggleShowShortcutHint: jest.fn(),
    toolbarAutoHide: false,
    toggleAutoHide: jest.fn(),
    showUrl: true,
    toggleShowUrl: jest.fn(),
    autoFocusSearch: false,
    toggleAutoFocusSearch: jest.fn(),
    tabWidth: 20,
    updateTabWidth: jest.fn(),
    fontSize: 14,
    updateFontSize: jest.fn(),
    showTabIcon: true,
    toggleShowTabIcon: jest.fn(),
    uiPreset: 'modern',
    selectUiPreset: jest.fn(),
    theme: 'system',
    selectTheme: jest.fn(),
    ...overrides,
  }

  mockUseStore.mockReturnValue({ userStore })

  return {
    userStore,
    ...render(
      <AppThemeContext.Provider value={theme}>
        <SettingsDialog />
      </AppThemeContext.Provider>,
    ),
  }
}

describe('SettingsDialog', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  beforeEach(() => {
    jest
      .spyOn(browser.runtime, 'getManifest')
      .mockReturnValue({ version: '2.1.0' } as chrome.runtime.Manifest)
  })

  it('avoids nested labels for search and view switches so keyboard focus can reach them consistently', () => {
    const { container } = renderSettingsDialog()

    expect(container.querySelector('label label')).toBeNull()
  })

  it('exposes keyboard-focusable labelled search and view switches', () => {
    renderSettingsDialog()
    for (const name of [
      'Focus search on open',
      'Use lite popup mode',
      'Increase contrast',
    ]) {
      const control = screen.getByRole('checkbox', { name })
      act(() => control.focus())
      expect(control).toHaveFocus()
    }
  })

  it.each(['language', 'retry'])(
    'announces repeated language failures and preserves focus with the "%s" filter',
    async (query) => {
      const originalFetch = globalThis.fetch
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 })
      const applyLanguage = jest.fn((options: { retry: boolean }) =>
        loadLanguage('es', 'en-US', options),
      )
      try {
        renderSettingsDialog(lightAppTheme, { language: 'es', applyLanguage })
        const dialog = within(screen.getByRole('dialog'))
        const status = dialog.getByRole('status')
        const error = 'Could not load Español. Showing English.'
        expect(status).toHaveAttribute('aria-atomic', 'true')
        expect(status).toBeEmptyDOMElement()

        const search = screen.getByRole('textbox', { name: 'Search settings' })
        await waitFor(() => expect(search).toHaveFocus())
        fireEvent.change(search, { target: { value: 'contrast' } })
        expect(dialog.queryByRole('combobox', { name: 'Language' })).toBeNull()

        const done = dialog.getByRole('button', { name: 'Done' })
        act(() => done.focus())
        await act(async () => {
          await loadLanguage('es', 'en-US')
        })
        expect(status).toBeInTheDocument()
        expect(status).toHaveTextContent(error)
        expect(done).toHaveFocus()

        fireEvent.change(search, { target: { value: query } })
        const picker = screen.getByRole('combobox', { name: 'Language' })
        const retry = screen.getByRole('button', { name: 'Retry' })
        expect(picker).toHaveAccessibleDescription(error)
        expect(retry).toHaveAccessibleDescription(error)
        act(() => retry.focus())
        fireEvent.click(retry)

        expect(applyLanguage).toHaveBeenCalledWith({ retry: true })
        expect(retry).not.toBeInTheDocument()
        expect(status).toBeInTheDocument()
        expect(status).toBeEmptyDOMElement()
        expect(query === 'retry' ? search : picker).toHaveFocus()
        expect(search).toHaveValue(query)

        act(() => done.focus())
        await act(async () => {
          await applyLanguage.mock.results[0].value
        })
        expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
        expect(status).toBeInTheDocument()
        expect(status).toHaveTextContent(error)
        expect(done).toHaveFocus()
      } finally {
        act(() => {
          loadLanguage('en', 'en-US')
        })
        globalThis.fetch = originalFetch
        warn.mockRestore()
      }
    },
  )

  it('uses themed foreground colors when the dark settings dialog is open', () => {
    renderSettingsDialog(darkAppTheme)

    expect(screen.getByRole('dialog')).toHaveStyle(
      `color: ${darkAppTheme.palette.text.primary}`,
    )
  })

  it('keeps described search rows vertically centered with their switches', () => {
    renderSettingsDialog()

    const describedSwitch = screen.getByRole('checkbox', {
      name: 'Keep non-matching tabs visible',
    })
    const switchLabel = describedSwitch.closest('label')

    expect(switchLabel?.parentElement).toHaveClass('items-center')
    expect(switchLabel).toHaveStyle('margin-top: 0px')
  })

  it('toggles settings from their visible controls', () => {
    const { userStore } = renderSettingsDialog()

    fireEvent.click(screen.getByTestId('settings-search-focus'))
    fireEvent.click(screen.getByTestId('settings-search-result-menu'))
    fireEvent.click(screen.getByTestId('settings-lite-popup-mode'))
    fireEvent.click(screen.getByTestId('settings-increase-contrast'))
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Highlight all active tabs',
      }),
    )

    expect(userStore.toggleAutoFocusSearch).toHaveBeenCalledTimes(1)
    expect(userStore.toggleShowSearchResultMenu).toHaveBeenCalledTimes(1)
    expect(userStore.toggleLitePopupMode).toHaveBeenCalledTimes(1)
    expect(userStore.toggleIncreaseContrast).toHaveBeenCalledTimes(1)
    expect(
      userStore.toggleHighlightActiveTabsInAllWindows,
    ).toHaveBeenCalledTimes(1)
  })

  it('updates the extension icon count mode from the segmented control', () => {
    const { userStore } = renderSettingsDialog()

    fireEvent.click(
      screen.getByRole('radio', {
        name: 'Show extension icon count for this window tabs',
      }),
    )

    expect(userStore.selectActionTabCountMode).toHaveBeenCalledWith(
      'currentWindow',
    )
  })

  it('updates the window order mode from the segmented control', () => {
    const { userStore } = renderSettingsDialog()

    fireEvent.click(
      screen.getByRole('radio', {
        name: 'Use last used window order',
      }),
    )

    expect(userStore.selectWindowOrder).toHaveBeenCalledWith('lastUsed')
  })

  it('labels previews and exposes their intended interactions', () => {
    renderSettingsDialog()
    expect(screen.getAllByTestId('tab-details-shared-preview')).toHaveLength(1)
    expect(
      screen.getByTestId('tab-details-shared-preview'),
    ).not.toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText(/Hover or press Alt/)).toBeInTheDocument()
    expect(screen.getAllByTestId('settings-popup-preview')).toHaveLength(1)
    expect(
      screen.queryByRole('combobox', { name: 'Jump to section' }),
    ).toBeNull()
  })

  it('changes title and URL line limits independently', () => {
    const { userStore } = renderSettingsDialog(lightAppTheme, {
      showTabTooltip: true,
    })
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Title line limit' }),
      {
        target: { value: '5' },
      },
    )
    expect(userStore.selectTabTooltipTitleLines).toHaveBeenCalledWith(5)
    expect(userStore.selectTabTooltipUrlLines).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('combobox', { name: 'URL line limit' }), {
      target: { value: 'full' },
    })
    expect(userStore.selectTabTooltipUrlLines).toHaveBeenCalledWith('full')
    expect(userStore.selectTabTooltipTitleLines).toHaveBeenCalledTimes(1)
  })

  it('disables both line limits when tooltips are off', () => {
    renderSettingsDialog()
    expect(
      screen.getByRole('combobox', { name: 'Title line limit' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('combobox', { name: 'URL line limit' }),
    ).toBeDisabled()
  })
})
