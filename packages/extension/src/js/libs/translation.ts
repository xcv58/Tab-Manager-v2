import { observable, observe, runInAction } from 'mobx'
import {
  resolveLanguage,
  type Language,
  type LanguagePreference,
} from './language'

type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & {
  other: string
}
type Catalog = Record<string, string | PluralForms>
type Values = Record<string, string | number>
type PluralMessage = { one: string; other: string }

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const isCatalog = (value: unknown): value is Catalog =>
  isObject(value) &&
  Object.values(value).every(
    (message) =>
      typeof message === 'string' ||
      (isObject(message) &&
        typeof message.other === 'string' &&
        Object.values(message).every((form) => typeof form === 'string')),
  )

const createTranslation = (language: Language, catalog: Catalog = {}) => {
  let numbers: Intl.NumberFormat | undefined
  let compactNumbers: Intl.NumberFormat | undefined
  let plurals: Intl.PluralRules | undefined
  const interpolate = (message: string, values?: Values) =>
    values
      ? message.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
          const value = values[name]
          return typeof value === 'number'
            ? (numbers ??= new Intl.NumberFormat(language)).format(value)
            : (value ?? placeholder)
        })
      : message

  return {
    language,
    formatCompactNumber: (count: number) => {
      const formatted = (compactNumbers ??= new Intl.NumberFormat(language, {
        notation: 'compact',
        maximumFractionDigits: 1,
      })).format(count)
      return language === 'en' ? formatted.toLowerCase() : formatted
    },
    t: (message: string, values?: Values) => {
      const translated = catalog[message]
      return interpolate(
        typeof translated === 'string' ? translated : message,
        values,
      )
    },
    plural: (count: number, message: PluralMessage, values?: Values) => {
      const translated = catalog[message.other]
      const forms = typeof translated === 'object' ? translated : undefined
      const rule =
        forms && (plurals ??= new Intl.PluralRules(language)).select(count)
      const template = forms
        ? (forms[rule || 'other'] ?? forms.other)
        : count === 1
          ? message.one
          : message.other
      return interpolate(template, { count, ...values })
    },
  }
}

export const englishTranslation = createTranslation('en')
const active = observable.box(englishTranslation, { deep: false })
type CatalogRequest = { status: 'loading' | 'failed'; language: Language }
const catalogRequest = observable.box<CatalogRequest | undefined>(undefined, {
  deep: false,
})
const translations = new Map<Language, ReturnType<typeof createTranslation>>([
  ['en', englishTranslation],
])
const catalogTimeoutMs = 10_000
let pending:
  | {
      language: Language
      controller: AbortController
      result: Promise<void>
    }
  | undefined

export const getTranslation = () => active.get()
export const isLanguageLoading = () =>
  catalogRequest.get()?.status === 'loading'
export const getFailedLanguage = () => {
  const request = catalogRequest.get()
  return request?.status === 'failed' ? request.language : undefined
}
export const subscribeTranslation = (listener: () => void) =>
  observe(active, listener)

export const t = (message: string, values?: Values) =>
  active.get().t(message, values)
export const plural = (
  count: number,
  message: PluralMessage,
  values?: Values,
) => active.get().plural(count, message, values)

export const loadLanguage = (
  preference: LanguagePreference,
  browserLocale: string,
  { retry = false } = {},
) => {
  const language =
    preference === 'browser' ? resolveLanguage(browserLocale) : preference
  if (pending?.language === language) return pending.result
  // Settings can be reapplied after an unrelated preference changes.
  if (!retry && getFailedLanguage() === language) return
  pending?.controller.abort()
  pending = undefined

  const apply = (translation: ReturnType<typeof createTranslation>) => {
    if (typeof document !== 'undefined')
      document.documentElement.lang = translation.language
    runInAction(() => {
      active.set(translation)
      catalogRequest.set(undefined)
    })
  }
  const cached = translations.get(language)
  if (cached) return apply(cached)

  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), catalogTimeoutMs)
  const result = Promise.resolve()
    .then(() => fetch(`locale-${language}.json`, { signal: controller.signal }))
    .then((response) => {
      if (!response.ok)
        throw new Error(`Locale request failed (${response.status})`)
      return response.json() as Promise<unknown>
    })
    .then((catalog) => {
      if (pending?.controller !== controller) return
      if (!isCatalog(catalog)) throw new Error('Invalid locale catalog')
      const translation = createTranslation(language, catalog)
      translations.set(language, translation)
      pending = undefined
      apply(translation)
    })
    .catch((error) => {
      if (pending?.controller !== controller) return
      pending = undefined
      console.warn(`Could not load the ${language} translation`, error)
      runInAction(() => catalogRequest.set({ status: 'failed', language }))
    })
    .finally(() => clearTimeout(deadline))
  pending = { language, controller, result }
  runInAction(() => catalogRequest.set({ status: 'loading', language }))
  return result
}
