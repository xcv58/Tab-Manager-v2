import { Page, ChromiumBrowserContext } from 'playwright'
import { test, expect } from '@playwright/test'
import {
  TAB_QUERY,
  WINDOW_CARD_QUERY,
  URLS,
  CLOSE_PAGES,
  closeCurrentWindowTabsExceptActive,
  getToolbarPopupURL,
  IntegrationFixtureServer,
  initBrowserWithExtension,
  openPages,
  groupTabsByUrl,
  startIntegrationFixtureServer,
  waitForDefaultExtensionView,
  waitForTestId,
} from '../util'

let page: Page
let browserContext: ChromiumBrowserContext
let extensionURL: string
let fixtureServer: IntegrationFixtureServer

const snapShotOptions = { maxDiffPixelRatio: 0.18, threshold: 0.2 }

type ActiveElementState = {
  testId: string
  ariaLabel: string
  tagName: string
  type: string
  rowTestId: string
}

const readActiveElementState = async (
  page: Page,
): Promise<ActiveElementState> =>
  await page.evaluate(() => {
    const node = document.activeElement as HTMLElement | null
    const row = node?.closest('[data-testid^="tab-row-"]')
    return {
      testId: node?.getAttribute('data-testid') || '',
      ariaLabel: node?.getAttribute('aria-label') || '',
      tagName: node?.tagName || '',
      type: node?.getAttribute('type') || '',
      rowTestId: row?.getAttribute('data-testid') || '',
    }
  })

const pressTabUntil = async (
  page: Page,
  predicate: (state: ActiveElementState) => boolean,
  { maxSteps = 40 }: { maxSteps?: number } = {},
) => {
  let state = await readActiveElementState(page)
  if (predicate(state)) {
    return state
  }

  for (let index = 0; index < maxSteps; index += 1) {
    await page.keyboard.press('Tab')
    await page.waitForTimeout(50)
    state = await readActiveElementState(page)
    if (predicate(state)) {
      return state
    }
  }

  throw new Error('Unable to focus requested control by Tab navigation')
}

