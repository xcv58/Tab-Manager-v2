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
