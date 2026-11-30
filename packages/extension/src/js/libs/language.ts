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
