import { getItemValues, type MatchSorterOptions } from 'match-sorter'

const normalizeSearchText = (text: string) =>
  text.normalize('NFC').toLowerCase()

type SearchKeys<T> = NonNullable<MatchSorterOptions<T>['keys']>

type FallbackSearch<T, F> = {
  getItem: (item: T) => F | undefined
  keys: SearchKeys<F>
  exactLabelKeys: SearchKeys<F>
}

const getMatch = <T>(
  item: T,
  text: string,
  words: string[],
  keys: SearchKeys<T>,
  exactLabelKeys: SearchKeys<T>,
) => {
  if (
    exactLabelKeys.some((key) =>
      getItemValues(item, key).some(
        (value) => normalizeSearchText(value) === text,
      ),
    )
  )
    return 'exact'
  const fields = keys.flatMap((key) =>
    getItemValues(item, key).map(normalizeSearchText),
  )
  if (words.every((word) => fields.some((field) => field.includes(word))))
    return 'partial'
}

/** Exact names precede literal partial matches, with the displayed language first in each tier. */
export const matchCommandItems = <T, F = T>(
  items: T[],
  query: string,
  keys: SearchKeys<T>,
  exactLabelKeys: SearchKeys<T> = [],
  fallback?: FallbackSearch<T, F>,
) => {
  const text = normalizeSearchText(query).trim()
  if (!text) return items
  const words = text.split(/\s+/)
  const exactMatches: T[] = []
  const fallbackExactMatches: T[] = []
  const partialMatches: T[] = []
  const fallbackPartialMatches: T[] = []
  for (const item of items) {
    const match = getMatch(item, text, words, keys, exactLabelKeys)
    if (match === 'exact') {
      exactMatches.push(item)
      continue
    }
    const fallbackItem = fallback?.getItem(item)
    const fallbackMatch =
      !fallback || fallbackItem === undefined
        ? undefined
        : getMatch(
            fallbackItem,
            text,
            words,
            fallback.keys,
            fallback.exactLabelKeys,
          )
    if (fallbackMatch === 'exact') fallbackExactMatches.push(item)
    else if (match === 'partial') partialMatches.push(item)
    else if (fallbackMatch === 'partial') fallbackPartialMatches.push(item)
  }
  return exactMatches.concat(
    fallbackExactMatches,
    partialMatches,
    fallbackPartialMatches,
  )
}
