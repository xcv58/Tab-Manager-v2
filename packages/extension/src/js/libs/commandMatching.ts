import { getItemValues, type MatchSorterOptions } from 'match-sorter'

const normalizeSearchText = (text: string) =>
  text.normalize('NFC').toLowerCase()

type SearchKeys<T> = NonNullable<MatchSorterOptions<T>['keys']>

/** Promote exact command names and keep other literal matches in order. */
export const matchCommandItems = <T>(
  items: T[],
  query: string,
  keys: SearchKeys<T>,
  exactLabelKeys: SearchKeys<T> = [],
) => {
  const text = normalizeSearchText(query).trim()
  if (!text) return items
  const words = text.split(/\s+/)
  const exactMatches: T[] = []
  const partialMatches: T[] = []
  for (const item of items) {
    const exactMatch = exactLabelKeys.some((key) =>
      getItemValues(item, key).some(
        (value) => normalizeSearchText(value) === text,
      ),
    )
    if (exactMatch) {
      exactMatches.push(item)
      continue
    }
    const fields = keys.flatMap((key) =>
      getItemValues(item, key).map(normalizeSearchText),
    )
    if (words.every((word) => fields.some((field) => field.includes(word)))) {
      partialMatches.push(item)
    }
  }
  return exactMatches.concat(partialMatches)
}
