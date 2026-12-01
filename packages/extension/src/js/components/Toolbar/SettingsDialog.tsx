import {
  isSafari,
  canSearchHistory,
  canShowAppWindows,
} from 'libs/browserCapabilities'
import React from 'react'
import { observer } from 'mobx-react-lite'
import { browser } from 'libs'
import Dialog from 'components/ui/Dialog'
import Switch from 'components/ui/Switch'
import { useStore } from 'components/hooks/useStore'
import {
  type ActionTabCountMode,
  ACTION_TAB_COUNT_MODES,
} from 'libs/actionTabCount'
import { type WindowOrder, WINDOW_ORDERS } from 'libs/windowOrder'
import {
  TAB_TOOLTIP_TITLE_LINES,
  TAB_TOOLTIP_URL_LINES,
  normalizeTabTooltipTitleLines,
  normalizeTabTooltipUrlLines,
} from 'libs/tabTooltip'
import Slider from 'components/ui/Slider'
import { ToggleGroup, ToggleButton } from 'components/ui/ToggleGroup'
import { useAppTheme } from 'libs/appTheme'
import {
  AddRoundedIcon,
  DarkModeRoundedIcon,
  DesktopWindowsRoundedIcon,
  LightModeRoundedIcon,
  RemoveRoundedIcon,
} from 'icons/materialIcons'
import useReduceMotion from 'libs/useReduceMotion'
import { getUiColorTokens } from 'libs/uiColorTokens'
import { defaultTransitionDuration } from 'libs/transition'
import SponsorButton from './SponsorButton'
import FeedbackButton from './FeedbackButton'
import {
  WindowLayoutExample,
  SettingsPreviewLayout,
  TabDetailsPreview,
  AppearancePreview,
} from './SettingsExamples'
import SettingsPopupPreview from './SettingsPopupPreview'
import WebsiteIconAccess from './WebsiteIconAccess'
import { websiteIcons } from 'libs/websiteIcons'
import {
  getLanguageChoices,
  LANGUAGE_NAMES,
  normalizeLanguagePreference,
} from 'libs/language'
import { getFailedLanguage, getTranslation, plural, t } from 'libs/translation'
import SettingsNavigation, {
  type SettingsNavigationState,
  type SettingsSectionId,
} from './SettingsNavigation'

/* -------------------------------------------------------------------------- */
/*  Inline style helpers (replacing MUI sx / Typography / FormHelperText)       */
/* -------------------------------------------------------------------------- */

const panelTitleStyle: React.CSSProperties = {
  fontSize: '1.25rem',
  fontWeight: 700,
  lineHeight: 1.3,
  margin: 0,
}

const panelDescriptionStyle: React.CSSProperties = {
  fontSize: '0.875rem',
  lineHeight: 1.45,
  color: 'var(--settings-muted)',
  margin: '4px 0 0',
}

const controlTitleStyle: React.CSSProperties = {
  fontSize: '0.95rem',
  fontWeight: 600,
  lineHeight: 1.35,
  margin: 0,
}

const controlDescriptionStyle: React.CSSProperties = {
  fontSize: '0.85rem',
  lineHeight: 1.45,
  color: 'var(--settings-muted)',
  margin: '4px 0 0',
}

/* -------------------------------------------------------------------------- */
/*  Sub-components                                                             */
/* -------------------------------------------------------------------------- */

const SettingsPanel = ({
  title,
  sectionId,
  description,
  children,
  style,
  testId,
  className,
}: {
  sectionId: SettingsSectionId
  title: string
  description?: string
  children: React.ReactNode
  style: React.CSSProperties
  testId?: string
  className?: string
}) => {
  return (
    <section
      id={`settings-section-${sectionId}`}
      aria-labelledby={`settings-heading-${sectionId}`}
      className={`settings-section ${className || ''}`}
      data-section-id={sectionId}
      style={style}
      data-testid={testId}
    >
      <div className="settings-section-header">
        <div className="settings-section-heading">
          <h2
            id={`settings-heading-${sectionId}`}
            tabIndex={-1}
            style={panelTitleStyle}
          >
            {t(title)}
          </h2>
        </div>
        {description && (
          <p
            className="settings-section-description"
            style={panelDescriptionStyle}
          >
            {t(description)}
          </p>
        )}
      </div>
      <div className="settings-section-content">{children}</div>
    </section>
  )
}

const clampValue = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

const themeOptions = [
  {
    value: 'system',
    label: 'System',
    icon: DesktopWindowsRoundedIcon,
  },
  {
    value: 'light',
    label: 'Light',
    icon: LightModeRoundedIcon,
  },
  {
    value: 'dark',
    label: 'Dark',
    icon: DarkModeRoundedIcon,
  },
] as const

const uiPresetOptions = [
  {
    value: 'modern',
    label: 'Modern',
  },
  {
    value: 'classic',
    label: 'Classic',
  },
] as const

