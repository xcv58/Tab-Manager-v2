import React from 'react'
import { isSafari } from 'libs/browserCapabilities'
import { observer } from 'mobx-react-lite'
import Hotkeys from './Hotkeys'
import { getDescription } from 'stores/ShortcutStore'
import { useStore } from 'components/hooks/useStore'
import { useAppTheme } from 'libs/appTheme'
import { matchesShortcutSearch } from 'libs/shortcutLabel'
import { normalizeSearchText } from 'libs/searchMatching'
import { englishTranslation, t } from 'libs/translation'

const matchesDescription = (description: string, query: string) =>
  normalizeSearchText(description.normalize('NFKC')).includes(query)

export default observer((props: { search: string }) => {
  const { search } = props
  const theme = useAppTheme()
  const { shortcutStore } = useStore()
  const { shortcuts } = shortcutStore

  const content = shortcuts
    .map(([keys, , description]) => ({
      keys,
      description,
      label: getDescription(description),
    }))
    .filter(
      ({ keys, description, label }) =>
        matchesDescription(label, search) ||
        matchesShortcutSearch(keys, search) ||
        matchesDescription(
          getDescription(description, englishTranslation),
          search,
        ),
    )
    .map(({ keys, label }, i) => {
      const action = shortcutStore.getHelpAction?.(keys)
      return (
        <tr key={i}>
          <td
            style={{
              padding: '8px 16px',
              verticalAlign: 'top',
              borderBottom: '1px solid var(--table-border, rgba(0,0,0,0.12))',
            }}
          >
            {label}
            {action && (
              <div className="mt-1 text-xs opacity-70">
                {t(action.disabledReason || action.label)}
              </div>
            )}
          </td>
          <Hotkeys keys={keys} />
          <td className="shortcut-run-cell">
            {action && (
              <button
                type="button"
                disabled={!!action.disabledReason}
                aria-label={t('Run: {action}', { action: t(action.label) })}
                title={t(action.disabledReason || action.label)}
                className="shortcut-run-button"
                style={
                  action.danger
                    ? {
                        color:
                          theme.mode === 'dark'
                            ? theme.palette.danger.hoverColor
                            : theme.palette.danger.activeColor,
                      }
                    : undefined
                }
                onClick={() => void shortcutStore.runHelpAction(keys)}
              >
                {t('Run')}
              </button>
            )}
          </td>
        </tr>
      )
    })
  if (!content.length) {
    return (
      <div
        role="alert"
        style={{
          padding: '6px 16px',
          borderRadius: 4,
          backgroundColor: 'var(--alert-error-bg, #fdeded)',
          color: 'var(--alert-error-text, #5f2120)',
          fontSize: '0.875rem',
        }}
      >
        {t('No shortcut found')}
      </div>
    )
  }
  return (
    <>
      {shortcutStore.helpContext && (
        <p className="mb-3 text-sm" data-testid="shortcut-help-context">
          {shortcutStore.helpContext}
        </p>
      )}
      <p className="mb-4 text-sm">
        {t(
          isSafari
            ? 'When Safari is active, Control+W opens the popup. Control+T opens or focuses the Tab Manager window, or returns focus to the browser window. Control+O opens Tab Manager in a browser tab. Option+B cycles through recently used tabs. Customize these shortcuts in Safari Extension Settings. Press Vim keys in sequence. Uppercase means Shift.'
            : 'To move tabs, select them, focus the destination tab or window, then use a move shortcut. Vim keys are pressed in sequence; uppercase means Shift.',
        )}
      </p>
      <table
        className="shortcut-help-table"
        style={{ width: '100%', borderCollapse: 'collapse', fontSize: '1rem' }}
      >
        <thead className="text-xs">
          <tr>
            <th
              style={{
                padding: '8px 16px',
                textAlign: 'left',
                fontWeight: 600,
                width: '48%',
                borderBottom: '2px solid var(--table-border, rgba(0,0,0,0.12))',
              }}
            >
              {t('Action')}
            </th>
            <th
              style={{
                padding: '8px 16px',
                textAlign: 'left',
                fontWeight: 600,
                borderBottom: '2px solid var(--table-border, rgba(0,0,0,0.12))',
              }}
            >
              {t('Hotkey(s)')}
            </th>
            <th className="shortcut-run-cell whitespace-nowrap">
              {t('Run action')}
            </th>
          </tr>
        </thead>
        <tbody>{content}</tbody>
      </table>
    </>
  )
})
