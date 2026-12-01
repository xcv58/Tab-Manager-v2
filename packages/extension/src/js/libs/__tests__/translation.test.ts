import { getLanguageChoices } from '../language'

test('shows native language names plus their names in the browser language', () => {
  const english = getLanguageChoices('en-US')
  expect(english.browserLanguageName).toBe('English')
  expect(english.options.map(({ label }) => label)).toEqual([
    'English',
    'Español (Spanish)',
    '日本語 (Japanese)',
    '한국어 (Korean)',
    'Deutsch (German)',
    '简体中文 (Simplified Chinese)',
    '繁體中文 (Traditional Chinese)',
  ])
  const spanish = getLanguageChoices('es-MX')
  expect(spanish.options.find(({ value }) => value === 'es')?.label).toBe(
    'Español',
  )
  expect(spanish.options.find(({ value }) => value === 'ja')?.label).toBe(
    '日本語 (japonés)',
  )
  const french = getLanguageChoices('fr-CA')
  expect(french.browserLanguageName).toBe('anglais')
  expect(french.options.find(({ value }) => value === 'ja')?.label).toBe(
    '日本語 (japonais)',
  )
})

it.each([[null], [[]], [{ '{count} tabs': { one: '{count} tab' } }]])(
  'keeps English on startup and retries a malformed catalog on request: %j',
  async (catalog) => {
    const originalFetch = globalThis.fetch
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const valid = { '{count} tabs': { other: '{count} pestañas' } }
    const message = { one: '{count} tab', other: '{count} tabs' }
    const fetchCatalog = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => catalog })
      .mockResolvedValueOnce({ ok: true, json: async () => valid })
    globalThis.fetch = fetchCatalog

    try {
      jest.resetModules()
      const { getFailedLanguage, getTranslation, loadLanguage, plural } =
        await import('../translation')
      await loadLanguage('browser', 'es-MX')
      expect(getTranslation().language).toBe('en')
      expect(plural(2, message)).toBe('2 tabs')
      expect(getFailedLanguage()).toBe('es')
      await loadLanguage('browser', 'es-MX')
      expect(fetchCatalog).toHaveBeenCalledTimes(1)
      await loadLanguage('browser', 'es-MX', { retry: true })
      expect(getTranslation().language).toBe('es')
      expect(plural(2, message)).toBe('2 pestañas')
      expect(getFailedLanguage()).toBeUndefined()
    } finally {
      globalThis.fetch = originalFetch
      warn.mockRestore()
    }
  },
)

it('retains the active catalog on failure and ignores failures from superseded retries', async () => {
  const originalFetch = globalThis.fetch
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  let rejectRetry: (error: Error) => void
  const retryResponse = new Promise<Response>((_, reject) => {
    rejectRetry = reject
  })
  globalThis.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Settings: 'Ajustes' }),
    })
    .mockResolvedValueOnce({ ok: false, status: 404 })
    .mockReturnValueOnce(retryResponse)
  try {
    jest.resetModules()
    const { getFailedLanguage, isLanguageLoading, loadLanguage, t } =
      await import('../translation')
    await loadLanguage('es', 'en-US')
    await loadLanguage('ja', 'en-US')
    expect(t('Settings')).toBe('Ajustes')
    expect(document.documentElement.lang).toBe('es')
    expect(getFailedLanguage()).toBe('ja')

    const retry = loadLanguage('ja', 'en-US', { retry: true })
    expect(getFailedLanguage()).toBeUndefined()
    expect(isLanguageLoading()).toBe(true)
    await loadLanguage('en', 'en-US')
    rejectRetry!(new Error('late response'))
    await retry
    expect(isLanguageLoading()).toBe(false)
    expect(getFailedLanguage()).toBeUndefined()
    expect(document.documentElement.lang).toBe('en')
  } finally {
    globalThis.fetch = originalFetch
    warn.mockRestore()
  }
})