test.describe('The Extension page should', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(60000)
  test.beforeAll(async () => {
    fixtureServer = await startIntegrationFixtureServer()
    // Parallel desktop windows can dismiss another suite's hover tooltip.
    const init = await initBrowserWithExtension({ headless: true })
    browserContext = init.browserContext
    extensionURL = init.extensionURL
    page = init.page
  })

  test.afterAll(async () => {
    await browserContext?.close()
    await fixtureServer?.close()
    browserContext = null
    page = null
    extensionURL = ''
  })

  test.beforeEach(async () => {
    if (!extensionURL) {
      console.error('Invalid extensionURL', { extensionURL })
    }
    await page.bringToFront()
    await page.goto(extensionURL)
    await page.evaluate(async () => {
      await chrome.storage.local.clear()
      if (chrome.storage.sync?.clear) {
        await chrome.storage.sync.clear()
      }
    })
    await page.goto(extensionURL)
    await CLOSE_PAGES(browserContext)
    await closeCurrentWindowTabsExceptActive(page, extensionURL)
    await page.goto(extensionURL)
    await waitForDefaultExtensionView(page)
  })

  test.afterEach(async () => {
    await CLOSE_PAGES(browserContext)
  })

  test('render search history and no-results states', async () => {
    await openPages(browserContext, [
      'https://pinboard.in/',
      'https://nextjs.org/',
      'https://duckduckgo.com/',
    ])
    await CLOSE_PAGES(browserContext)
    await page.bringToFront()
    await page.reload()
    await page.waitForTimeout(700)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInput).toBeVisible()
    await searchInput.fill('pinboard')
    await page.waitForTimeout(700)
    const historyDivider = page
      .locator('[role="option"]')
      .filter({ hasText: 'History' })
      .first()
    await expect(historyDivider).toBeVisible()
    const historyList = page.locator('[role="listbox"] ul').first()
    const historyListShot = await historyList.screenshot()
    expect(historyListShot).toMatchSnapshot('search-history-list-medium.png', {
      maxDiffPixelRatio: 0.12,
      threshold: 0.2,
    })

    await searchInput.fill('zzzz-no-results-state')
    await page.waitForTimeout(500)
    await expect(page.locator('[role="option"]')).toHaveCount(0)
    const noResultsInputShot = await searchInput.screenshot()
    expect(noResultsInputShot).toMatchSnapshot(
      'search-no-results-input-state.png',
      {
        maxDiffPixelRatio: 0.12,
        threshold: 0.2,
      },
    )
  })

  test('use a history-only contiguous match for both search surfaces', async () => {
    await page.evaluate(async () => {
      const settings = {
        query: '',
        searchHistory: true,
        showSearchResultMenu: true,
        showUnmatchedTab: false,
        showUrl: true,
      }
      await chrome.storage.local.set(settings)
      await chrome.storage.sync?.set?.(settings)
    })
    await page.reload()
    await page.waitForTimeout(700)

    const fuzzyTitle =
      'Planning Hub Analysis Search Engineering Knowledge Explorer Yesterday'
    const fuzzyUrl = `data:text/html,<title>${encodeURIComponent(fuzzyTitle)}</title>`
    const historyUrl = `${fixtureServer.baseUrl}/phasekey?title=Phasekey%20History`
    const [, historyPage] = await openPages(browserContext, [
      fuzzyUrl,
      historyUrl,
    ])
    await historyPage.close()
    await page.bringToFront()
    await page.reload()
    await page.waitForTimeout(700)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await searchInput.fill('phasekey')
    await page.waitForTimeout(900)

    const fuzzyFullPageRow = page
      .locator('[data-testid^="tab-row-"]')
      .filter({ hasText: fuzzyTitle })
    await expect(fuzzyFullPageRow).toHaveCount(0)

    const options = page.locator('[role="option"]')
    await expect(options.filter({ hasText: 'Phasekey History' })).toBeVisible()
    expect((await options.allTextContents()).join(' ')).not.toContain(
      fuzzyTitle,
    )
  })

  test('ignore hidden history when selecting the full-page match phase', async () => {
    await page.evaluate(async () => {
      const settings = {
        query: '',
        searchHistory: true,
        showSearchResultMenu: false,
        showUnmatchedTab: false,
        showUrl: true,
      }
      await chrome.storage.local.set(settings)
      await chrome.storage.sync?.set?.(settings)
    })
    await page.reload()
    await page.waitForTimeout(700)

    const fuzzyTitle =
      'Planning Hub Analysis Search Engineering Knowledge Explorer Yesterday'
    const fuzzyUrl = `data:text/html,<title>${encodeURIComponent(fuzzyTitle)}</title>`
    const historyUrl = `${fixtureServer.baseUrl}/phasekey?title=Phasekey%20History`
    const [, historyPage] = await openPages(browserContext, [
      fuzzyUrl,
      historyUrl,
    ])
    await historyPage.close()
    await page.bringToFront()
    await page.reload()
    await page.waitForTimeout(700)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await searchInput.fill('phasekey')
    await page.waitForTimeout(900)

    const fuzzyFullPageRow = page
      .locator('[data-testid^="tab-row-"]')
      .filter({ hasText: fuzzyTitle })
    await expect(fuzzyFullPageRow).toBeVisible()
    await expect(
      fuzzyFullPageRow.locator('[data-search-highlight="fuzzy"]').first(),
    ).toBeVisible()
    await expect(page.locator('[role="option"]')).toHaveCount(0)
  })

  test('prefer contiguous full-page matches and fall back to fuzzy matching', async () => {
    await page.evaluate(async () => {
      const settings = {
        query: '',
        showSearchResultMenu: false,
        showUnmatchedTab: false,
      }
      await chrome.storage.local.set(settings)
      await chrome.storage.sync?.set?.(settings)
    })
    await page.reload()
    await page.waitForTimeout(700)

    const titles = [
      'Daily Interesting Science Course',
      'Project DISC Notes',
      'Discord Guide',
    ]
    await openPages(browserContext, [
      'data:text/html,<title>Daily%20Interesting%20Science%20Course</title>',
      'data:text/html,<title>Project%20DISC%20Notes</title>',
      'data:text/html,<title>Discord%20Guide</title>',
    ])
    await page.bringToFront()
    await page.waitForTimeout(800)
    await page.reload()
    await page.waitForTimeout(700)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    const visibleRows = page.locator('[data-testid^="tab-row-"]')
    const readVisibleTitles = async () =>
      (await visibleRows.allTextContents())
        .map((text) => titles.find((title) => text.includes(title)))
        .filter(Boolean)

    await searchInput.fill('disc')
    await page.waitForTimeout(700)

    await expect
      .poll(readVisibleTitles)
      .toEqual(['Project DISC Notes', 'Discord Guide'])
    await expect(page.locator('[role="option"]')).toHaveCount(0)
    const discordRow = visibleRows.filter({ hasText: 'Discord Guide' })
    await expect(
      discordRow.locator('[data-search-highlight="contiguous"]').first(),
    ).toHaveText('Disc')

    await searchInput.fill('dsc')
    await page.waitForTimeout(700)

    await expect.poll(readVisibleTitles).toEqual(titles)
    const dailyRow = visibleRows.filter({
      hasText: 'Daily Interesting Science Course',
    })
    await expect(
      dailyRow.locator('[data-search-highlight="fuzzy"]').first(),
    ).toBeVisible()
  })

  test('apply adaptive matching and relevance ranking in the result menu', async () => {
    await page.evaluate(async () => {
      const settings = {
        query: '',
        showSearchResultMenu: true,
        showUnmatchedTab: true,
      }
      await chrome.storage.local.set(settings)
      await chrome.storage.sync?.set?.(settings)
    })
    await page.reload()
    await page.waitForTimeout(700)

    await openPages(browserContext, [
      'data:text/html,<title>Daily%20Interesting%20Science%20Course</title>',
      'data:text/html,<title>Project%20DISC%20Notes</title>',
      'data:text/html,<title>Discord%20Guide</title>',
    ])
    await page.bringToFront()
    await page.waitForTimeout(800)
    await page.reload()
    await page.waitForTimeout(700)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    const options = page.locator('[role="option"]')

    await searchInput.fill('disc')
    await page.waitForTimeout(700)

    await expect.poll(() => options.count()).toBeGreaterThanOrEqual(2)
    const contiguousOptionTexts = await options.allTextContents()
    expect(contiguousOptionTexts[0]).toContain('Discord Guide')
    expect(contiguousOptionTexts[1]).toContain('Project DISC Notes')
    expect(contiguousOptionTexts.join(' ')).not.toContain(
      'Daily Interesting Science Course',
    )

    await searchInput.fill('dsc')
    await page.waitForTimeout(700)

    await expect.poll(() => options.count()).toBeGreaterThanOrEqual(3)
    const fuzzyOption = options.filter({
      hasText: 'Daily Interesting Science Course',
    })
    await expect(fuzzyOption.first()).toBeVisible()
    await expect(
      fuzzyOption.first().locator('[data-search-highlight="fuzzy"]').first(),
    ).toBeVisible()
  })

  test('show grouped search context even when the query matches only the tab title', async () => {
    await page.evaluate(async () => {
      await chrome.storage.local.set({
        query: '',
        showUnmatchedTab: true,
      })
    })
    await page.reload()
    await page.waitForTimeout(700)

    const alphaUrl =
      'data:text/html,<title>Alpha%20Guide</title>alpha-group-search'
    const betaUrl =
      'data:text/html,<title>Beta%20Guide</title>beta-group-search'
    await openPages(browserContext, [alphaUrl, betaUrl])
    await page.bringToFront()
    await page.waitForTimeout(800)

    const groupId = await groupTabsByUrl(page, {
      urls: [alphaUrl, betaUrl],
      title: 'SearchDocs',
      color: 'blue',
    })
    expect(groupId).toBeGreaterThan(-1)
    await page.waitForTimeout(800)
    await page.reload()
    await waitForTestId(page, `tab-group-header-${groupId}`)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInput).toBeVisible()

    await searchInput.fill('SearchDocs')
    await page.waitForTimeout(700)
    const groupedHeader = page.getByTestId(`search-group-header-${groupId}`)
    const fullPageGroupTitle = page.getByTestId(`tab-group-title-${groupId}`)
    await expect(groupedHeader).toBeVisible()
    await expect(groupedHeader).toContainText('SearchDocs')
    await expect(
      groupedHeader.locator('[data-search-highlight="contiguous"]'),
    ).toHaveText('SearchDocs')
    await expect(
      fullPageGroupTitle.locator('[data-search-highlight="contiguous"]'),
    ).toHaveText('SearchDocs')
    const groupMatchedOption = page
      .locator('[role="option"]')
      .filter({ hasText: 'Alpha Guide' })
      .first()
    await expect(groupMatchedOption).not.toContainText('SearchDocs')

    await searchInput.fill('sdocs')
    await page.waitForTimeout(700)
    await expect(
      groupedHeader.locator('[data-search-highlight="fuzzy"]'),
    ).toHaveCount(5)
    await expect(
      fullPageGroupTitle.locator('[data-search-highlight="fuzzy"]'),
    ).toHaveCount(5)

    await searchInput.fill('Alpha Guide')
    await page.waitForTimeout(700)
    await expect(groupedHeader).toBeVisible()
    const titleMatchedOption = page
      .locator('[role="option"]')
      .filter({ hasText: 'Alpha Guide' })
      .first()
    await expect(titleMatchedOption).not.toContainText('SearchDocs')
    await titleMatchedOption.locator('button[aria-haspopup="dialog"]').hover()
    await expect(
      page
        .getByRole('dialog', { name: 'Tab details', exact: true })
        .getByTestId('tab-tooltip-title'),
    ).toHaveText('Alpha Guide')

    await page.evaluate(async () => {
      await chrome.storage.sync.set({
        showUrl: false,
      })
    })
    await page.reload()
    await waitForTestId(page, `tab-group-header-${groupId}`)

    const searchInputWithoutUrl = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInputWithoutUrl).toBeVisible()
    await searchInputWithoutUrl.fill('Alpha Guide')
    await page.waitForTimeout(700)
    await expect(
      page.getByTestId(`search-group-header-${groupId}`),
    ).toBeVisible()
    const titleMatchedWithoutUrl = page
      .locator('[role="option"]')
      .filter({ hasText: 'Alpha Guide' })
      .first()
    await expect(titleMatchedWithoutUrl).not.toContainText('SearchDocs')
  })

  test('keep collapsed groups closed for whitespace-only input', async () => {
    const alphaUrl =
      'data:text/html,<title>Whitespace%20Alpha</title>whitespace-alpha'
    const betaUrl =
      'data:text/html,<title>Whitespace%20Beta</title>whitespace-beta'
    await openPages(browserContext, [alphaUrl, betaUrl])
    await page.bringToFront()
    await page.waitForTimeout(800)

    const groupId = await groupTabsByUrl(page, {
      urls: [alphaUrl, betaUrl],
      title: 'Whitespace Group',
      color: 'blue',
    })
    expect(groupId).toBeGreaterThan(-1)
    await page.evaluate(async (id) => {
      await chrome.tabGroups.update(id, { collapsed: true })
    }, groupId)
    await page.reload()
    await waitForTestId(page, `tab-group-header-${groupId}`)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await searchInput.fill('   ')
    await page.waitForTimeout(700)

    await expect(page.getByTestId(`tab-group-header-${groupId}`)).toBeVisible()
    await expect(
      page.locator('[data-testid^="tab-row-"]').filter({
        hasText: 'Whitespace Alpha',
      }),
    ).toHaveCount(0)
    await expect(
      page.locator('[data-testid^="tab-row-"]').filter({
        hasText: 'Whitespace Beta',
      }),
    ).toHaveCount(0)
  })

  test('use natural tab order and grouped sections when the search box is empty', async () => {
    await page.evaluate(async () => {
      await chrome.storage.local.set({
        query: '',
        showUnmatchedTab: true,
      })
    })
    await page.reload()
    await page.waitForTimeout(700)

    const zuluUrl = 'data:text/html,<title>Zulu%20Guide</title>zulu-empty-order'
    const alphaUrl =
      'data:text/html,<title>Alpha%20Guide</title>alpha-empty-order'
    const betaUrl = 'data:text/html,<title>Beta%20Guide</title>beta-empty-order'
    await openPages(browserContext, [zuluUrl, alphaUrl, betaUrl])
    await page.bringToFront()
    await page.waitForTimeout(800)

    const primaryGroupId = await groupTabsByUrl(page, {
      urls: [zuluUrl, alphaUrl],
      title: 'BrowseDocs',
      color: 'blue',
    })
    expect(primaryGroupId).toBeGreaterThan(-1)

    const singleHitGroupId = await groupTabsByUrl(page, {
      urls: [betaUrl],
      title: 'SoloBrowse',
      color: 'green',
    })
    expect(singleHitGroupId).toBeGreaterThan(-1)

    await page.waitForTimeout(800)
    await page.reload()
    await waitForTestId(page, `tab-group-header-${primaryGroupId}`)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInput).toBeVisible()
    await searchInput.click()
    await page.waitForTimeout(500)

    await expect(
      page.getByTestId(`search-group-header-${primaryGroupId}`),
    ).toBeVisible()
    await expect(
      page.getByTestId(`search-group-header-${singleHitGroupId}`),
    ).toBeVisible()

    await expect
      .poll(async () => {
        const activeDescendant = await searchInput.getAttribute(
          'aria-activedescendant',
        )
        return activeDescendant
          ? (
              await page.locator(`[id="${activeDescendant}"]`).textContent()
            )?.replace(/\s+/g, ' ')
          : null
      })
      .toContain('Tab Manager v2')

    await searchInput.press('ArrowDown')
    await expect
      .poll(async () => {
        const activeDescendant = await searchInput.getAttribute(
          'aria-activedescendant',
        )
        return activeDescendant
          ? (
              await page.locator(`[id="${activeDescendant}"]`).textContent()
            )?.replace(/\s+/g, ' ')
          : null
      })
      .toContain('Zulu Guide')

    await searchInput.press('ArrowDown')
    await expect
      .poll(async () => {
        const activeDescendant = await searchInput.getAttribute(
          'aria-activedescendant',
        )
        return activeDescendant
          ? (
              await page.locator(`[id="${activeDescendant}"]`).textContent()
            )?.replace(/\s+/g, ' ')
          : null
      })
      .toContain('Alpha Guide')

    await searchInput.press('ArrowDown')
    await expect
      .poll(async () => {
        const activeDescendant = await searchInput.getAttribute(
          'aria-activedescendant',
        )
        return activeDescendant
          ? (
              await page.locator(`[id="${activeDescendant}"]`).textContent()
            )?.replace(/\s+/g, ' ')
          : null
      })
      .toContain('Beta Guide')
  })

  test('always group grouped search results without blocking tab selection', async () => {
    await page.evaluate(async () => {
      await chrome.storage.local.set({
        query: '',
        showUnmatchedTab: true,
      })
    })
    await page.reload()
    await page.waitForTimeout(700)

    const alphaUrl =
      'data:text/html,<title>Alpha%20Guide</title>alpha-soft-group'
    const betaUrl = 'data:text/html,<title>Beta%20Guide</title>beta-soft-group'
    const soloUrl =
      'data:text/html,<title>Gamma%20Guide</title>gamma-soft-group'
    await openPages(browserContext, [alphaUrl, betaUrl, soloUrl])
    await page.bringToFront()
    await page.waitForTimeout(800)

    const clusteredGroupId = await groupTabsByUrl(page, {
      urls: [alphaUrl, betaUrl],
      title: 'SearchDocs',
      color: 'blue',
    })
    expect(clusteredGroupId).toBeGreaterThan(-1)

    const singleHitGroupId = await groupTabsByUrl(page, {
      urls: [soloUrl],
      title: 'SoloDocs',
      color: 'green',
    })
    expect(singleHitGroupId).toBeGreaterThan(-1)

    await page.waitForTimeout(800)
    await page.reload()
    await waitForTestId(page, `tab-group-header-${clusteredGroupId}`)

    const clusteredTabIds = await page.evaluate(async (groupId) => {
      const tabs = await chrome.tabs.query({ currentWindow: true, groupId })
      return tabs.map((tab) => tab.id)
    }, clusteredGroupId)
    expect(clusteredTabIds).toHaveLength(2)

    const singleHitTabIds = await page.evaluate(async (groupId) => {
      const tabs = await chrome.tabs.query({ currentWindow: true, groupId })
      return tabs.map((tab) => tab.id)
    }, singleHitGroupId)
    expect(singleHitTabIds).toHaveLength(1)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInput).toBeVisible()
    await searchInput.fill('Guide')
    await page.waitForTimeout(700)

    const clusteredHeader = page.getByTestId(
      `search-group-header-${clusteredGroupId}`,
    )
    await expect(clusteredHeader).toBeVisible()
    await expect(clusteredHeader).toContainText('SearchDocs')
    await expect(clusteredHeader).toContainText('2 tabs')
    const clusteredHeaderChip = page.getByTestId(
      `search-group-header-chip-${clusteredGroupId}`,
    )
    await expect(clusteredHeaderChip).toContainText('SearchDocs')
    await expect
      .poll(() =>
        clusteredHeaderChip.evaluate(
          (element) => getComputedStyle(element).backgroundColor,
        ),
      )
      .toBe('rgb(26, 115, 232)')
    await expect
      .poll(() =>
        clusteredHeader.evaluate(
          (element) => getComputedStyle(element.closest('li')!).opacity,
        ),
      )
      .toBe('1')
    const singleHitHeader = page.getByTestId(
      `search-group-header-${singleHitGroupId}`,
    )
    await expect(singleHitHeader).toBeVisible()
    await expect(singleHitHeader).toContainText('SoloDocs')
    await expect(singleHitHeader).toContainText('1 tab')

    const optionTexts = await page.locator('[role="option"]').allTextContents()
    expect(optionTexts[0]).toContain('SearchDocs')
    expect(optionTexts[1]).toContain('Alpha Guide')
    expect(optionTexts[2]).toContain('Beta Guide')
    expect(optionTexts[3]).toContain('SoloDocs')
    expect(optionTexts[4]).toContain('Gamma Guide')
    for (const tabId of clusteredTabIds) {
      await expect(
        page.getByTestId(`search-tab-group-chip-${tabId}`),
      ).toHaveCount(0)
    }
    await expect(
      page.getByTestId(`search-tab-group-chip-${singleHitTabIds[0]}`),
    ).toHaveCount(0)

    const groupedRow = page
      .locator('[role="option"]')
      .filter({ hasText: 'Alpha Guide' })
      .first()
    await groupedRow.locator('button[aria-haspopup="dialog"]').hover()
    await expect(
      page
        .getByRole('dialog', { name: 'Tab details', exact: true })
        .getByTestId('tab-tooltip-title'),
    ).toHaveText('Alpha Guide')

    await expect
      .poll(async () => {
        const activeDescendant = await searchInput.getAttribute(
          'aria-activedescendant',
        )
        return activeDescendant
          ? (
              await page.locator(`[id="${activeDescendant}"]`).textContent()
            )?.replace(/\s+/g, ' ')
          : null
      })
      .toContain('Alpha Guide')
  })

  test('handoff focus from search to the tab workflow on Tab', async () => {
    await openPages(browserContext, URLS)
    await page.bringToFront()
    await page.waitForTimeout(800)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInput).toBeVisible()
    await searchInput.click()
    await searchInput.fill('next')
    await page.waitForTimeout(700)
    await expect(page.getByRole('option').first()).toBeVisible()

    const firstVisibleRowTestId = await page.evaluate(() => {
      return (
        document
          .querySelector<HTMLElement>('[data-testid^="tab-row-"]')
          ?.getAttribute('data-testid') || ''
      )
    })
    expect(firstVisibleRowTestId).not.toBe('')

    await page.keyboard.press('Tab')
    await page.waitForTimeout(50)

    const firstTabState = await readActiveElementState(page)
    expect(firstTabState.tagName).not.toBe('BODY')

    const rowWorkflowState = await pressTabUntil(
      page,
      (state) =>
        state.ariaLabel === 'Toggle select' &&
        state.tagName === 'INPUT' &&
        state.type === 'checkbox',
      { maxSteps: 20 },
    )
    expect(rowWorkflowState).toMatchObject({
      ariaLabel: 'Toggle select',
      tagName: 'INPUT',
      type: 'checkbox',
      rowTestId: firstVisibleRowTestId,
    })
  })

  test('clear search and preserve subsequent keyboard navigation on Escape', async () => {
    await openPages(browserContext, URLS)
    await page.bringToFront()
    await page.waitForTimeout(800)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInput).toBeVisible()
    await searchInput.click()
    await searchInput.fill('pin')
    await page.waitForTimeout(700)
    await expect(page.getByRole('option').first()).toBeVisible()

    const firstVisibleRowTestId = await page.evaluate(() => {
      return (
        document
          .querySelector<HTMLElement>('[data-testid^="tab-row-"]')
          ?.getAttribute('data-testid') || ''
      )
    })
    expect(firstVisibleRowTestId).not.toBe('')

    await searchInput.press('Escape')

    await expect(searchInput).toHaveAttribute('aria-expanded', 'false')

    await expect(searchInput).toHaveValue('')
    await expect
      .poll(
        async () =>
          (await searchInput.getAttribute('aria-activedescendant')) || '',
      )
      .toBe('')

    const firstVisibleRowTestIdAfterEscape = await page.evaluate(() => {
      return (
        document
          .querySelector<HTMLElement>('[data-testid^="tab-row-"]')
          ?.getAttribute('data-testid') || ''
      )
    })
    expect(firstVisibleRowTestIdAfterEscape).not.toBe('')

    await page.keyboard.press('Tab')
    await page.waitForTimeout(50)
    expect((await readActiveElementState(page)).tagName).not.toBe('BODY')

    const rowWorkflowState = await pressTabUntil(
      page,
      (state) =>
        state.ariaLabel === 'Toggle select' &&
        state.tagName === 'INPUT' &&
        state.type === 'checkbox',
      { maxSteps: 20 },
    )
    expect(rowWorkflowState).toMatchObject({
      ariaLabel: 'Toggle select',
      tagName: 'INPUT',
      type: 'checkbox',
      rowTestId: firstVisibleRowTestIdAfterEscape,
    })
  })

  test('open the dedicated palette when ordinary search results are disabled', async () => {
    await page.evaluate(async () => {
      const settings = { showSearchResultMenu: false }
      await chrome.storage.local.set(settings)
      await chrome.storage.sync?.set?.(settings)
    })
    await page.reload()
    await waitForDefaultExtensionView(page)
    const searchInput = page.getByRole('combobox', {
      name: 'Search tabs or URLs',
    })
    await searchInput.fill('research')
    await searchInput.fill('>')

    const palette = page.getByRole('dialog', {
      name: 'Command palette',
      exact: true,
    })
    const commandInput = palette.getByRole('combobox', {
      name: 'Search commands',
    })
    await expect(palette).toBeVisible()
    await expect(commandInput).toBeFocused()
    await commandInput.press('Tab')
    await expect(palette).toBeVisible()
    await page.keyboard.press('Escape')

    await expect(palette).toBeHidden()
    await expect(searchInput).toHaveValue('research')
    await expect(searchInput).toHaveAttribute('aria-expanded', 'false')
    await expect(searchInput).toBeFocused()
  })

  const openScrollResults = async () => {
    await page.evaluate(async () => {
      await chrome.storage.sync.set({
        fontSize: 6,
        searchHistory: false,
        showSearchResultMenu: true,
      })
      for (let i = 1; i <= 19; i++) {
        await chrome.tabs.create({
          url: `data:text/html,<title>Scroll fixture ${i}</title>`,
          active: false,
        })
      }
    })
    await page.reload()
    await expect(page.locator('html')).toHaveCSS('font-size', '6px')
    const input = page.getByRole('combobox', { name: 'Search tabs or URLs' })
    await input.fill('Scroll fixture')
    const list = page.getByRole('listbox')
    const rows = list.getByRole('option')
    await expect(rows).toHaveCount(19)
    await expect(rows.last()).toBeInViewport({ ratio: 1 })
    // Positional locators change identity as the virtual list scrolls.
    const keys = await rows.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-result-key')!),
    )
    const resultAt = (index: number) =>
      list.locator(`[data-result-key="${keys[index]}"]`)
    const tabIdAt = (index: number) => Number(keys[index].slice('tab-'.length))
    const expectActive = async (index: number) => {
      await expect
        .poll(() =>
          page.evaluate(
            async (id) => (await chrome.tabs.get(id)).active,
            tabIdAt(index),
          ),
        )
        .toBe(true)
    }
    const atHeight = async (height: number, run: () => Promise<void>) => {
      const viewport = page.viewportSize()!
      try {
        await page.setViewportSize({ ...viewport, height })
        await expect(
          page.locator('.toolbar-search [role="listbox"]'),
        ).toBeInViewport({ ratio: 1 })
        await run()
      } finally {
        await page.setViewportSize(viewport)
      }
    }
    const focusFirstResult = async () => {
      const opener = resultAt(0).getByTestId(/^search-tab-row-/)
      await opener.click({ button: 'right' })
      await expect(page.getByRole('menu')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(opener).toBeFocused()
      return opener
    }
    const scrollAwayFromFocusedResult = async () => {
      const opener = await focusFirstResult()
      await list.hover()
      await page.mouse.wheel(0, 600)
      await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(0)).not.toBeInViewport()
      await expect(opener).toBeFocused()
    }
    return {
      input,
      list,
      rows,
      resultAt,
      tabIdAt,
      expectActive,
      atHeight,
      focusFirstResult,
      scrollAwayFromFocusedResult,
    }
  }

  test('scroll to the last full-view result after shrinking the window at 6px', async () => {
    const { list, rows, atHeight } = await openScrollResults()
    await atHeight(590, async () => {
      await expect(rows.last()).not.toBeInViewport({ ratio: 1 })
      await list.hover()
      await page.mouse.wheel(0, 300)
      await expect(rows.last()).toBeInViewport({ ratio: 1 })
      await expect(rows.first()).not.toBeInViewport({ ratio: 1 })
    })
    await expect(rows.first()).toBeInViewport({ ratio: 1 })
    await expect(rows.last()).toBeInViewport({ ratio: 1 })
  })

  test('keep autofocused search results scrollable in a short legacy manager view', async () => {
    const { input, list, resultAt, atHeight } = await openScrollResults()
    await page.evaluate(() =>
      chrome.storage.sync.set({ autoFocusSearch: true, preserveSearch: true }),
    )
    const legacyURL = new URL(extensionURL)
    legacyURL.searchParams.delete('restore_search')
    await atHeight(360, async () => {
      await page.goto(legacyURL.href)
      await expect(input).toBeFocused()
      await input.fill('Scroll fixture')
      await expect(list).toBeInViewport({ ratio: 1 })
      await list.hover()
      await page.mouse.wheel(0, 600)
      await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
    })
  })

  test('reveal the first match when refining a scrolled search', async () => {
    const { input, list, resultAt, atHeight } = await openScrollResults()
    const first = resultAt(0)
    const firstId = await first.getAttribute('id')
    await atHeight(360, async () => {
      await list.hover()
      await page.mouse.wheel(0, 600)
      await expect(first).not.toBeAttached()
      await input.press('Backspace')
      await expect(input).toHaveValue('Scroll fixtur')
      await expect(first).toBeInViewport({ ratio: 1 })
      await expect(first).toHaveAttribute('aria-selected', 'true')
      await expect(input).toHaveAttribute('aria-activedescendant', firstId!)
    })
  })

  test('keep keyboard focus on a result when the window shrinks', async () => {
    const { resultAt, atHeight } = await openScrollResults()
    const last = resultAt(18)
    const previous = resultAt(17)
    await previous.focus()
    await page.keyboard.press('ArrowDown')
    await expect(last).toBeFocused()
    await atHeight(360, async () => {
      await expect(last).toBeInViewport({ ratio: 1 })
      await expect(last).toBeFocused()
      await page.keyboard.press('ArrowUp')
      await expect(previous).toBeFocused()
    })
  })

  test('activate the highlighted result after scrolling away and back', async () => {
    const { resultAt, expectActive, atHeight, scrollAwayFromFocusedResult } =
      await openScrollResults()
    const first = resultAt(0)
    const second = resultAt(1)
    await atHeight(360, async () => {
      await scrollAwayFromFocusedResult()
      await page.mouse.wheel(0, -600)
      await expect(first).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('ArrowDown')
      await expect(second).toBeFocused()
      await expect(second).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Enter')
      await expectActive(1)
    })
  })

  test('reveal the active result when returning to the search input after scrolling away', async () => {
    const {
      input,
      resultAt,
      expectActive,
      atHeight,
      scrollAwayFromFocusedResult,
    } = await openScrollResults()
    const first = resultAt(0)
    const firstId = await first.getAttribute('id')
    await atHeight(360, async () => {
      await scrollAwayFromFocusedResult()
      await input.click()
      await expect(input).toBeFocused()
      await expect(input).toHaveAttribute('aria-activedescendant', firstId!)
      await expect(first).toBeInViewport({ ratio: 1 })
      await expect(first).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Enter')
      await expectActive(0)
    })
  })

  test('open keyboard details for the focused result after scrolling away', async () => {
    const { input, resultAt, tabIdAt, atHeight, scrollAwayFromFocusedResult } =
      await openScrollResults()
    const title = await page.evaluate(
      async (id) => (await chrome.tabs.get(id)).title,
      tabIdAt(0),
    )
    await atHeight(360, async () => {
      await scrollAwayFromFocusedResult()
      // Move off the results without moving focus or triggering a hover card.
      await input.hover()
      await page.keyboard.press('Alt+ArrowDown')
      await expect(resultAt(0)).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId('tab-tooltip-title')).toHaveText(title!)
      await expect(
        page
          .getByTestId('tab-details-tooltip')
          .getByRole('button', { name: 'Copy title' }),
      ).toBeFocused()
    })
  })

  test('activate the visible result after scrolling away from keyboard details', async () => {
    const { input, resultAt, expectActive, atHeight, focusFirstResult } =
      await openScrollResults()
    await atHeight(360, async () => {
      await focusFirstResult()
      await input.hover()
      await page.keyboard.press('Alt+ArrowDown')
      const details = page.getByTestId('tab-details-tooltip')
      await expect(
        details.getByRole('button', { name: 'Copy title' }),
      ).toBeFocused()

      // Wheel over the list, outside the card. The eleventh result moves
      // under the pointer when the list reaches its lower limit.
      await resultAt(2).hover({ position: { x: 100, y: 8 } })
      await page.mouse.wheel(0, 600)
      await expect(details).toBeHidden()
      await expect(input).toBeFocused()
      await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(10)).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Enter')
      await expectActive(10)
    })
  })

  test('reveal the focused result before opening its keyboard context menu', async () => {
    const { resultAt, tabIdAt, atHeight, scrollAwayFromFocusedResult } =
      await openScrollResults()
    await atHeight(360, async () => {
      await scrollAwayFromFocusedResult()
      await page.keyboard.press('Shift+F10')
      const menu = page.getByTestId(`search-tab-${tabIdAt(0)}-actions-menu`)
      await expect(menu).toBeVisible()
      await expect(resultAt(0)).toBeInViewport({ ratio: 1 })
      await expect(menu.getByRole('menuitem').first()).toBeFocused()
      const row = (await resultAt(0).boundingBox())!
      expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(
        row.y + row.height,
      )
      await page.keyboard.press('End')
      await expect(
        menu.locator('[role="menuitem"]:enabled').last(),
      ).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Escape')
      await expect(resultAt(0).getByTestId(/^search-tab-row-/)).toBeFocused()
    })
  })

  test('keep Close focused and close the intended tab after resizing', async () => {
    const { rows, resultAt, atHeight } = await openScrollResults()
    const last = resultAt(18)
    const close = last.getByRole('button', { name: 'Close', exact: true })
    await close.focus()
    await expect(close).toBeFocused()
    await atHeight(360, async () => {
      await expect(last).toBeInViewport({ ratio: 1 })
      await expect(close).toBeFocused()
    })
    await expect(close).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(last).not.toBeAttached()
    await expect(rows).toHaveCount(18)
  })

  test('keep the selected search menu action and its opener when resizing', async () => {
    const { resultAt, atHeight } = await openScrollResults()
    const last = resultAt(18)
    await last.press('Shift+F10')
    const menu = page.getByRole('menu')
    const copy = menu.getByRole('menuitem', { name: 'Copy URL', exact: true })
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(copy).toBeFocused()
    await atHeight(360, async () => {
      await expect(last).toBeInViewport({ ratio: 1 })
      await expect(copy).toBeInViewport({ ratio: 1 })
      await expect(copy).toBeFocused()
    })
    await expect(copy).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(last).toBeFocused()
  })

  test('keep the last keyboard menu action visible after the menu shrinks', async () => {
    const { resultAt, atHeight } = await openScrollResults()
    const opener = resultAt(6)
    await opener.press('Shift+F10')
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('End')
    const last = menu.locator('[role="menuitem"]:enabled').last()
    await expect(last).toBeFocused()
    await atHeight(500, async () => {
      await expect(opener).toBeInViewport({ ratio: 1 })
      await expect(last).toBeInViewport({ ratio: 1 })
      await expect(last).toBeFocused()
    })
    await page.keyboard.press('Escape')
    await expect(opener).toBeFocused()
  })

  test('dismiss a second menu by wheel without jumping back to the old result', async () => {
    const { input, list, resultAt, atHeight, scrollAwayFromFocusedResult } =
      await openScrollResults()
    await atHeight(360, async () => {
      await scrollAwayFromFocusedResult()
      const row = resultAt(12)
      const { y, height } = (await row.boundingBox())!
      await row.click({ button: 'right', position: { x: 20, y: 12 } })
      const menu = page.getByRole('menu')
      await expect(menu).toBeVisible()
      const box = (await list.boundingBox())!
      await page.mouse.move(box.x + box.width - 50, y + height / 2)
      await page.mouse.wheel(0, -height)
      await expect(menu).toBeHidden()
      await expect(input).toBeFocused()
      // The row immediately above the opener should move under the pointer.
      const previous = resultAt(11)
      await expect(previous).toHaveAttribute('aria-selected', 'true')
      await expect
        .poll(async () => (await previous.boundingBox())?.y)
        .toBeCloseTo(y, 0)
      await expect(resultAt(0)).not.toBeInViewport()
    })
  })

  test('keep the adjacent result focused after closing a scrolled-away tab', async () => {
    const { input, list, resultAt, atHeight } = await openScrollResults()
    const close = resultAt(18).getByRole('button', {
      name: 'Close',
      exact: true,
    })
    await close.focus()
    await atHeight(360, async () => {
      await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
      await list.hover()
      await page.mouse.wheel(0, -600)
      await expect(resultAt(0)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(17)).not.toBeAttached()
      await input.hover()
      await expect(close).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(resultAt(17)).toBeFocused()
    })
    await page.keyboard.press('d')
    await page.keyboard.press('d')
    await expect(resultAt(17)).not.toBeAttached()
    await expect(resultAt(0)).toBeVisible()
    await expect(resultAt(16)).toBeFocused()
  })

  for (const withMenu of [false, true]) {
    test(`keep a visible selection after panning ${withMenu ? 'to dismiss a search menu' : 'the search results'}`, async () => {
      const { input, list, resultAt, tabIdAt, expectActive, atHeight } =
        await openScrollResults()
      // At 360px the ninth result is cropped. The tenth is fully visible.
      const target = resultAt(9)
      const targetId = await target.getAttribute('id')
      await atHeight(360, async () => {
        const session = await browserContext.newCDPSession(page)
        try {
          await session.send('Emulation.setTouchEmulationEnabled', {
            enabled: true,
          })
          const menu = page.getByRole('menu')
          if (withMenu) {
            await resultAt(0).click({
              button: 'right',
              position: { x: 20, y: 12 },
            })
            await expect(menu).toBeVisible()
          }
          const box = (await list.boundingBox())!
          // Pan the uncovered side without sending a wheel or outside click.
          const x = box.x + box.width - 50
          for (let step = 0; step <= 10; step++) {
            await session.send('Input.dispatchTouchEvent', {
              type: step === 0 ? 'touchStart' : 'touchMove',
              touchPoints: [{ x, y: box.y + box.height - 20 - step * 28 }],
            })
          }
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
          })
          await expect(menu).toBeHidden()
          await expect(resultAt(0)).not.toBeAttached()
          await expect(input).toBeFocused()
          await expect(input).toHaveAttribute(
            'aria-activedescendant',
            targetId!,
          )
          await expect(target).toHaveAttribute('aria-selected', 'true')
          await expect(target).toBeInViewport({ ratio: 1 })
        } finally {
          await session.send('Emulation.setTouchEmulationEnabled', {
            enabled: false,
          })
          await session.detach()
        }
        if (withMenu) {
          const title = await page.evaluate(
            async (id) => (await chrome.tabs.get(id)).title,
            tabIdAt(9),
          )
          await page.keyboard.press('Alt+ArrowDown')
          await expect(page.getByTestId('tab-tooltip-title')).toHaveText(title!)
        } else {
          await page.keyboard.press('Enter')
          await expectActive(9)
        }
      })
    })
  }

  test('activate the result under a stationary pointer after wheel scrolling', async () => {
    const { input, resultAt, expectActive, atHeight } =
      await openScrollResults()
    await atHeight(360, async () => {
      const original = resultAt(2)
      const target = resultAt(10)
      const targetId = await target.getAttribute('id')
      await original.hover({ position: { x: 100, y: 8 } })
      await expect(original).toHaveAttribute('aria-selected', 'true')
      // Scroll eight rows without moving the pointer. The original row
      // leaves the virtual list, so the input must reference the new row.
      await page.mouse.wheel(0, 8 * (await original.boundingBox())!.height)
      await expect(original).not.toBeAttached()
      await expect(input).toBeFocused()
      await expect(input).toHaveAttribute('aria-activedescendant', targetId!)
      await expect(target).toHaveAttribute('aria-selected', 'true')
      await input.press('Enter')
      await expectActive(10)
    })
  })

  test('open details for the result under the pointer at the wheel scroll limit', async () => {
    const { input, resultAt, tabIdAt, atHeight } = await openScrollResults()
    const title = await page.evaluate(
      async (id) => (await chrome.tabs.get(id)).title,
      tabIdAt(10),
    )
    await atHeight(360, async () => {
      await resultAt(2).hover({ position: { x: 100, y: 8 } })
      await page.mouse.wheel(0, 600)
      await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(10)).toHaveAttribute('aria-selected', 'true')
      await input.press('Alt+ArrowDown')
      await expect(page.getByTestId('tab-tooltip-title')).toHaveText(title!)
    })
  })

  test('keep keyboard selection when the list scrolls under a stationary pointer', async () => {
    const { input, resultAt, expectActive, atHeight } =
      await openScrollResults()
    await atHeight(590, async () => {
      await resultAt(16).hover()
      await expect(resultAt(16)).toHaveAttribute('aria-selected', 'true')
      // The wheel follows the pointer in both directions. The same scroll
      // caused by ArrowDown must follow the keyboard selection instead.
      await page.mouse.wheel(0, 300)
      await expect(resultAt(17)).toHaveAttribute('aria-selected', 'true')
      await page.mouse.wheel(0, -300)
      await expect(resultAt(16)).toHaveAttribute('aria-selected', 'true')
      await input.press('ArrowDown')
      await input.press('ArrowDown')
      await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(18)).toHaveAttribute('aria-selected', 'true')
      await input.press('Enter')
      await expectActive(18)
    })
  })

  test('reveal the replacement when a highlighted background tab disappears', async () => {
    const { input, resultAt, tabIdAt, atHeight } = await openScrollResults()
    const firstId = await resultAt(0).getAttribute('id')
    await atHeight(360, async () => {
      await input.hover()
      for (let i = 0; i < 18; i++) await input.press('ArrowDown')
      await expect(resultAt(18)).toHaveAttribute('aria-selected', 'true')
      await expect(resultAt(0)).not.toBeAttached()
      await page.evaluate((id) => chrome.tabs.remove(id), tabIdAt(18))
      await expect(input).toBeFocused()
      await expect(input).toHaveAttribute('aria-activedescendant', firstId!)
      await expect(resultAt(0)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(0)).toHaveAttribute('aria-selected', 'true')
    })
  })

  const openCommandPalette = async () => {
    const shortcut = await page.evaluate(() =>
      /Mac/i.test(navigator.platform) ? 'Meta+k' : 'Alt+k',
    )
    await page.keyboard.press(shortcut)
    const palette = page.getByTestId('command-palette')
    await expect(palette.getByRole('combobox')).toBeFocused()
    return palette
  }

  test('activate the second menu opener after dismissing the command palette', async () => {
    const { resultAt, expectActive, atHeight, scrollAwayFromFocusedResult } =
      await openScrollResults()
    await atHeight(360, async () => {
      await scrollAwayFromFocusedResult()
      const last = resultAt(18)
      const opener = last.getByTestId(/^search-tab-row-/)
      await opener.click({ button: 'right' })
      await expect(page.getByRole('menu')).toBeVisible()
      const palette = await openCommandPalette()
      await page.keyboard.press('Escape')
      await expect(palette).toBeHidden()
      await expect(opener).toBeFocused()
      await expect(last).toBeInViewport({ ratio: 1 })
      await expect(last).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Enter')
      await expectActive(18)
    })
  })

  test('reveal the active search option on return from the command palette', async () => {
    const { input, resultAt, tabIdAt, expectActive, atHeight } =
      await openScrollResults()
    const firstId = await resultAt(0).getAttribute('id')
    const lastId = await resultAt(18).getAttribute('id')
    await input.hover()
    for (let i = 0; i < 18; i++) await input.press('ArrowDown')
    await expect(resultAt(18)).toHaveAttribute('aria-selected', 'true')
    const palette = await openCommandPalette()
    await atHeight(360, async () => {
      await page.keyboard.press('Escape')
      await expect(palette).toBeHidden()
      await expect(input).toBeFocused()
      await expect(input).toHaveAttribute('aria-activedescendant', lastId!)
      await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(0)).not.toBeAttached()

      await openCommandPalette()
      await page.evaluate((id) => chrome.tabs.remove(id), tabIdAt(18))
      // The palette hides search from role queries until it closes.
      await expect(
        page.getByTestId('search-tab-row-' + tabIdAt(18)),
      ).not.toBeAttached()
      await page.keyboard.press('Escape')
      await expect(input).toBeFocused()
      await expect(input).toHaveAttribute('aria-activedescendant', firstId!)
      await expect(resultAt(0)).toBeInViewport({ ratio: 1 })
      await expect(resultAt(0)).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Enter')
      await expectActive(0)
    })
  })

  for (const [surface, shortcut] of [
    ['command palette', null],
    ['Keyboard Shortcuts', 'Control+/'],
    ['Settings', 'Control+,'],
    ['workspace toolbar', 'Control+Shift+f'],
  ] as const) {
    test(`restore Close after shrinking the window while using the ${surface}`, async () => {
      const { rows, resultAt, atHeight } = await openScrollResults()
      const close = resultAt(18).getByRole('button', {
        name: 'Close',
        exact: true,
      })
      await close.focus()
      await expect(close).toBeFocused()
      if (shortcut) {
        await page.keyboard.press(shortcut)
        const target =
          surface === 'workspace toolbar'
            ? page.getByRole('group', { name: 'Workspace toolbar' })
            : page.getByRole('dialog')
        await expect
          .poll(() =>
            target.evaluate((node) => node.contains(document.activeElement)),
          )
          .toBe(true)
      } else {
        await openCommandPalette()
      }
      await atHeight(360, async () => {
        await page.keyboard.press('Escape')
        await expect(close).toBeFocused()
        await expect(resultAt(18)).toBeInViewport({ ratio: 1 })
      })
      await page.keyboard.press('Enter')
      await expect(resultAt(18)).not.toBeAttached()
      await expect(rows).toHaveCount(18)
    })
  }

  test('keep the bottom of Clear search clickable at the smallest lite popup font', async () => {
    await page.evaluate(async () => {
      await chrome.storage.sync.set({ litePopupMode: true, fontSize: 6 })
    })
    await page.goto(getToolbarPopupURL(extensionURL))
    await expect(page.locator('html')).toHaveCSS('font-size', '6px')

    const input = page.getByRole('combobox')
    await input.fill('no matching tabs')
    const field = page.getByTestId('toolbar-search-input')
    const clear = field.getByRole('button', { name: 'Clear search' })
    const results = page.getByRole('listbox')
    await expect(results).toBeVisible()

    const fieldBox = await field.boundingBox()
    const clearBox = await clear.boundingBox()
    const resultsBox = await results.boundingBox()
    expect(resultsBox!.y).toBeCloseTo(fieldBox!.y + fieldBox!.height, 0)
    await page.mouse.click(
      clearBox!.x + clearBox!.width / 2,
      clearBox!.y + clearBox!.height - 1,
    )
    await expect(input).toHaveValue('')
  })

  test('keep search open during non-option popup interaction', async () => {
    const urls = Array.from(
      { length: 22 },
      (_, index) =>
        `data:text/html,<title>Doc%20${index}</title><h1>Doc%20${index}</h1>`,
    )

    await openPages(browserContext, urls)
    await page.bringToFront()
    await page.waitForTimeout(800)

    const searchInput = page.locator(
      'input[placeholder*="Search tabs or URLs"]',
    )
    await expect(searchInput).toBeVisible()
    await searchInput.click()
    await searchInput.fill('Doc')
    await page.waitForTimeout(700)

    const listbox = page.locator('[role="listbox"]')
    await expect(listbox).toBeVisible()

    const box = await listbox.boundingBox()
    if (!box) {
      throw new Error('Missing listbox bounds for popup interaction test')
    }

    await page.mouse.click(box.x + box.width / 2, box.y + 2)
    await page.waitForTimeout(300)

    await expect(searchInput).toBeFocused()
    await expect(searchInput).toHaveAttribute('aria-expanded', 'true')
    await expect(listbox).toBeVisible()
  })

  test('support search browser history', async () => {
    await expect(page.locator(WINDOW_CARD_QUERY)).toHaveCount(1)
    await expect(page.locator(TAB_QUERY)).toHaveCount(1)
    await page.goto(getToolbarPopupURL(extensionURL))

    await openPages(browserContext, URLS)
    await page.waitForTimeout(1000)
    await CLOSE_PAGES(browserContext)
    await page.waitForTimeout(1000)
    await openPages(browserContext, URLS)
    await page.waitForTimeout(1000)
    await CLOSE_PAGES(browserContext)
    await page.waitForTimeout(1000)
    await page.bringToFront()

    const inputSelector = 'input[type="text"]'
    await page.waitForSelector(inputSelector)
    await page.waitForTimeout(1000)
    await page.bringToFront()
    let screenshot = await page.screenshot()
    expect(screenshot).toMatchSnapshot(
      'browser history 1a.png',
      snapShotOptions,
    )

    await page.fill(inputSelector, 'xcv58')
    await page.waitForTimeout(1000)
    await page.bringToFront()
    screenshot = await page.screenshot()
    expect(screenshot).toMatchSnapshot(
      'browser history 2a.png',
      snapShotOptions,
    )

    await page.fill(inputSelector, 'duck')
    await page.waitForTimeout(1000)
    await page.bringToFront()
    screenshot = await page.screenshot()
    expect(screenshot).toMatchSnapshot('browser history 3.png')

    await page.fill(inputSelector, '')
  })

  test('check duplicated tabs and is case insensitive', async () => {
    await openPages(browserContext, URLS)
    await openPages(browserContext, [
      'http://xcv58.com/ABC',
      'http://xcv58.com/abc',
      'http://xcv58.com/aBC',
    ])
    await page.bringToFront()
    await page.waitForTimeout(1000)

    const screenshot = await page.screenshot()
    expect(screenshot).toMatchSnapshot('duplicated tabs.png', snapShotOptions)
  })

  test('keep searches temporary in a legacy view without showing a banner', async () => {
    await page.evaluate(() =>
      chrome.storage.local.set({ query: 'Saved query' }),
    )
    const legacyURL = new URL(extensionURL)
    legacyURL.searchParams.delete('restore_search')
    await page.goto(legacyURL.href)

    const input = page.getByRole('combobox', { name: 'Search tabs or URLs' })
    await waitForDefaultExtensionView(page)
    await expect(input).toHaveValue('')
    await expect(
      page.getByText('Saved searches are off in this view.'),
    ).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: 'Reopen with saved searches' }),
    ).toHaveCount(0)

    await input.fill('Temporary query')
    await expect(input).toHaveValue('Temporary query')
    await page.reload()
    await waitForDefaultExtensionView(page)
    await expect(input).toHaveValue('')

    await page.goto(extensionURL)
    await expect(input).toHaveValue('Saved query')
  })
})
