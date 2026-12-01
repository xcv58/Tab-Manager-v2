import React from 'react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { act, render, screen } from '@testing-library/react'
import { useStore } from 'components/hooks/useStore'
import { loadLanguage } from 'libs/translation'
import ShortcutStore from 'stores/ShortcutStore'
import Help from '../Help'

jest.mock('components/hooks/useStore', () => ({ useStore: jest.fn() }))

const mockUseStore = useStore as jest.Mock

it('finds dynamic shortcuts by English, Japanese, and their displayed keys', async () => {
  const japanese = JSON.parse(
    readFileSync(join(__dirname, '../../../locales/ja.json'), 'utf8'),
  )
  const originalFetch = globalThis.fetch
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => japanese,
  })
  try {
    await loadLanguage('ja', 'en-US')
    const { shortcuts } = new ShortcutStore({
      windowStore: { getDuplicateTabsToRemoveCount: () => 2 },
      searchStore: { typing: true },
    } as any)
    mockUseStore.mockReturnValue({ shortcutStore: { shortcuts } })

    const { rerender } = render(<Help search="duplicate" />)
    const duplicateLabel = '重複したタブ 2 件を閉じる'
    expect(screen.getByText(duplicateLabel)).toBeVisible()
    expect(screen.getByText('Ctrl+Shift+C')).toBeVisible()
    rerender(<Help search="重複" />)
    expect(screen.getByText(duplicateLabel)).toBeVisible()
    rerender(<Help search="ctrl+shift+c" />)
    expect(screen.getByText(duplicateLabel)).toBeVisible()
    rerender(<Help search="go to tab list" />)
    expect(screen.getByText(japanese['Go to tab list'])).toBeVisible()
  } finally {
    act(() => {
      loadLanguage('en', 'en-US')
    })
    globalThis.fetch = originalFetch
  }
})
