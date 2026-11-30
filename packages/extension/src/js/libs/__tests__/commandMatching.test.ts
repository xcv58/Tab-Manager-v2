import { matchCommandItems, matchPaletteCommands } from '../commandMatching'

const commands = [
  { label: 'Sort tabs across windows', aliases: 'arrange' },
  { label: 'Move selected tabs', aliases: 'window group destination' },
  { label: 'Open Settings', aliases: 'preferences' },
]

it('matches command words in any order with the same ranking', () => {
  const keys = ['label', 'aliases']
  expect(matchCommandItems(commands, 'sort windows', keys)).toEqual([
    commands[0],
  ])
  expect(matchCommandItems(commands, 'windows sort', keys)).toEqual(
    matchCommandItems(commands, 'sort windows', keys),
  )
})

it('matches across labels and aliases, requiring every word', () => {
  expect(
    matchCommandItems(commands, 'move group', ['label', 'aliases']),
  ).toEqual([commands[1]])
  expect(
    matchCommandItems(commands, 'settings group', ['label', 'aliases']),
  ).toEqual([])
})

it('preserves original order for blank queries and equal ranks', () => {
  expect(matchCommandItems(commands, '  ', ['label'])).toBe(commands)
  const tied = [{ label: 'Move tabs' }, { label: 'Move tabs' }]
  expect(matchCommandItems(tied, 'move', ['label'])).toEqual(tied)
})

it('matches displayed labels with compatibility punctuation', () => {
  const items = [
    { label: 'Move selected tabs to…' },
    { label: '复制网址（以逗号分隔）' },
  ]
  for (const item of items) {
    expect(matchCommandItems(items, item.label, ['label'])).toEqual([item])
  }
})

const fileCommands = [
  { id: 'copy-format-selection', label: 'Copy as…', aliases: 'copy csv' },
  { id: 'export-selection', label: 'Export…', aliases: 'download save csv' },
]

it('prioritizes an exact command label containing format and operation words', () => {
  const edit = { id: 'edit-group', label: 'Edit group “Download CSV”' }
  expect(
    matchPaletteCommands([...fileCommands, edit], 'edit group "Download CSV"', [
      'label',
      'aliases',
    ]),
  ).toEqual({ items: [edit], autoHighlight: true })
})

it.each([
  'save to clipboard as CSV',
  'download group notes CSV',
  'CSV',
  'copy CSV TSV',
])('presents file actions without auto-selecting one for %s', (query) => {
  const result = matchPaletteCommands(fileCommands, query, ['label', 'aliases'])
  expect(result).toEqual({ items: fileCommands, autoHighlight: false })
})

it('auto-selects a full recognized shorthand', () => {
  expect(
    matchPaletteCommands(fileCommands, 'export CSV', ['label', 'aliases']),
  ).toEqual({ items: [fileCommands[1]], autoHighlight: true })
})

it('keeps deliberate selection for a fuzzy-only format result', () => {
  const tsv = {
    id: 'copy-tsv',
    label: 'Copy for spreadsheets (TSV)',
    fileFormat: 'tsv' as const,
  }
  expect(matchPaletteCommands([tsv], 'spread', ['label'])).toEqual({
    items: [tsv],
    autoHighlight: false,
  })
})
