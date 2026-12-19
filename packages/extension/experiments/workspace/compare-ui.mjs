// Exercise the real App and virtualized list against the same in-memory browser.
// Capture each variant separately. Never rewrite a checked-in snapshot.
import assert from 'node:assert/strict'
import console from 'node:console'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { execFileSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const output = path.resolve(here, '../../../../.tmp/workspace-parity')
const fromIntegration = createRequire(
  path.resolve(here, '../../../integration_test/package.json'),
)
const { chromium } = fromIntegration('playwright')
const imageDependencies = createRequire(
  fromIntegration.resolve('jest-image-snapshot'),
)
const { PNG } = imageDependencies('pngjs')
const pixelmatch = imageDependencies('pixelmatch')
function pixelDifference(a, b) {
  if (a.equals(b)) return { changedPixels: 0, visiblePixels: 0 }
  const first = PNG.sync.read(a)
  const second = PNG.sync.read(b)
  assert.equal(first.width, second.width)
  assert.equal(first.height, second.height)
  let changed = 0
  for (let i = 0; i < first.data.length; i += 4)
    if (first.data.readUInt32LE(i) !== second.data.readUInt32LE(i)) changed++
  // Retain exact differences as well as the perceptual threshold used by
  // Playwright's Chromium snapshots. Antialiasing can vary across frames.
  return {
    changedPixels: changed,
    visiblePixels: pixelmatch(
      first.data,
      second.data,
      null,
      first.width,
      first.height,
      { threshold: 0.2 },
    ),
  }
}
const variants = ['baseline', 'shallow']
const performanceRun = process.argv.includes('--measure')
const skipBuild = process.argv.includes('--reuse-build')
if (!skipBuild) {
  const extension = path.resolve(here, '../..')
  const baseline = process.env.WORKSPACE_BASELINE_ROOT
  if (!baseline || path.resolve(baseline) === extension)
    throw Error(
      'Set WORKSPACE_BASELINE_ROOT to a separate baseline packages/extension directory',
    )
  for (const variant of variants)
    execFileSync(process.execPath, ['utils/profile.js'], {
      cwd: extension,
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        TARGET_BROWSER: 'chrome',
        PROFILE_SOURCE_ROOT:
          variant === 'baseline' ? path.resolve(baseline) : extension,
        PROFILE_OUTPUT: path.join(output, variant, 'profile'),
        PROFILE_REVISION: variant,
      },
    })
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
})
const fingerprints = new Map()
const results = []
const differences = []
const reference = new Map()
const metrics = (page) =>
  page.locator('#profile-metrics').textContent().then(JSON.parse)
async function launch(variant, count, popup = false, theme = 'light') {
  const dir = path.join(output, variant)
  const page = await browser.newPage({
    viewport: { width: popup ? 800 : 1280, height: popup ? 600 : 720 },
    colorScheme: theme,
    locale: 'en-US',
  })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(variant, e.message)
  })
  page.setDefaultTimeout(12000)
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://localhost' || !/^\/[\w.-]+$/.test(url.pathname))
      return route.abort()
    const file = path.join(dir, 'profile', path.basename(url.pathname))
    await route.fulfill({ path: file }).catch(() => route.abort())
  })
  await page.goto(
    'http://localhost/index.html' +
      (popup ? '' : '?not_popup=1') +
      '#scenario=single-window&tabs=' +
      count +
      '&grouped=1',
  )
  await page.waitForFunction(() => {
    try {
      const m = JSON.parse(
        globalThis.document.getElementById('profile-metrics').textContent,
      )
      return m.readyMs && m.mountedRows && m.fixtureFingerprint
    } catch {
      return false
    }
  })
  const state = await metrics(page)
  assert.equal(state.build.revision, variant)
  assert.equal(state.tabCount, count + 12)
  if (!fingerprints.has(count))
    fingerprints.set(count, state.fixtureFingerprint)
  assert.equal(state.fixtureFingerprint, fingerprints.get(count))
  await page.locator('#profile-metrics').evaluate((el) => {
    el.parentElement.style.display = 'none'
  })
  const input = page.locator('input.toolbar-search-field')
  async function inspect() {
    await page.locator('#inspect-references').evaluate((el) => el.click())
    const m = await metrics(page)
    const { detachedNodeRefs, staleSelectedModels, focusedModelCurrent } =
      m.retainedReferences
    assert.equal(detachedNodeRefs, 0)
    assert.equal(staleSelectedModels, 0)
    assert.equal(focusedModelCurrent, true)
    return m
  }
  const finish = async () => {
    await page.close()
    assert.deepEqual(errors, [])
  }
  return { page, dir, input, state, inspect, finish }
}

