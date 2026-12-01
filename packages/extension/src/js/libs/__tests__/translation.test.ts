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
  'falls back to English for a malformed catalog and allows retry: %j',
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
      const { getTranslation, loadLanguage, plural } =
        await import('../translation')
      await loadLanguage('es', 'en-US')
      expect(getTranslation().language).toBe('en')
      expect(plural(2, message)).toBe('2 tabs')
      await loadLanguage('es', 'en-US')
      expect(getTranslation().language).toBe('es')
      expect(plural(2, message)).toBe('2 pestañas')
    } finally {
      globalThis.fetch = originalFetch
      warn.mockRestore()
    }
  },
)