const actionTabCountOptions: {
  value: ActionTabCountMode
  label: string
}[] = ACTION_TAB_COUNT_MODES.map((value) => ({
  value,
  label:
    value === 'currentWindow'
      ? 'This window'
      : value === 'allWindows'
        ? 'All windows'
        : 'Off',
}))

const windowOrderOptions: {
  value: WindowOrder
  label: string
}[] = WINDOW_ORDERS.map((value) => ({
  value,
  label: value === 'lastUsed' ? 'Last used' : 'Default',
}))

const DensityControl = ({
  title,
  description,
  value,
  min,
  max,
  step,
  unit,
  defaultValue,
  sliderAriaLabel,
  inputAriaLabel,
  decrementAriaLabel,
  incrementAriaLabel,
  onChange,
  style,
  testId,
}: {
  title: string
  description?: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  defaultValue: number
  sliderAriaLabel: string
  inputAriaLabel: string
  decrementAriaLabel: string
  incrementAriaLabel: string
  onChange: (value: number) => void
  style: React.CSSProperties
  testId?: string
}) => {
  const { userStore } = useStore()
  const skipBlurCommit = React.useRef(false)
  const [draftValue, setDraftValue] = React.useState(String(value))

  React.useEffect(() => {
    setDraftValue(String(value))
  }, [value])

  const commitValue = (nextValue: number) => {
    const clampedValue = clampValue(nextValue, min, max)
    setDraftValue(String(clampedValue))
    if (clampedValue !== value) {
      onChange(clampedValue)
    }
  }

  const commitDraftValue = () => {
    if (skipBlurCommit.current) {
      skipBlurCommit.current = false
      return
    }
    if (!draftValue) {
      setDraftValue(String(value))
      return
    }
    const parsedValue = Number.parseInt(draftValue, 10)
    if (Number.isNaN(parsedValue)) {
      setDraftValue(String(value))
      return
    }
    commitValue(parsedValue)
  }

  return (
    <div className="settings-option" style={style} data-testid={testId}>
      <div className="settings-density-heading">
        <div className="min-w-0">
          <h5 style={controlTitleStyle}>{t(title)}</h5>
          {description && (
            <p style={controlDescriptionStyle}>{t(description)}</p>
          )}
        </div>
        <div className="settings-stepper" role="group" aria-label={t(title)}>
          <button
            type="button"
            className="settings-stepper-button"
            aria-disabled={value <= min}
            aria-label={t(decrementAriaLabel)}
            onClick={() => {
              if (value > min) commitValue(value - step)
            }}
          >
            <RemoveRoundedIcon fontSize={18} />
          </button>
          <div
            className="settings-stepper-value"
            style={{ width: unit ? 80 : 64 }}
          >
            <input
              type="text"
              className="settings-number-input"
              value={draftValue}
              onChange={(event) => {
                const sanitizedValue = event.target.value.replace(/[^\d]/g, '')
                setDraftValue(sanitizedValue)
                if (!sanitizedValue) {
                  return
                }
                const parsedValue = Number.parseInt(sanitizedValue, 10)
                if (
                  Number.isNaN(parsedValue) ||
                  parsedValue < min ||
                  parsedValue > max
                ) {
                  return
                }
                if (parsedValue !== value) {
                  onChange(parsedValue)
                }
              }}
              onBlur={commitDraftValue}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  commitDraftValue()
                  skipBlurCommit.current = true
                  ;(event.currentTarget as HTMLInputElement).blur()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  setDraftValue(String(value))
                }
              }}
              onKeyUp={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                }
              }}
              aria-label={t(inputAriaLabel)}
              inputMode="numeric"
              style={{
                width: '100%',
                height: '100%',
                border: 0,
                borderRadius: 0,
                padding: '4px 8px',
                paddingRight: unit ? 32 : 8,
                textAlign: unit ? 'right' : 'center',
                fontVariantNumeric: 'tabular-nums',
                fontSize: '0.92rem',
                background: 'transparent',
                color: 'inherit',
              }}
            />
            {unit && (
              <span
                style={{
                  position: 'absolute',
                  right: 8,
                  fontSize: '0.82rem',
                  opacity: 0.7,
                  pointerEvents: 'none',
                }}
              >
                {unit}
              </span>
            )}
          </div>
          <button
            type="button"
            className="settings-stepper-button"
            aria-disabled={value >= max}
            aria-label={t(incrementAriaLabel)}
            onClick={() => {
              if (value < max) commitValue(value + step)
            }}
          >
            <AddRoundedIcon fontSize={18} />
          </button>
        </div>
      </div>
      <Slider
        increaseContrast={userStore.increaseContrast}
        value={value}
        step={step}
        min={min}
        max={max}
        marks={[
          { value: min, label: unit ? `${min}${unit}` : String(min) },
          {
            value: defaultValue,
            label: t('Default: {value}{unit}', {
              value: defaultValue,
              unit: unit || '',
            }),
          },
          { value: max, label: unit ? `${max}${unit}` : String(max) },
        ]}
        onChange={(_, nextValue) => {
          if (typeof nextValue !== 'number') {
            return
          }
          setDraftValue(String(nextValue))
          onChange(nextValue)
        }}
        aria-label={t(sliderAriaLabel)}
        className="settings-density-slider"
      />
    </div>
  )
}

