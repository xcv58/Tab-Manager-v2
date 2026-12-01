import React from 'react'
import { createRoot } from 'react-dom/client'
import { reaction } from 'mobx'
import { useTranslation } from 'components/hooks/useTranslation'
import LanguageLoadingStatus from 'components/LanguageLoadingStatus'
import { getTranslation, loadLanguage } from 'libs/translation'
import type Store from 'stores'
import '../../css/popup.css'
import '@pigment-css/react/styles.css'

// Safari's separate popup-type window has no working native Reload command.
// Keep the familiar page shortcut distinct from Control+R (reload tabs).
document.addEventListener(
  'keydown',
  (event) => {
    if (
      event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'r'
    ) {
      event.preventDefault()
      location.reload()
    }
  },
  true,
)

const root = createRoot(document.getElementById('app-container')!)
function StartupError({ message }: { message: string }) {
  const { t } = useTranslation()
  return (
    <div className="p-6 text-sm" role="alert">
      <h1 className="mb-3 text-lg font-bold">
        {t('Tab Manager could not open')}
      </h1>
      <p className="mb-3">{t(message)}</p>
      <button
        className="rounded border px-3 py-2"
        onClick={() => location.reload()}
      >
        {t('Try again')}
      </button>
      <LanguageLoadingStatus />
    </div>
  )
}
class SafariBoundary extends React.Component<
  React.PropsWithChildren,
  { error: string }
> {
  state = { error: '' }
  static getDerivedStateFromError(error: Error) {
    return { error: error.message }
  }
  render() {
    return this.state.error ? (
      <StartupError message={this.state.error} />
    ) : (
      this.props.children
    )
  }
}
void Promise.resolve()
  // Catch module initialization failures in StartupError before mounting App.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  .then(() => require('components/App').default)
  .then((App) => {
    // Keep store initialization inside the same guarded startup sequence.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { store } = require('components/hooks/useStore') as { store: Store }
    // popupFocus imports the browser adapter too; keep its initialization guarded.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { installSafariPopupFocus } = require('./popupFocus')
    installSafariPopupFocus(store)
    const { searchStore, userStore, windowStore } = store
    reaction(
      () => getTranslation().language,
      () => {
        // Safari's generated titles are part of the live search index.
        if (
          !searchStore.queryActive ||
          !windowStore.tabs.some((tab) => tab.titleUnavailable)
        )
          return
        if (!userStore.showUnmatchedTab)
          windowStore.repackLayout('search-change')
        searchStore.clearFilteredFocusedTab()
      },
    )
    root.render(
      <SafariBoundary>
        <App />
      </SafariBoundary>,
    )
  })
  .catch((error) => {
    void loadLanguage('browser', navigator.language)
    root.render(<StartupError message={error.message} />)
  })