async function compare(variant, popup, theme) {
  const count = 100
  const { page, dir, input, inspect, finish } = await launch(
    variant,
    count,
    popup,
    theme,
  )
  const mode = popup ? 'popup' : 'manager'
  const capture = async (label) => {
    const name = [mode, theme, label].join('-')
    await page.waitForTimeout(350)
    const m = await inspect()
    const state = await page.locator('#app-container').evaluate((node) => {
      const active = globalThis.document.activeElement
      const option = globalThis.document.getElementById(
        active.getAttribute('aria-activedescendant') || '',
      )
      const scroller = node.querySelector(
        '[data-testid="window-list-scroll-container"]',
      )
      const marker = (el) =>
        el.getAttribute('data-testid') ||
        el.getAttribute('aria-label') ||
        el.tagName
      return {
        text: node.innerText,
        highlighted: option?.textContent ?? null,
        scroll: [scroller?.scrollTop, scroller?.scrollLeft],
        activeTabs: Array.from(
          node.querySelectorAll('[data-testid^="tab-active-indicator-"]'),
          marker,
        ),
        focus: [
          marker(active),
          active.closest('[data-testid]')?.getAttribute('data-testid'),
        ],
        rows: Array.from(
          node.querySelectorAll('[data-testid^="tab-row-"]'),
          marker,
        ),
        checked: Array.from(
          node.querySelectorAll('input:checked,[aria-checked=true]'),
          marker,
        ),
      }
    })
    Object.assign(state, {
      selection: m.selectedTabs,
      tabs: m.tabCount,
      windows: m.windowCount,
      query: m.effectiveQuery,
      matched: m.matchedTabs,
    })
    const pixels = await page.screenshot({
      path: path.join(dir, name + '.png'),
      animations: 'disabled',
      caret: 'hide',
    })
    await writeFile(
      path.join(dir, name + '.json'),
      JSON.stringify(state, null, 2),
    )
    if (variant === 'baseline') reference.set(name, { state, pixels })
    else {
      const baseline = reference.get(name)
      const { changedPixels, visiblePixels } = pixelDifference(
        baseline.pixels,
        pixels,
      )
      const imageMatch = changedPixels === 0
      const stateMatch =
        JSON.stringify(state) === JSON.stringify(baseline.state)
      if (!imageMatch || !stateMatch)
        differences.push({
          variant,
          name,
          changedPixels,
          visiblePixels,
          stateMatch,
        })
    }
    console.log(
      variant,
      name,
      state.tabs,
      state.selection,
      state.focus.join('/'),
    )
    return state
  }
  await capture('open')
  await input.fill('Needle target')
  await page.waitForTimeout(600)
  const filtered = await capture('search')
  assert.equal(filtered.query, 'Needle target')
  await input.press('ArrowDown')
  await capture('keyboard')
  await input.fill('')
  await input.press('Escape')
  await page.mouse.move(2, 2)
  await capture('clear')
  if (!popup) {
    const group = page.getByTestId('tab-group-toggle-101')
    await group.click()
    await page.getByTestId('tab-row-1').waitFor({ state: 'hidden' })
    await capture('collapsed')
    await group.click()
    const row = page.getByTestId('tab-row-2')
    await row.hover()
    await capture('hover')
    // The icon and its hover checkbox occupy the same hit target.
    const box = await row.getByRole('checkbox').first().boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    assert.equal((await capture('selected')).selection, 1)
    await page.locator('#external-move').evaluate((el) => el.click())
    await page.getByTestId('tab-row-2').waitFor()
    assert.equal((await capture('moved')).selection, 1)
    await page.locator('#external-close').evaluate((el) => el.click())
    await page.getByTestId('tab-row-2').waitFor({ state: 'hidden' })
    const closed = await capture('closed')
    assert.equal(closed.tabs, 111)
    assert.equal(closed.selection, 0)
    await page.getByTestId('window-list-scroll-container').evaluate((el) => {
      el.scrollTop = el.clientHeight * 2
    })
    await capture('scrolled')
    await page.getByTestId('window-list-scroll-container').evaluate((el) => {
      el.scrollTop = 0
    })
    await page.getByTestId('tab-group-header-101').hover()
    const origin = await page
      .getByTestId('tab-group-drag-handle-101')
      .boundingBox()
    const target = await page.getByTestId('tab-row-108').boundingBox()
    const x = origin.x + origin.width / 2,
      y = origin.y + origin.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 15, y + 10, { steps: 4 })
    await page.mouse.move(target.x + 20, target.y + target.height * 0.75, {
      steps: 20,
    })
    await page.waitForTimeout(300)
    await page.mouse.up()
    await page.waitForFunction(() => {
      const m = JSON.parse(
        globalThis.document.getElementById('profile-metrics').textContent,
      )
      return m.windowCount === 1 && !m.dragging
    })
    await page.mouse.move(2, 2)
    await capture('dragged')
    const menuTarget = page.getByTestId('tab-row-101')
    await menuTarget.hover()
    await page.getByTestId('tab-menu-101').click()
    await page.getByText('Pin tab', { exact: true }).click()
    await menuTarget.getByLabel('Pinned tab').waitFor({ state: 'attached' })
    await page.mouse.move(2, 2)
    await capture('pinned')
    await input.focus()
    await input.pressSequentially('Needle target 41', { delay: 12 })
    await input.press('Enter')
    await page.mouse.move(2, 2)
    await page.waitForTimeout(550)
    const activated = await capture('rapid-enter')
    assert.deepEqual(activated.activeTabs, ['tab-active-indicator-41'])
  }
  await finish()
}

