/// <reference lib="es2021.intl" />

export const LANGUAGE_NAMES = {
  en: 'English',
  es: 'Español',
  ja: '日本語',
  ko: '한국어',
  de: 'Deutsch',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
} as const

export type Language = keyof typeof LANGUAGE_NAMES
export type LanguagePreference = Language | 'browser'
export const DEFAULT_LANGUAGE_PREFERENCE = 'browser'

export const normalizeLanguagePreference = (
  value: unknown,
): LanguagePreference =>
  typeof value === 'string' &&
  Object.prototype.hasOwnProperty.call(LANGUAGE_NAMES, value)
    ? (value as Language)
    : DEFAULT_LANGUAGE_PREFERENCE

export const resolveLanguage = (locale: string): Language => {
  const [language, ...subtags] = locale
    .toLowerCase()
    .replace(/_/g, '-')
    .split('-')
  if (language === 'zh') {
    if (subtags.includes('hans')) return 'zh-Hans'
    if (subtags.includes('hant')) return 'zh-Hant'
    return subtags.some((subtag) => ['tw', 'hk', 'mo'].includes(subtag))
      ? 'zh-Hant'
      : 'zh-Hans'
  }
  const supported = normalizeLanguagePreference(language)
  return supported === 'browser' ? 'en' : supported
}

export const getLanguageChoices = (browserLocale = 'en') => {
  const locale = browserLocale.replace(/_/g, '-')
  const options = { type: 'language' } as const
  let names: Intl.DisplayNames
  try {
    names = new Intl.DisplayNames([locale, 'en'], options)
  } catch {
    names = new Intl.DisplayNames('en', options)
  }
  const displayLocale = names.resolvedOptions().locale
  const browserLanguageName =
    names.of(resolveLanguage(browserLocale)) || LANGUAGE_NAMES.en
  return {
    browserLanguageName,
    options: Object.entries(LANGUAGE_NAMES).map(([value, nativeName]) => {
      const browserName = names.of(value)
      const showBrowserName =
        browserName && browserName.toLowerCase() !== nativeName.toLowerCase()
      return {
        value,
        label: showBrowserName ? `${nativeName} (${browserName})` : nativeName,
        lang: showBrowserName ? displayLocale : value,
      }
    }),
  }
}