const RowDetailsOption = ({
  title,
  description,
  details,
  checked,
  onChange,
  style,
  testId,
}: {
  title: string
  description?: string
  details?: React.ReactNode
  checked: boolean
  onChange: () => void
  style: React.CSSProperties
  testId?: string
}) => {
  const switchId = React.useId()
  return (
    <div data-testid={testId} className="settings-option" style={style}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={switchId} className="min-w-0 cursor-pointer">
          <h5 style={controlTitleStyle}>{t(title)}</h5>
          {description && (
            <p style={controlDescriptionStyle}>{t(description)}</p>
          )}
        </label>
        <Switch
          size="settings"
          checked={checked}
          onChange={onChange}
          inputProps={{ id: switchId, 'aria-label': t(title) }}
          style={{ flexShrink: 0 }}
        />
      </div>
      {details}
    </div>
  )
}

const SettingsSwitchOption = ({
  title,
  description,
  checked,
  onChange,
  style,
  testId,
  containerAriaLabelledBy,
  containerAriaLabel,
}: {
  title: string
  description?: string
  checked: boolean
  onChange: () => void
  style: React.CSSProperties
  testId?: string
  containerAriaLabelledBy?: string
  containerAriaLabel?: string
}) => {
  const switchId = React.useId()
  const titleId = React.useId()
  const descriptionId = React.useId()
  const handleContainerClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null

    if (target?.closest('label')) {
      return
    }

    onChange()
  }

  return (
    <>
      <div
        data-testid={testId}
        className="settings-option settings-switch-option flex cursor-pointer items-center justify-between gap-3"
        style={{
          ...style,
          minHeight: 36,
        }}
        aria-labelledby={containerAriaLabelledBy}
        aria-label={containerAriaLabel && t(containerAriaLabel)}
        onClick={handleContainerClick}
      >
        <label htmlFor={switchId} className="min-w-0 pr-3 cursor-pointer">
          <h5 id={titleId} style={controlTitleStyle}>
            {t(title)}
          </h5>
          {description && (
            <p id={descriptionId} style={controlDescriptionStyle}>
              {t(description)}
            </p>
          )}
        </label>
        <Switch
          size="settings"
          checked={checked}
          onChange={onChange}
          inputProps={{
            id: switchId,
            'aria-label': t(title),
            'aria-labelledby': titleId,
            'aria-describedby': description ? descriptionId : undefined,
          }}
          style={{
            marginTop: 0,
            flexShrink: 0,
          }}
        />
      </div>
    </>
  )
}

const getTreeStyleTabDescription = (enabled: boolean, status?: string) => {
  const description = t(
    'Indent tabs like the Tree Style Tab sidebar and hide collapsed branches. Requires the Tree Style Tab add-on.',
  )
  if (!enabled) return description
  const connectionStatus = t(
    status === 'connected'
      ? 'Connected.'
      : status === 'unavailable'
        ? 'Not connected: install or enable Tree Style Tab, and make sure its API is enabled.'
        : 'Connecting…',
  )
  return `${description} ${connectionStatus}`
}

/* -------------------------------------------------------------------------- */
/*  Main SettingsDialog                                                        */
/* -------------------------------------------------------------------------- */