async function measure(variant, count) {
  const { page, input, state, finish } = await launch(variant, count)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  await page.locator('#reset-metrics').evaluate((el) => el.click())
  await input.fill('Needle target')
  await page.waitForFunction(() => {
    const m = JSON.parse(
      globalThis.document.getElementById('profile-metrics').textContent,
    )
    return m.searchWorkspaceMs > 0 && m.effectiveQuery === 'Needle target'
  })
  const search = await metrics(page)
  const result = {
    variant,
    count,
    ready: state.readyMs,
    heap: usedSize / 2 ** 20,
    commits: state.commits,
    paint: search.searchPaintMs,
    filter: search.searchWorkspaceMs,
    searchCommits: search.commits,
  }
  await finish()
  return result
}

try {
  console.log('Chromium', browser.version())
  if (performanceRun) {
    for (const count of [100, 1000, 5000]) {
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < variants.length; j++) {
          const row = await measure(variants[(i + j) % variants.length], count)
          if (i) results.push(row)
          console.log(JSON.stringify(row))
        }
      await writeFile(
        path.join(output, 'metrics.json'),
        JSON.stringify(results, null, 2),
      )
    }
  } else {
    for (const variant of variants) {
      await compare(variant, false, 'light')
      await compare(variant, true, 'dark')
    }
    console.log(reference.size, 'checkpoints per variant', differences)
    await writeFile(
      path.join(output, 'differences.json'),
      JSON.stringify(differences, null, 2),
    )
    // Use the repository's ten-pixel screenshot limit. Log every difference.
    if (differences.some((d) => !d.stateMatch || d.visiblePixels > 10))
      process.exitCode = 1
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
}
