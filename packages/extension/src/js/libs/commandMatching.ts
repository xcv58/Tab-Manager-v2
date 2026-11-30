import { getItemValues, type MatchSorterOptions } from 'match-sorter'

const normalizeSearchText = (text: string) =>
  text.normalize('NFC').toLowerCase()

/** Filter by literal words across the searchable fields in display order. */
export const matchCommandItems = <T>(
  items: T[],
  query: string,
  keys: NonNullable<MatchSorterOptions<T>['keys']>,
) => {
  const text = normalizeSearchText(query).trim()
  if (!text) return items
  const words = text.split(/\s+/)
  return items.filter((item) => {
    const fields = keys.flatMap((key) =>
      getItemValues(item, key).map(normalizeSearchText),
    )
    return words.every((word) => fields.some((field) => field.includes(word)))
  })
}
