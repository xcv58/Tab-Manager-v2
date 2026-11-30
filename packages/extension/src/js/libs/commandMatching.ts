import {
  getItemValues,
  matchSorter,
  type MatchSorterOptions,
} from 'match-sorter'
import { getTabFileFormatCodes, type TabFileFormat } from './tabExport'
import { normalizeSearchText } from './searchMatching'
import { t } from './translation'

const normalizeWidth = (text: string) => text.normalize('NFKC')
const aliases = (text: string) => text.split(',').map((name) => name.trim())

export const spreadsheetNames = () =>
  aliases(t('spreadsheet, spreadsheets, Excel, Sheets'))

const containsAlias = (query: string, names: string[]) => {
  const text = normalizeSearchText(normalizeWidth(query))
  // Latin aliases need word boundaries. CJK words can touch a particle or verb.
  const words = (value: string) =>
    ` ${value.replace(/[^a-z0-9]+/g, ' ').trim()} `
  const queryWords = words(text)
  return names.some((name) => {
    const term = normalizeSearchText(normalizeWidth(name))
    return (
      term &&
      (/^[a-z]/.test(term)
        ? queryWords.includes(words(term))
        : text.includes(term))
    )
  })
}

export const getPaletteFormatCodes = (query: string): TabFileFormat[] => {
  const codes = getTabFileFormatCodes(query)
  if (codes.length) return codes
  return containsAlias(query, spreadsheetNames()) ? ['tsv'] : []
}

/** Match every word independently, so query order does not change results. */
export const matchCommandItems = <T>(
  items: T[],
  query: string,
  keys: MatchSorterOptions<T>['keys'],
) => {
  const terms = normalizeWidth(query).trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return items
  const normalizedKeys = keys?.map((key) => {
    const getValues = (item: T) => getItemValues(item, key).map(normalizeWidth)
    return typeof key === 'object' ? { ...key, key: getValues } : getValues
  })
  const ranks = terms.map(
    (term) =>
      new Map(
        matchSorter(items, term, {
          keys: normalizedKeys,
          baseSort: (a, b) => a.index - b.index,
        }).map((item, index) => [item, index]),
      ),
  )
  // Stable ties retain the command/section order supplied by the store.
  return items
    .filter((item) => ranks.every((rank) => rank.has(item)))
    .sort(
      (a, b) =>
        ranks.reduce((sum, rank) => sum + rank.get(a)!, 0) -
        ranks.reduce((sum, rank) => sum + rank.get(b)!, 0),
    )
}

const fileActions = {
  'copy-format-selection': {
    aliases: 'copy, clipboard',
    templates: ['Copy as {format}', 'Copy for {format}'],
  },
  'export-selection': {
    aliases: 'export, download, save',
    templates: ['Export {format}'],
  },
} as const

const normalizeLabel = (text: string) =>
  normalizeSearchText(normalizeWidth(text))
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim()
    .replace(/\s+/g, ' ')

const normalizeShorthand = (text: string) => {
  const label = normalizeLabel(text)
  // Spaces between a format code and CJK text are optional.
  return /[ぁ-ヿ㐀-鿿가-힣]/.test(label) ? label.replace(/ /g, '') : label
}

const matchesFileShorthand = (
  command: (typeof fileActions)[keyof typeof fileActions],
  query: string,
  format: TabFileFormat,
) => {
  const names = format === 'tsv' ? [format, ...spreadsheetNames()] : [format]
  const verbs = aliases(t(command.aliases))

  return names.some(
    (name) =>
      verbs.some(
        (verb) =>
          normalizeShorthand(`${verb} ${name}`) === query ||
          normalizeShorthand(`${name} ${verb}`) === query,
      ) ||
      command.templates.some(
        (template) =>
          normalizeShorthand(t(template, { format: name })) === query,
      ),
  )
}

export const matchPaletteCommands = <
  T extends { id: string; label: string; fileFormat?: TabFileFormat },
>(
  items: T[],
  query: string,
  keys: MatchSorterOptions<T>['keys'],
): { items: T[]; autoHighlight: boolean } => {
  const label = normalizeLabel(query)
  const choosingFormat = items.some((command) => command.fileFormat)
  if (!label) return { items, autoHighlight: !choosingFormat }

  // User-provided titles are part of the displayed label, not shorthand.
  const exact = items.filter(
    (command) => normalizeLabel(command.label) === label,
  )
  if (exact.length) return { items: exact, autoHighlight: exact.length === 1 }

  const formats = getPaletteFormatCodes(query)
  if (choosingFormat) {
    const matches = formats.length
      ? items.filter((command) => formats.includes(command.fileFormat))
      : matchCommandItems(items, query, keys)
    return {
      items: matches,
      autoHighlight: formats.length === 1 && matches.length === 1,
    }
  }

  const actions = formats.length
    ? items.filter((command) =>
        Object.prototype.hasOwnProperty.call(fileActions, command.id),
      )
    : []
  if (actions.length) {
    if (formats.length === 1) {
      const shorthand = normalizeShorthand(query)
      const direct = actions.filter((command) =>
        matchesFileShorthand(
          fileActions[command.id as keyof typeof fileActions],
          shorthand,
          formats[0],
        ),
      )
      if (direct.length === 1) return { items: direct, autoHighlight: true }
    }

    const matches = matchCommandItems(items, query, keys)
    return {
      items: [
        ...actions,
        ...matches.filter((command) => !actions.includes(command)),
      ],
      autoHighlight: false,
    }
  }

  return { items: matchCommandItems(items, query, keys), autoHighlight: true }
}