export default observer(() => {
  const { userStore, treeStyleTabStore } = useStore()
  const muiTheme = useAppTheme()
  const {
    dialogOpen,
    closeDialog,
    highlightDuplicatedTab,
    toggleHighlightDuplicatedTab,
    highlightActiveTabsInAllWindows,
    toggleHighlightActiveTabsInAllWindows,
    increaseContrast,
    toggleIncreaseContrast,
    showTabTooltip,
    toggleShowTabTooltip,
    tabTooltipTitleLines,
    selectTabTooltipTitleLines,
    tabTooltipUrlLines,
    selectTabTooltipUrlLines,
    preserveSearch,
    togglePreserveSearch,
    searchHistory,
    toggleSearchHistory,
    showSearchResultMenu,
    toggleShowSearchResultMenu,
    showAppWindow,
    toggleShowAppWindow,
    showUnmatchedTab,
    toggleShowUnmatchedTab,
    autoFitColumns,
    toggleAutoFitColumns,
    litePopupMode,
    toggleLitePopupMode,
    showShortcutHint,
    toggleShowShortcutHint,
    toolbarAutoHide,
    toggleAutoHide,
    showUrl,
    toggleShowUrl,
    autoFocusSearch,
    toggleAutoFocusSearch,
    tabWidth,
    updateTabWidth,
    fontSize,
    updateFontSize,
    showTabIcon,
    toggleShowTabIcon,
    actionTabCountMode,
    selectActionTabCountMode,
    windowOrder,
    selectWindowOrder,
    useTreeStyleTab,
    toggleUseTreeStyleTab,
    uiPreset,
    selectUiPreset,
    language,
    browserLocale,
    selectLanguage,
    applyLanguage,
    theme,
    selectTheme,
  } = userStore
  const languageChoices = React.useMemo(
    () => getLanguageChoices(browserLocale),
    [browserLocale],
  )
  const failedLanguage = getFailedLanguage()
  const languageErrorMessage = failedLanguage
    ? t('Could not load {requested}. Showing {active}.', {
        requested: LANGUAGE_NAMES[failedLanguage],
        active: LANGUAGE_NAMES[getTranslation().language],
      })
    : ''
  const languageErrorId = React.useId()
  const languageSelectRef = React.useRef<HTMLSelectElement>(null)
  const reduceMotion = useReduceMotion()
  const tooltipTitleLinesId = React.useId()
  const tooltipUrlLinesId = React.useId()
  const tooltipLinesHintId = React.useId()
  const settingsNavigationState = React.useRef<SettingsNavigationState>({
    scrollTop: 0,
  })
  const dialogTitleId = React.useId()
  const isDarkMode = muiTheme.mode === 'dark'
  const uiColors = getUiColorTokens(isDarkMode, uiPreset, increaseContrast)
  const panelStyle: React.CSSProperties = {
    backgroundColor: uiColors.settingsDialogSurface,
  }
  const settingsBorderColor = isDarkMode
    ? increaseContrast
      ? 'rgba(238, 241, 245, 0.28)'
      : 'rgba(238, 241, 245, 0.14)'
    : increaseContrast
      ? 'rgba(100, 116, 139, 0.42)'
      : 'rgba(148, 163, 184, 0.26)'
  const rowDetailOptionStyle: React.CSSProperties = {
    backgroundColor: 'transparent',
    borderColor: isDarkMode
      ? increaseContrast
        ? 'rgba(238, 241, 245, 0.2)'
        : 'rgba(238, 241, 245, 0.08)'
      : increaseContrast
        ? 'rgba(100, 116, 139, 0.3)'
        : 'rgba(148, 163, 184, 0.18)',
  }
  const toggleGroupPillStyle: React.CSSProperties = {
    backgroundColor: isDarkMode
      ? increaseContrast
        ? 'rgba(238, 241, 245, 0.1)'
        : 'rgba(238, 241, 245, 0.05)'
      : increaseContrast
        ? 'rgba(203, 213, 225, 0.6)'
        : 'rgba(226, 232, 240, 0.4)',
    border: `1px solid ${rowDetailOptionStyle.borderColor}`,
    borderRadius: 999,
  }

  const selectedPillStyle: React.CSSProperties = {
    borderRadius: 999,
    color: muiTheme.palette.text.primary,
    backgroundColor: isDarkMode
      ? increaseContrast
        ? 'rgba(216, 228, 247, 0.2)'
        : 'rgba(255, 255, 255, 0.12)'
      : 'rgba(255, 255, 255, 0.96)',
    boxShadow: isDarkMode
      ? increaseContrast
        ? 'inset 0 0 0 1px rgba(238, 241, 245, 0.22)'
        : 'inset 0 0 0 1px rgba(238, 241, 245, 0.08)'
      : increaseContrast
        ? '0 1px 2px rgba(15, 23, 42, 0.18), inset 0 0 0 1px rgba(100, 116, 139, 0.28)'
        : '0 1px 2px rgba(15, 23, 42, 0.08), inset 0 0 0 1px rgba(100, 116, 139, 0.12)',
  }

  const unselectedPillStyle: React.CSSProperties = {
    borderRadius: 999,
    color: increaseContrast
      ? uiColors.mutedText
      : muiTheme.palette.text.secondary,
    backgroundColor: 'transparent',
  }

  return (
    <Dialog
      open={dialogOpen}
      fullWidth
      maxWidth="lg"
      disableRestoreFocus
      transitionDuration={reduceMotion ? 1 : defaultTransitionDuration}
      onClose={closeDialog}
      aria-labelledby={dialogTitleId}
      data-testid="settings-dialog"
      style={
        {
          backgroundColor: uiColors.settingsDialogSurface,
          backgroundImage: 'none',
          color: muiTheme.palette.text.primary,
          height: 'min(900px, calc(100dvh - 64px))',
          '--settings-border': settingsBorderColor,
          '--settings-section-border': isDarkMode
            ? increaseContrast
              ? 'rgba(238, 241, 245, 0.4)'
              : 'rgba(238, 241, 245, 0.24)'
            : increaseContrast
              ? 'rgba(51, 65, 85, 0.5)'
              : 'rgba(100, 116, 139, 0.28)',
          '--settings-overflow-shadow': isDarkMode
            ? 'rgba(0, 0, 0, 0.24)'
            : 'rgba(15, 23, 42, 0.12)',
          '--settings-row-border': rowDetailOptionStyle.borderColor,
          '--settings-surface': uiColors.settingsDialogSurface,
          '--settings-focus': uiColors.focusRing,
          '--settings-hover': muiTheme.palette.action.hover,
          '--settings-active': muiTheme.palette.action.selected,
          '--settings-muted': uiColors.mutedText,
          '--settings-input-border': increaseContrast
            ? uiColors.mutedText
            : uiColors.toolbarShellBorderColor,
        } as React.CSSProperties
      }
    >
      <span id={dialogTitleId} className="sr-only">
        {t('Settings')}
      </span>
      <span
        id={languageErrorId}
        role="status"
        aria-atomic="true"
        className="sr-only"
      >
        {languageErrorMessage}
      </span>
      <SettingsNavigation
        stateRef={settingsNavigationState}
        uiPreset={uiPreset}
      >
        <SettingsPanel
          testId="settings-panel-theme-density"
          sectionId="appearance"
          title="Appearance"
          description="Choose colors, contrast, and reading size. Changes apply immediately."
          style={panelStyle}
        >
          <SettingsPreviewLayout>
            <div className="settings-options">
              <div
                className="settings-option block"
                style={rowDetailOptionStyle}
                data-setting-search="Language"
              >
                <label className="settings-choice-row">
                  <span style={controlTitleStyle}>{t('Language')}</span>
                  <select
                    ref={languageSelectRef}
                    aria-describedby={
                      failedLanguage ? languageErrorId : undefined
                    }
                    className="min-w-0 max-w-full rounded border px-2 py-1"
                    style={{
                      backgroundColor: uiColors.settingsDialogSurface,
                      borderColor: settingsBorderColor,
                      color: muiTheme.palette.text.primary,
                      colorScheme: muiTheme.mode,
                    }}
                    value={language}
                    onChange={(event) =>
                      selectLanguage(
                        normalizeLanguagePreference(event.target.value),
                      )
                    }
                  >
                    <option value="browser">
                      {t('Browser language')} (
                      {languageChoices.browserLanguageName})
                    </option>
                    {languageChoices.options.map(({ value, label, lang }) => (
                      <option key={value} value={value} lang={lang}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {failedLanguage && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span aria-hidden="true" style={controlDescriptionStyle}>
                      {languageErrorMessage}
                    </span>
                    <button
                      type="button"
                      className="rounded border px-3 py-1 text-sm focus-visible:outline focus-visible:outline-2"
                      aria-describedby={languageErrorId}
                      onClick={() => {
                        languageSelectRef.current?.focus({
                          preventScroll: true,
                        })
                        void applyLanguage({ retry: true })
                      }}
                    >
                      {t('Retry')}
                    </button>
                  </div>
                )}
              </div>
              <div
                className="settings-option"
                style={rowDetailOptionStyle}
                data-testid="settings-ui-preset-toggle-group"
                data-setting-search="Interface style"
              >
                <div className="settings-choice-row">
                  <div className="min-w-0">
                    <h5 style={controlTitleStyle}>{t('Interface style')}</h5>
                    <p style={controlDescriptionStyle}>
                      {t('Choose Modern or a compact Classic layout.')}
                    </p>
                  </div>
                  <ToggleGroup
                    value={uiPreset}
                    aria-label={t('Choose interface style')}
                    onChange={(nextPreset) => {
                      if (!nextPreset) {
                        return
                      }
                      selectUiPreset(nextPreset as 'modern' | 'classic')
                    }}
                    style={toggleGroupPillStyle}
                  >
                    {uiPresetOptions.map((option) => (
                      <ToggleButton
                        key={option.value}
                        value={option.value}
                        aria-label={t(
                          option.value === 'modern'
                            ? 'Use modern interface style'
                            : 'Use classic interface style',
                        )}
                        style={{
                          minWidth: 72,
                          ...(uiPreset === option.value
                            ? selectedPillStyle
                            : unselectedPillStyle),
                        }}
                      >
                        {t(option.label)}
                      </ToggleButton>
                    ))}
                  </ToggleGroup>
                </div>
              </div>
              <div
                className="settings-option"
                style={rowDetailOptionStyle}
                data-testid="settings-theme-toggle-group"
                data-setting-search="Theme"
              >
                <div className="settings-choice-row">
                  <h5 style={controlTitleStyle}>{t('Theme')}</h5>
                  <ToggleGroup
                    value={theme}
                    aria-label={t('Choose theme')}
                    onChange={(nextTheme) => {
                      if (!nextTheme) {
                        return
                      }
                      selectTheme(nextTheme)
                    }}
                    style={toggleGroupPillStyle}
                  >
                    {themeOptions.map((option) => (
                      <ToggleButton
                        key={option.value}
                        value={option.value}
                        aria-label={t(
                          option.value === 'system'
                            ? 'Use system theme'
                            : option.value === 'dark'
                              ? 'Use dark theme'
                              : 'Use light theme',
                        )}
                        style={{
                          paddingLeft: 5,
                          paddingRight: 5,
                          ...(theme === option.value
                            ? selectedPillStyle
                            : unselectedPillStyle),
                        }}
                      >
                        <option.icon fontSize={16} />
                        <span>{t(option.label)}</span>
                      </ToggleButton>
                    ))}
                  </ToggleGroup>
                </div>
              </div>
              <SettingsSwitchOption
                testId="settings-increase-contrast"
                title="Increase contrast"
                description="Make toolbars, buttons, controls, and muted details easier to see."
                checked={increaseContrast}
                onChange={toggleIncreaseContrast}
                style={rowDetailOptionStyle}
              />
              <DensityControl
                testId="settings-font-size-control"
                title="Font size"
                value={fontSize}
                min={6}
                max={36}
                step={1}
                defaultValue={14}
                sliderAriaLabel="Update Font Size"
                inputAriaLabel="Font Size Value"
                decrementAriaLabel="Decrease Font Size"
                incrementAriaLabel="Increase Font Size"
                onChange={updateFontSize}
                style={rowDetailOptionStyle}
              />
            </div>
            <div
              className="settings-shared-preview"
              data-settings-preview="Interface style|Theme|Increase contrast|Font size"
            >
              <AppearancePreview />
            </div>
          </SettingsPreviewLayout>
        </SettingsPanel>
        <SettingsPanel
          sectionId="windows-layout"
          testId="settings-panel-layout"
          title="Windows & layout"
          description="Choose window columns, their order, and which windows appear."
          style={panelStyle}
        >
          <SettingsPreviewLayout>
            <div className="settings-options">
              <DensityControl
                testId="settings-tab-width-control"
                title="Minimum tab width"
                description="Affects window columns and cards; wider values make titles easier to scan."
                value={tabWidth}
                min={15}
                max={50}
                step={1}
                defaultValue={20}
                sliderAriaLabel="Update Tab Width"
                inputAriaLabel="Minimum Tab Width Value"
                decrementAriaLabel="Decrease Minimum Tab Width"
                incrementAriaLabel="Increase Minimum Tab Width"
                onChange={updateTabWidth}
                style={rowDetailOptionStyle}
              />
              <SettingsSwitchOption
                title="Auto-fit columns"
                description="Avoid horizontal scrolling by fitting columns to the window."
                checked={autoFitColumns}
                onChange={toggleAutoFitColumns}
                style={rowDetailOptionStyle}
              />
              <div
                className="settings-option"
                style={rowDetailOptionStyle}
                data-testid="settings-window-order-toggle-group"
                data-setting-search="Window order"
              >
                <div className="settings-choice-row">
                  <div className="min-w-0">
                    <h5 style={controlTitleStyle}>{t('Window order')}</h5>
                    <p style={controlDescriptionStyle}>
                      {t(
                        'Use the browser’s window order, or put recently used windows first.',
                      )}
                    </p>
                  </div>
                  <ToggleGroup
                    value={windowOrder}
                    aria-label={t('Choose window order')}
                    onChange={(nextWindowOrder) => {
                      if (!nextWindowOrder) {
                        return
                      }
                      selectWindowOrder(nextWindowOrder as WindowOrder)
                    }}
                    style={toggleGroupPillStyle}
                  >
                    {windowOrderOptions.map((option) => (
                      <ToggleButton
                        key={option.value}
                        value={option.value}
                        aria-label={t(
                          option.value === 'lastUsed'
                            ? 'Use last used window order'
                            : 'Use default window order',
                        )}
                        style={{
                          minWidth: 78,
                          ...(windowOrder === option.value
                            ? selectedPillStyle
                            : unselectedPillStyle),
                        }}
                      >
                        {t(option.label)}
                      </ToggleButton>
                    ))}
                  </ToggleGroup>
                </div>
              </div>
              {canShowAppWindows && (
                <SettingsSwitchOption
                  title="Show app windows in list"
                  description="Include standalone app windows in the main list."
                  checked={showAppWindow}
                  onChange={toggleShowAppWindow}
                  style={rowDetailOptionStyle}
                />
              )}
              {process.env.TARGET_BROWSER === 'firefox' && (
                <SettingsSwitchOption
                  testId="settings-tree-style-tab"
                  title="Show Tree Style Tab trees"
                  description={getTreeStyleTabDescription(
                    useTreeStyleTab,
                    treeStyleTabStore?.status,
                  )}
                  checked={useTreeStyleTab}
                  onChange={toggleUseTreeStyleTab}
                  style={rowDetailOptionStyle}
                />
              )}
            </div>
            <div
              className="settings-shared-preview"
              data-settings-preview="Minimum tab width|Auto-fit columns|Window order|Show app windows in list"
            >
              <WindowLayoutExample />
            </div>
          </SettingsPreviewLayout>
        </SettingsPanel>
        <SettingsPanel
          testId="settings-panel-tab-display"
          sectionId="tab-details"
          title="Tab details"
          description="Choose which details each tab shows."
          style={panelStyle}
        >
          <SettingsPreviewLayout>
            <div className="settings-options" data-testid="row-details-options">
              <RowDetailsOption
                testId="row-details-option-active-tabs"
                title="Highlight all active tabs"
                checked={highlightActiveTabsInAllWindows}
                onChange={toggleHighlightActiveTabsInAllWindows}
                style={rowDetailOptionStyle}
              />
              <RowDetailsOption
                testId="row-details-option-duplicates"
                title="Mark duplicate tabs"
                checked={highlightDuplicatedTab}
                onChange={toggleHighlightDuplicatedTab}
                style={rowDetailOptionStyle}
              />
              <RowDetailsOption
                testId="row-details-option-icons"
                title="Show tab icons"
                details={websiteIcons ? <WebsiteIconAccess /> : undefined}
                checked={showTabIcon}
                onChange={toggleShowTabIcon}
                style={rowDetailOptionStyle}
              />
              <RowDetailsOption
                testId="row-details-option-urls"
                title="Show URLs"
                checked={showUrl}
                onChange={toggleShowUrl}
                style={rowDetailOptionStyle}
              />
              <RowDetailsOption
                testId="row-details-option-tooltips"
                title="Show tab tooltips"
                checked={showTabTooltip}
                onChange={toggleShowTabTooltip}
                style={rowDetailOptionStyle}
                details={
                  <div className="mt-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        {
                          field: 'title',
                          label: 'Title line limit',
                          id: tooltipTitleLinesId,
                          value:
                            normalizeTabTooltipTitleLines(tabTooltipTitleLines),
                          options: TAB_TOOLTIP_TITLE_LINES,
                          fullLabel: 'Full title',
                          onChange: selectTabTooltipTitleLines,
                        },
                        {
                          field: 'url',
                          label: 'URL line limit',
                          id: tooltipUrlLinesId,
                          value:
                            normalizeTabTooltipUrlLines(tabTooltipUrlLines),
                          options: TAB_TOOLTIP_URL_LINES,
                          fullLabel: 'Full URL',
                          onChange: selectTabTooltipUrlLines,
                        },
                      ].map((option) => (
                        <div key={option.field}>
                          <label
                            htmlFor={option.id}
                            style={controlDescriptionStyle}
                          >
                            {t(option.label)}
                          </label>
                          <select
                            id={option.id}
                            aria-describedby={tooltipLinesHintId}
                            data-testid={`tab-tooltip-${option.field}-lines`}
                            disabled={!showTabTooltip}
                            value={option.value}
                            onChange={(event) =>
                              option.onChange(
                                event.target.value === 'full'
                                  ? 'full'
                                  : Number(event.target.value),
                              )
                            }
                            className="mt-1 block w-full rounded-md border px-2 py-2 text-sm disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                            style={{
                              backgroundColor: uiColors.settingsDialogSurface,
                              color: uiColors.primaryText,
                              borderColor: rowDetailOptionStyle.borderColor,
                              outlineColor: uiColors.focusRing,
                              colorScheme: isDarkMode ? 'dark' : 'light',
                            }}
                          >
                            {option.options.map((lines) => (
                              <option key={lines} value={lines}>
                                {lines === 'full'
                                  ? t(option.fullLabel)
                                  : plural(lines, {
                                      one: '{count} line',
                                      other: '{count} lines',
                                    })}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                    <p
                      id={tooltipLinesHintId}
                      style={{ ...controlDescriptionStyle, marginTop: 6 }}
                    >
                      {t(
                        'Expand clipped text in the tooltip. Copy always keeps the complete title or URL.',
                      )}
                    </p>
                  </div>
                }
              />
            </div>
            <div
              className="settings-shared-preview"
              data-settings-preview="Highlight all active tabs|Mark duplicate tabs|Show tab icons|Show URLs|Show tab tooltips"
            >
              <TabDetailsPreview />
            </div>
          </SettingsPreviewLayout>
        </SettingsPanel>
        <SettingsPanel
          testId="settings-panel-search"
          sectionId="search"
          title="Search"
          description="Control how search starts and what stays visible while filtering."
          style={panelStyle}
        >
          <div className="settings-options">
            <SettingsSwitchOption
              testId="settings-search-preserve"
              title="Preserve search"
              description="Keep your query when you reopen Tab Manager."
              checked={preserveSearch}
              onChange={togglePreserveSearch}
              style={rowDetailOptionStyle}
            />
            <SettingsSwitchOption
              testId="settings-search-focus"
              title="Focus search on open"
              description="Place the cursor in search when the full view opens. Lite popups always focus search."
              checked={autoFocusSearch}
              onChange={toggleAutoFocusSearch}
              style={rowDetailOptionStyle}
            />
            {canSearchHistory && (
              <SettingsSwitchOption
                testId="settings-search-history"
                title="Include browser history in results"
                checked={searchHistory}
                onChange={toggleSearchHistory}
                style={rowDetailOptionStyle}
              />
            )}
            <SettingsSwitchOption
              testId="settings-search-result-menu"
              title="Show result menu in full-page view"
              description="Show matching tabs below search when Tab Manager is open in its own browser tab. Commands always remain available."
              checked={showSearchResultMenu}
              onChange={toggleShowSearchResultMenu}
              style={rowDetailOptionStyle}
            />
            <SettingsSwitchOption
              testId="settings-search-unmatched"
              title="Keep non-matching tabs visible"
              description="Keep unmatched tabs in view while you search."
              checked={showUnmatchedTab}
              onChange={toggleShowUnmatchedTab}
              style={rowDetailOptionStyle}
            />
          </div>
        </SettingsPanel>
        <SettingsPanel
          sectionId="popup-controls"
          testId="settings-panel-controls"
          title="Popup & controls"
          description="Configure the browser popup and application controls."
          style={panelStyle}
        >
          <SettingsPreviewLayout>
            <div className="settings-options">
              <h3 className="settings-subheading">{t('Toolbar')}</h3>
              <SettingsSwitchOption
                title="Keep toolbar visible"
                description="Always show the bottom-right toolbar."
                checked={!toolbarAutoHide}
                onChange={toggleAutoHide}
                style={rowDetailOptionStyle}
                containerAriaLabel="Toggle Always Show Toolbar"
              />
              <h3 className="settings-subheading">{t('Browser popup')}</h3>
              <SettingsSwitchOption
                title="Use lite popup mode"
                description={
                  isSafari
                    ? 'Quick search and tab actions. The full workspace and Settings open in a browser tab. Applies the next time you open the popup.'
                    : 'Quick search and tab actions. Organization and Settings open in the full view. Applies the next time you open the browser popup.'
                }
                checked={litePopupMode}
                onChange={toggleLitePopupMode}
                style={rowDetailOptionStyle}
                testId="settings-lite-popup-mode"
              />
              <div
                className="settings-option"
                style={rowDetailOptionStyle}
                data-testid="settings-action-tab-count-toggle-group"
                data-setting-search="Extension icon count"
              >
                <div className="settings-choice-row">
                  <div className="min-w-0">
                    <h5 style={controlTitleStyle}>
                      {t('Extension icon count')}
                    </h5>
                    <p style={controlDescriptionStyle}>
                      {t('Show a tab count on the browser extension icon.')}
                    </p>
                  </div>
                  <ToggleGroup
                    value={actionTabCountMode}
                    aria-label={t('Choose extension icon tab count mode')}
                    onChange={(nextMode) => {
                      if (!nextMode) {
                        return
                      }
                      selectActionTabCountMode(nextMode as ActionTabCountMode)
                    }}
                    style={toggleGroupPillStyle}
                  >
                    {actionTabCountOptions.map((option) => (
                      <ToggleButton
                        key={option.value}
                        value={option.value}
                        aria-label={t(
                          option.value === 'off'
                            ? 'Show extension icon count for off tabs'
                            : option.value === 'currentWindow'
                              ? 'Show extension icon count for this window tabs'
                              : 'Show extension icon count for all windows tabs',
                        )}
                        style={{
                          minWidth: 54,
                          ...(actionTabCountMode === option.value
                            ? selectedPillStyle
                            : unselectedPillStyle),
                        }}
                      >
                        {t(option.label)}
                      </ToggleButton>
                    ))}
                  </ToggleGroup>
                </div>
              </div>
              <h3 className="settings-subheading">{t('Keyboard feedback')}</h3>
              <SettingsSwitchOption
                title="Show shortcut hints"
                description="Show the shortcut and its action when a shortcut is pressed."
                checked={showShortcutHint}
                onChange={toggleShowShortcutHint}
                style={rowDetailOptionStyle}
              />
            </div>
            <div
              className="settings-shared-preview"
              data-settings-preview="Keep toolbar visible|Use lite popup mode|Extension icon count|Show shortcut hints"
            >
              <SettingsPopupPreview onClose={closeDialog} />
            </div>
          </SettingsPreviewLayout>
        </SettingsPanel>
      </SettingsNavigation>
      <div
        className="settings-footer"
        style={{ borderColor: panelStyle.borderColor }}
      >
        <div className="settings-footer-links">
          <SponsorButton />
          <FeedbackButton />
          <span className="text-xs opacity-65">
            v{browser.runtime.getManifest().version}
          </span>
        </div>
        <button type="button" className="settings-done" onClick={closeDialog}>
          {t('Done')}
        </button>
      </div>
    </Dialog>
  )
})
