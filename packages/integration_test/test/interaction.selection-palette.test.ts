import { test, expect } from '@playwright/test'
import type { Page, BrowserContext } from 'playwright'
import {
  closeCurrentWindowTabsExceptActive,
  initBrowserWithExtension,
  waitForSurfaceToFullyAppear,
} from '../util'

let page: Page
let browserContext: BrowserContext
let ids: number[]
const panel = () => page.locator('[data-selection-palette]')
const query = () => panel().getByRole('combobox')
const row = (index: number) => page.getByTestId('tab-row-' + ids[index])
const select = async (index: number, checked = true) => {
  const checkbox = row(index).getByRole('checkbox')
  await checkbox.focus()
  await checkbox.setChecked(checked)
}
const focusActions = async () => {
  await page.keyboard.press('Control+Shift+f')
  await expect(query()).toBeFocused()
}

test.beforeEach(async () => {
  const init = await initBrowserWithExtension({ headless: true })
  page = init.page
  browserContext = init.browserContext
  await closeCurrentWindowTabsExceptActive(page, init.extensionURL)
  for (const title of ['Selection Alpha', 'Selection Beta']) {
    const fixture = await browserContext.newPage()
    await fixture.goto('data:text/html,<title>' + title + '</title>Sample')
  }
  await page.bringToFront()
  ids = await page.evaluate(async () =>
    (await chrome.tabs.query({}))
      .filter((tab) => tab.title?.startsWith('Selection '))
      .map((tab) => tab.id),
  )
  await page.reload()
  await expect(row(1)).toBeVisible()
})

test.afterEach(async () => {
  await browserContext?.close()
})

test('keeps the base toolbar stationary and preserves collapse until a new selection session', async () => {
  const base = page.getByRole('group', {
    name: 'Workspace toolbar',
    exact: true,
  })
  const selectAll = base.getByRole('checkbox')
  const original = await selectAll.boundingBox()
  const cards = await page
    .getByTestId('window-list-scroll-container')
    .boundingBox()
  await selectAll.check()
  await expect(query()).toBeVisible()
  expect(await selectAll.boundingBox()).toEqual(original)
  expect(
    await page.getByTestId('window-list-scroll-container').boundingBox(),
  ).toEqual(cards)
  const dock = await page.locator('.toolbar').first().boundingBox()
  const palette = await panel().boundingBox()
  expect(palette.width).toBeLessThanOrEqual(dock.width)
  expect(Math.abs(palette.x - dock.x)).toBeLessThan(2)
  await panel()
    .getByRole('button', { name: /Collapse actions/ })
    .click()
  await expect(query()).toBeHidden()
  await select(0, false)
  await expect(
    panel().getByRole('button', { name: /Expand actions for 2/ }),
  ).toBeVisible()
  await focusActions()
  await query().press('Control+n')
  await expect(panel()).toBeHidden()
  await select(0)
  await expect(query()).toBeVisible()
})

test('focus shortcut returns to the caller and Clear leaves a usable base control', async () => {
  const search = page.getByRole('combobox', {
    name: 'Search tabs or URLs',
    exact: true,
  })
  await search.focus()
  await page.keyboard.press('Control+Shift+f')
  await expect(
    page.getByRole('button', { name: 'Settings', exact: true }),
  ).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
  await select(0)
  await search.focus()
  await focusActions()
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
  await focusActions()
  await query().fill('clear')
  await query().press('Enter')
  await expect(panel()).toBeHidden()
  await expect(
    page
      .getByRole('group', { name: 'Workspace toolbar' })
      .getByRole('checkbox'),
  ).toBeFocused()
})

for (const activationKey of ['Enter', 'Alt+Shift+G']) {
  test(
    'runs Create Group from Find an action with ' + activationKey,
    async () => {
      const shortcutQuery = 'Create a new group from selected/focused tabs'
      await select(0)
      await focusActions()
      await query().fill('group')
      const createGroup = panel().getByRole('option', {
        name: /^Create a group from/,
      })
      await expect(createGroup).toBeDisabled()
      await expect(createGroup).toContainText('Select at least two tabs')

      await query().fill(shortcutQuery)
      await query().press(activationKey)
      await expect(createGroup).toBeDisabled()
      await expect(row(0).getByRole('checkbox')).toBeChecked()

      await select(1)
      await focusActions()
      await query().fill(shortcutQuery)
      await expect(createGroup).toBeEnabled()
      await query().press(activationKey)
      const dialog = page.getByRole('dialog', { name: 'Create group' })
      const name = dialog.getByRole('textbox', { name: 'Group name' })
      await expect(name).toBeFocused()
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toBeHidden()
      await expect(row(0).getByRole('checkbox')).toBeChecked()
      await expect(row(1).getByRole('checkbox')).toBeChecked()
      await expect(query()).toBeFocused()

      await query().press(activationKey)
      await name.fill('Project tabs')
      await dialog.getByRole('button', { name: 'blue', exact: true }).click()
      await name.press('Enter')
      await expect
        .poll(() =>
          page.evaluate(async (tabIds) => {
            const [first, second] = await Promise.all(
              tabIds.map((tabId) => chrome.tabs.get(tabId)),
            )
            if (
              first.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE ||
              first.groupId !== second.groupId
            )
              return null
            const group = await chrome.tabGroups.get(first.groupId)
            return { title: group.title, color: group.color }
          }, ids),
        )
        .toEqual({ title: 'Project tabs', color: 'blue' })
      await expect(dialog).toBeHidden()
      await expect(panel()).toBeHidden()
    },
  )
}

test('shows the saved group name and color without a browser update event', async () => {
  await page.addInitScript(() => {
    const browser = (globalThis as { browser?: typeof chrome }).browser
    const event = browser?.tabGroups?.onUpdated ?? chrome.tabGroups.onUpdated
    event.addListener = () => {}
  })
  await page.reload()
  await select(0)
  await select(1)
  await page.keyboard.press('Alt+Shift+G')

  const dialog = page.getByTestId('create-group-dialog')
  await dialog.getByRole('textbox', { name: 'Group name' }).fill('Project tabs')
  await dialog.getByRole('button', { name: 'purple', exact: true }).click()
  await dialog.getByRole('button', { name: 'Create group' }).click()
  await expect(dialog).toBeHidden()

  const groupId = await page.evaluate(
    async (tabId) => (await chrome.tabs.get(tabId)).groupId,
    ids[0],
  )
  const label = page.getByTestId(`tab-group-title-${groupId}`)
  await expect(label).toHaveText('Project tabs')
  await expect(label).toHaveCSS('background-color', 'rgb(147, 52, 230)')
})

test('keeps the command palette focus trapped after canceling Create Group', async () => {
  await select(0)
  await select(1)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Alt+k')
  const palette = page.getByTestId('command-palette')
  const commands = palette.getByRole('combobox', { name: 'Search commands' })
  await commands.fill('create group')
  await commands.press('Enter')
  const dialog = page.getByTestId('create-group-dialog')
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await expect(palette).toBeVisible()
  await expect(commands).toBeFocused()
  await palette
    .getByRole('button', { name: 'Close command palette' })
    .press('Shift+Tab')
  await expect(commands).toBeFocused()
})

test('returns focus to the workspace shortcut caller after creating a group', async () => {
  await select(0)
  await select(1)
  await expect(query()).toBeVisible()
  const sync = page.getByRole('button', { name: 'Sync All Windows' })
  await sync.press('Alt+Shift+G')
  const dialog = page.getByTestId('create-group-dialog')
  await dialog.getByRole('textbox', { name: 'Group name' }).press('Enter')

  await expect(dialog).toBeHidden()
  await expect(panel()).toBeHidden()
  await expect(sync).toBeFocused()
})

test('keeps Create Group focused above the workspace and preserves selection on cancel', async () => {
  await select(0)
  await select(1)
  const search = page.getByRole('combobox', {
    name: 'Search tabs or URLs',
    exact: true,
  })
  await search.fill('Selection Beta')
  await search.press('Alt+Shift+G')
  const dialog = page.getByTestId('create-group-dialog')
  const name = dialog.getByRole('textbox', { name: 'Group name' })

  await expect(name).toBeFocused()
  const backdrop = dialog.locator('..').locator(':scope > [aria-hidden="true"]')
  await backdrop.click({ button: 'right', position: { x: 16, y: 16 } })
  await expect(page.getByTestId('workspace-menu')).toBeHidden()
  await expect(name).toBeFocused()
  await name.press('Escape')
  await expect(dialog).toBeHidden()

  await search.fill('')
  await expect(row(0).getByRole('checkbox')).toBeChecked()
  await expect(row(1).getByRole('checkbox')).toBeChecked()
})

test('dismisses held tab details before opening Create Group', async () => {
  await select(0)
  await select(1)
  const details = page.getByTestId('tab-details-tooltip')
  await row(0).locator('button[aria-haspopup="dialog"]').hover()
  await expect(details).toBeVisible()
  await details.hover()

  await page.keyboard.press('Alt+Shift+G')
  const dialog = page.getByTestId('create-group-dialog')
  await expect(
    dialog.getByRole('textbox', { name: 'Group name' }),
  ).toBeFocused()
  await expect(details).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(row(0).getByRole('checkbox')).toBeChecked()
  await expect(row(1).getByRole('checkbox')).toBeChecked()
})

test('dismisses the group actions menu and editor before opening Create Group', async () => {
  const groupId = await page.evaluate(async (tabIds) => {
    const { windowId } = await chrome.tabs.get(tabIds[0])
    return chrome.tabs.group({ tabIds, createProperties: { windowId } })
  }, ids)
  await select(0)
  await select(1)
  const header = page.getByTestId(`tab-group-header-${groupId}`)
  const menu = page.getByTestId(`group-actions-menu-${groupId}`)
  const dialog = page.getByTestId('create-group-dialog')
  const name = dialog.getByRole('textbox', { name: 'Group name' })

  await header.click({ button: 'right' })
  await expect(
    menu.getByRole('menuitem', { name: 'Collapse group' }),
  ).toBeFocused()
  await page.keyboard.press('Alt+Shift+G')
  await expect(name).toBeFocused()
  await expect(menu).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(header).toBeFocused()

  await header.click({ button: 'right' })
  await page.getByTestId(`tab-group-menu-rename-${groupId}`).click()
  const editorName = page.getByTestId(`tab-group-editor-title-${groupId}`)
  await expect(editorName).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(editorName).not.toBeFocused()
  await page.keyboard.press('Alt+Shift+G')
  await expect(name).toBeFocused()
  await expect(editorName).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(editorName).toBeHidden()
})

test('restores workspace focus on Create Group cancel when the originating tab closes', async () => {
  await select(0)
  await select(1)
  await row(0).focus()
  await page.keyboard.press('Alt+Shift+G')
  const dialog = page.getByTestId('create-group-dialog')
  await expect(
    dialog.getByRole('textbox', { name: 'Group name' }),
  ).toBeFocused()

  await page.evaluate((tabId) => chrome.tabs.remove(tabId), ids[0])
  await expect(row(0)).toBeHidden()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(row(1)).toBeFocused()
  await expect(row(1).getByRole('checkbox')).toBeChecked()
})

test('restores the search result on Create Group cancel and falls back if it closes', async () => {
  await select(0)
  await select(1)
  const search = page.getByRole('combobox', { name: 'Search tabs or URLs' })
  await search.fill('Selection')
  const result = page.getByTestId('search-tab-row-' + ids[1])
  await result.click({ button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(result).toBeFocused()

  const dialog = page.getByTestId('create-group-dialog')
  const name = dialog.getByRole('textbox', { name: 'Group name' })
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  await page.keyboard.press('Alt+Shift+G')
  await expect(name).toBeFocused()
  await cancel.click()
  await expect(dialog).toBeHidden()
  await expect(result).toBeFocused()
  await expect(result.locator('..')).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Alt+Shift+G')
  await expect(name).toBeFocused()
  await page.evaluate((tabId) => chrome.tabs.remove(tabId), ids[1])
  await cancel.click()
  await expect(dialog).toBeHidden()
  await expect(search).toBeFocused()
})

test('returns focus to the toolbar after grouping from the collapsed selection handle', async () => {
  await select(0)
  await select(1)
  await panel()
    .getByRole('button', { name: /Collapse actions/ })
    .click()
  await panel()
    .getByRole('button', { name: /Expand actions/ })
    .press('Alt+Shift+G')
  const dialog = page.getByTestId('create-group-dialog')
  await dialog.getByRole('textbox', { name: 'Group name' }).press('Enter')

  await expect(dialog).toBeHidden()
  await expect(panel()).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Settings', exact: true }),
  ).toBeFocused()
})

test('preserves the selection and can create again if the group disappears during save', async () => {
  await page.addInitScript(() => {
    const browser = (globalThis as { browser?: typeof chrome }).browser
    const groups = browser?.tabGroups?.update
      ? browser.tabGroups
      : chrome.tabGroups
    const update = groups.update
    let firstUpdate = true
    groups.update = ((
      id: number,
      options: chrome.tabGroups.UpdateProperties,
      ...args: unknown[]
    ) => {
      if (!firstUpdate)
        return Reflect.apply(update, groups, [id, options, ...args])
      firstUpdate = false
      const dissolveThenUpdate = async () => {
        const members = await chrome.tabs.query({ groupId: id })
        await chrome.tabs.ungroup(members.map((tab) => tab.id!))
        return Reflect.apply(update, groups, [id, options, ...args])
      }
      if (typeof args[0] === 'function') {
        void dissolveThenUpdate()
        return
      }
      return dissolveThenUpdate()
    }) as typeof update
  })
  await page.reload()
  await select(0)
  await select(1)
  await focusActions()
  await query().fill('create group')
  await query().press('Enter')
  const dialog = page.getByTestId('create-group-dialog')
  const name = dialog.getByRole('textbox', { name: 'Group name' })
  await name.fill('Group to keep')
  await name.press('Enter')

  await expect(dialog.getByRole('alert')).toHaveText(
    'This group is no longer available',
  )
  await expect(
    dialog.getByRole('button', { name: 'Create group' }),
  ).toBeEnabled()
  await expect(name).toHaveValue('Group to keep')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(row(0).getByRole('checkbox')).toBeChecked()
  await expect(row(1).getByRole('checkbox')).toBeChecked()

  await query().press('Enter')
  await name.fill('Group to keep')
  await name.press('Enter')
  await expect(dialog).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(async (tabId) => {
        const tab = await chrome.tabs.get(tabId)
        return (await chrome.tabGroups.get(tab.groupId!)).title
      }, ids[0]),
    )
    .toBe('Group to keep')
})

test('shows the destination as unavailable when it closes during a name or color retry', async () => {
  await page.addInitScript(() => {
    const browser = (globalThis as { browser?: typeof chrome }).browser
    const failUpdate = () => {
      throw new Error('Could not save tab group metadata')
    }
    if (browser?.tabGroups?.update) browser.tabGroups.update = failUpdate
    chrome.tabGroups.update = failUpdate
  })
  const destinationId = await page.evaluate(async (tabId) => {
    const destination = await chrome.windows.create({
      url: 'about:blank',
      focused: false,
    })
    await chrome.tabs.move(tabId, { windowId: destination.id, index: -1 })
    return destination.id!
  }, ids[1])
  await page.bringToFront()
  await page.reload()
  await select(0)
  await select(1)
  await focusActions()
  await query().fill('Create a group')
  await query().press('Enter')

  const dialog = page.getByRole('dialog', { name: 'Create group' })
  const destination = dialog.getByRole('combobox', {
    name: 'Destination window',
  })
  await destination.selectOption(String(destinationId))
  await dialog.getByRole('textbox', { name: 'Group name' }).fill('Research')
  await dialog
    .getByRole('button', { name: 'Move 1 tab and create group' })
    .click()
  await expect(dialog.getByRole('alert')).toContainText(
    'Group created. Could not save its name or color.',
  )
  await expect(destination).toHaveValue(String(destinationId))

  await page.evaluate((id) => chrome.windows.remove(id), destinationId)
  await expect(destination).toBeDisabled()
  await expect(destination).toHaveValue('')
  await expect(destination.locator('option:checked')).toHaveText(
    'That destination is no longer available.',
  )
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeEnabled()
})

test('groups tabs in the chosen window after retrying a partial move', async () => {
  await page.addInitScript(() => {
    const browser = (globalThis as { browser?: typeof chrome }).browser
    const tabs = browser?.tabs?.move ? browser.tabs : chrome.tabs
    const move = tabs.move
    let transfers = 0
    tabs.move = ((
      tabId: number,
      options: chrome.tabs.MoveProperties,
      ...args: unknown[]
    ) => {
      const id =
        options.windowId != null && options.index === -1 && ++transfers === 2
          ? chrome.tabs.TAB_ID_NONE
          : tabId
      return Reflect.apply(move, tabs, [id, options, ...args])
    }) as typeof move
  })

  const { sourceId, destinationId, thirdId } = await page.evaluate(
    async ([first, second]) => {
      const source = await chrome.tabs.get(first)
      const destination = await chrome.windows.create({
        url: 'about:blank',
        focused: false,
      })
      await chrome.tabs.move(second, { windowId: destination.id, index: -1 })
      const third = await chrome.tabs.create({
        windowId: source.windowId,
        url: 'data:text/html,<title>Selection Gamma</title>Sample',
        active: false,
      })
      return {
        sourceId: source.windowId,
        destinationId: destination.id,
        thirdId: third.id,
      }
    },
    ids,
  )
  ids.push(thirdId)
  await page.bringToFront()
  await page.reload()

  for (const index of [0, 1, 2]) await select(index)
  await focusActions()
  await query().fill('Create a group')
  const command = panel().getByRole('option', { name: /^Create a group from/ })
  await expect(command).toBeEnabled()
  await query().press('Enter')

  const dialog = page.getByRole('dialog', { name: 'Create group' })
  const destination = dialog.getByRole('combobox', {
    name: 'Destination window',
  })
  await expect(destination).toHaveValue(String(sourceId))
  await expect(
    dialog.getByRole('button', { name: 'Move 1 tab and create group' }),
  ).toBeVisible()

  const readTabs = () =>
    page.evaluate(
      (tabIds) => Promise.all(tabIds.map((tabId) => chrome.tabs.get(tabId))),
      ids,
    )
  expect((await readTabs()).map((tab) => tab.windowId)).toEqual([
    sourceId,
    destinationId,
    sourceId,
  ])
  await destination.selectOption(String(destinationId))
  await dialog.getByRole('textbox', { name: 'Group name' }).fill('Project tabs')
  await dialog.getByRole('button', { name: 'blue', exact: true }).click()
  await dialog
    .getByRole('button', { name: 'Move 2 tabs and create group' })
    .click()

  const error = dialog.getByRole('alert')
  await expect(error).toContainText('Couldn’t move these tabs.')
  await expect(error).toContainText(
    '1 selected tab moved to the destination window.',
  )
  const partiallyMoved = await readTabs()
  expect(
    partiallyMoved.filter((tab) => tab.windowId === destinationId),
  ).toHaveLength(2)
  expect(partiallyMoved.every((tab) => tab.groupId === -1)).toBe(true)
  for (const index of [0, 1, 2])
    await expect(row(index).getByRole('checkbox')).toBeChecked()

  await dialog
    .getByRole('button', { name: 'Move 1 tab and create group' })
    .click()
  await expect(dialog).toBeHidden()
  await expect(panel()).toBeHidden()
  const grouped = await readTabs()
  expect(grouped.every((tab) => tab.windowId === destinationId)).toBe(true)
  const [{ groupId }] = grouped
  expect(groupId).not.toBe(-1)
  expect(grouped.every((tab) => tab.groupId === groupId)).toBe(true)
  const group = await page.evaluate((id) => chrome.tabGroups.get(id), groupId)
  expect(group).toMatchObject({ title: 'Project tabs', color: 'blue' })
})

test('can group the surviving selected tabs when the chosen source window closes', async () => {
  const { closedWindowId, closedTabId, destinationId } = await page.evaluate(
    async (first) => {
      const source = await chrome.tabs.get(first)
      const other = await chrome.windows.create({
        url: 'data:text/html,<title>Closing selection</title>Sample',
        focused: false,
      })
      return {
        closedWindowId: other.id!,
        closedTabId: other.tabs![0].id!,
        destinationId: source.windowId,
      }
    },
    ids[0],
  )
  ids.push(closedTabId)
  await page.bringToFront()
  await page.reload()
  for (const index of [0, 1, 2]) await select(index)
  await focusActions()
  await query().fill('Create a group')
  await query().press('Enter')

  const dialog = page.getByRole('dialog', { name: 'Create group' })
  const destination = dialog.getByRole('combobox', {
    name: 'Destination window',
  })
  const name = dialog.getByRole('textbox', { name: 'Group name' })
  const blue = dialog.getByRole('button', { name: 'blue', exact: true })
  await name.fill('Remaining research')
  await blue.click()
  await destination.selectOption(String(closedWindowId))
  await page.evaluate((id) => chrome.windows.remove(id), closedWindowId)
  await expect(destination).toHaveValue('')
  await destination.selectOption(String(destinationId))
  await expect(dialog.getByRole('alert')).toContainText(
    'Some selected tabs are no longer available.',
  )
  await expect(dialog.locator('button[type="submit"]')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Use remaining tabs' }).click()
  await expect(name).toHaveValue('Remaining research')
  await expect(blue).toHaveAttribute('aria-pressed', 'true')
  await dialog
    .getByRole('button', { name: 'Create group', exact: true })
    .click()
  await expect(dialog).toBeHidden()

  const group = await page.evaluate(
    async (tabIds) => {
      const tabs = await Promise.all(tabIds.map((id) => chrome.tabs.get(id)))
      if (tabs[0].groupId === -1 || tabs[0].groupId !== tabs[1].groupId) return
      return chrome.tabGroups.get(tabs[0].groupId)
    },
    ids.slice(0, 2),
  )
  expect(group).toMatchObject({
    windowId: destinationId,
    title: 'Remaining research',
    color: 'blue',
  })
})

test('keeps the group draft when a selected tab moves while the dialog is open', async () => {
  const destinationId = await page.evaluate(async ([first, second]) => {
    const { windowId } = await chrome.tabs.get(first)
    const other = await chrome.windows.create({
      url: 'about:blank',
      focused: false,
    })
    await chrome.tabs.move(second, { windowId: other.id, index: -1 })
    return windowId
  }, ids)
  await page.bringToFront()
  await page.reload()
  await select(0)
  await select(1)
  await focusActions()
  await query().fill('Create a group')
  await query().press('Enter')

  const dialog = page.getByRole('dialog', { name: 'Create group' })
  const name = dialog.getByRole('textbox', { name: 'Group name' })
  const blue = dialog.getByRole('button', { name: 'blue', exact: true })
  await dialog
    .getByRole('combobox', { name: 'Destination window' })
    .selectOption(String(destinationId))
  await name.fill('Moved research')
  await blue.click()
  await expect(
    dialog.getByRole('button', { name: 'Move 1 tab and create group' }),
  ).toBeEnabled()
  await page.evaluate(
    ({ id, windowId }) => chrome.tabs.move(id, { windowId, index: -1 }),
    { id: ids[1], windowId: destinationId },
  )
  await expect(dialog.getByRole('alert')).toContainText(
    'Some selected tabs moved to another window.',
  )
  await dialog
    .getByRole('button', { name: 'Use current tab locations' })
    .click()
  await expect(name).toHaveValue('Moved research')
  await expect(blue).toHaveAttribute('aria-pressed', 'true')
  await dialog
    .getByRole('button', { name: 'Create group', exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Moved research', { exact: true })).toBeVisible()
})

test('keeps the selection after a grouping error and retries in the source window', async () => {
  await page.addInitScript(() => {
    const browser = (globalThis as { browser?: typeof chrome }).browser
    const tabs = browser?.tabs?.group ? browser.tabs : chrome.tabs
    const group = tabs.group
    let firstAttempt = true
    tabs.group = ((options: chrome.tabs.GroupOptions, ...args: unknown[]) => {
      const tabIds = firstAttempt ? [chrome.tabs.TAB_ID_NONE] : options.tabIds
      firstAttempt = false
      return Reflect.apply(group, tabs, [{ ...options, tabIds }, ...args])
    }) as typeof group
  })
  const sourceWindow = await page.evaluate(async (tabIds) => {
    const window = await chrome.windows.create({
      url: 'about:blank',
      focused: false,
    })
    await chrome.tabs.move(tabIds, { windowId: window.id, index: -1 })
    return window.id
  }, ids)
  await page.bringToFront()
  await page.reload()
  expect(
    await page.evaluate(async () => (await chrome.windows.getCurrent()).id),
  ).not.toBe(sourceWindow)

  await select(0)
  await select(1)
  await focusActions()
  await query().fill('Create a new group from selected/focused tabs')
  await query().press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Create group' })
  const name = dialog.getByRole('textbox', { name: 'Group name' })
  await name.fill('Retry these tabs')
  await name.press('Enter')
  await expect(dialog.getByRole('alert')).toHaveText(
    'Could not complete this action. Please try again.',
  )
  await expect(row(0).getByRole('checkbox')).toBeChecked()
  await expect(row(1).getByRole('checkbox')).toBeChecked()
  await expect(name).toHaveValue('Retry these tabs')

  await name.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(panel()).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(async (tabIds) => {
        const tabs = await Promise.all(tabIds.map((id) => chrome.tabs.get(id)))
        const groupId = tabs[0].groupId
        if (
          groupId === chrome.tabGroups.TAB_GROUP_ID_NONE ||
          !tabs.every((tab) => tab.groupId === groupId)
        ) {
          return null
        }
        const group = await chrome.tabGroups.get(groupId)
        return group.windowId
      }, ids),
    )
    .toBe(sourceWindow)
})

test('does not pull back a selected tab moved while the group dialog is open', async () => {
  await select(0)
  await select(1)
  await focusActions()
  await query().fill('Create a new group from selected/focused tabs')
  await query().press('Enter')

  const dialog = page.getByRole('dialog', { name: 'Create group' })
  await expect(dialog).toBeVisible()
  const [source, destination] = await page.evaluate(async (tabId) => {
    const tab = await chrome.tabs.get(tabId)
    const window = await chrome.windows.create({
      url: 'about:blank',
      focused: false,
    })
    await chrome.tabs.move(tabId, { windowId: window.id, index: -1 })
    return [tab.windowId, window.id]
  }, ids[1])
  await page.bringToFront()

  await expect(dialog.getByRole('alert')).toHaveText(
    'Some selected tabs moved to another window.',
  )
  await expect(dialog.locator('button[type="submit"]')).toHaveCount(0)
  await dialog
    .getByRole('button', { name: 'Use current tab locations' })
    .click()
  await expect(
    dialog.getByRole('button', { name: 'Move 1 tab and create group' }),
  ).toBeEnabled()
  const tabs = await page.evaluate(
    (tabIds) => Promise.all(tabIds.map((id) => chrome.tabs.get(id))),
    ids,
  )
  expect(tabs.map((tab) => tab.windowId)).toEqual([source, destination])
  expect(tabs.every((tab) => tab.groupId === -1)).toBe(true)
})

test('searches actions, keeps native editing local and routes modifier actions from format steps', async () => {
  await select(0)
  await focusActions()
  await expect(query()).not.toHaveAttribute('aria-activedescendant', /.+/)
  await query().fill('copy')
  const copyLinks = panel().getByRole('option', { name: /^Copy links/ })
  await expect(copyLinks).toHaveAttribute('aria-selected', 'true')
  await panel()
    .getByRole('option', { name: /^Copy titles/ })
    .first()
    .hover()
  await query().press('Shift+ArrowDown')
  await expect(copyLinks).toHaveAttribute('aria-selected', 'true')
  await query().press('Enter')
  await expect(
    page.getByText('Copied URL of 1 tab', { exact: true }),
  ).toBeVisible()
  await query().fill('')
  await query().pressSequentially('reload')
  await expect(query()).toHaveValue('reload')
  await expect(panel().getByRole('option', { name: /^Reload/ })).toBeVisible()
  await expect(row(0).getByRole('checkbox')).toBeChecked()
  await query().fill('Copy as…')
  const copyFormats = panel().getByRole('option', {
    name: 'Copy as…',
    exact: true,
  })
  await expect(copyFormats).toHaveAttribute('aria-selected', 'true')
  await query().press('Enter')
  await expect(query()).toHaveAccessibleName('Search selection formats')
  await expect(query()).toHaveValue('')
  await expect(
    panel().getByRole('option', { name: /^Copy as CSV/ }),
  ).toHaveAttribute('aria-selected', 'true')
  await query().fill('tsv')
  await expect(
    panel().getByRole('option', { name: /^Copy for spreadsheets/ }),
  ).toHaveAttribute('aria-selected', 'true')
  // Install a browser API probe in this isolated test extension only.
  await page.evaluate(() => {
    const original = chrome.tabs.reload
    ;(window as any).__selectionReloads = []
    chrome.tabs.reload = ((id, ...args) => {
      ;(window as any).__selectionReloads.push(id)
      return original.call(chrome.tabs, id, ...args)
    }) as typeof original
  })
  await query().press('Control+r')
  await expect
    .poll(() => page.evaluate(() => (window as any).__selectionReloads))
    .toEqual([ids[0]])
  await expect(panel()).toBeHidden()
  await expect(
    page
      .getByRole('group', { name: 'Workspace toolbar' })
      .getByRole('checkbox'),
  ).toBeFocused()
  await select(0)
  await focusActions()
  await query().fill('copy as')
  await panel().getByRole('option', { name: 'Copy as…', exact: true }).click()
  await query().press('Control+u')
  await expect(row(0).getByRole('checkbox')).not.toBeChecked()
  await expect(row(1).getByRole('checkbox')).toBeChecked()
  await query().press('Control+n')
  await expect(panel()).toBeHidden()
})

test('Escape backs out of formats before collapsing and modal palette returns to the handle', async () => {
  await select(0)
  await focusActions()
  await query().fill('export tsv')
  await query().press('Enter')
  await expect(panel().getByRole('option')).toHaveCount(4)
  await expect(query()).toHaveValue('')
  await expect(
    panel().getByRole('option', { name: /^Export CSV/ }),
  ).toHaveAttribute('aria-selected', 'true')
  await query().press('Escape')
  await expect(query()).toHaveAccessibleName('Search selected-tab actions')
  await page.keyboard.press('Alt+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(
    panel().getByRole('button', { name: /Expand actions/ }),
  ).toBeFocused()
})

test('New window remains directly reachable for a partial selection', async () => {
  const originalWindow = await page.evaluate(
    async (id) => (await chrome.tabs.get(id)).windowId,
    ids[0],
  )
  await select(0)
  await focusActions()
  await query().fill('new window')
  await panel()
    .getByRole('option', { name: /^Move to new window/ })
    .click()
  await expect
    .poll(() =>
      page.evaluate(async (id) => (await chrome.tabs.get(id)).windowId, ids[0]),
    )
    .not.toBe(originalWindow)
  expect(
    await page.evaluate(
      async (id) => (await chrome.tabs.get(id)).windowId,
      ids[1],
    ),
  ).toBe(originalWindow)
  await expect(panel()).toBeHidden()
})

test('dialog Escape release keeps focus at the base toolbar opener without a selection', async () => {
  const search = page.getByRole('combobox', {
    name: 'Search tabs or URLs',
    exact: true,
  })
  await search.focus()
  await page.keyboard.press('Control+Shift+f')
  const settings = page.getByRole('button', { name: 'Settings', exact: true })
  await expect(settings).toBeFocused()
  await settings.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  await expect
    .poll(() =>
      dialog.evaluate((node) => node.contains(document.activeElement)),
    )
    .toBe(true)
  await page.keyboard.down('Escape')
  await expect(dialog).toBeHidden()
  await expect(settings).toBeFocused()
  await page.keyboard.up('Escape')
  await settings.dispatchEvent('keyup', { key: 'Escape', bubbles: true })
  await expect(settings).toBeFocused()
})

for (const dialog of ['settings', 'help'] as const) {
  test(`${dialog} returns to stable toolbar controls from selection search and More`, async () => {
    await select(0)
    await focusActions()
    await page.keyboard.press(dialog === 'settings' ? 'Control+,' : 'Control+/')
    const overlay =
      dialog === 'settings'
        ? page.getByRole('dialog', { name: 'Settings', exact: true })
        : page.getByRole('dialog').filter({
            has: page.getByRole('heading', {
              name: 'Keyboard Shortcuts',
              exact: true,
            }),
          })
    await expect(overlay).toBeVisible()
    await expect
      .poll(() =>
        overlay.evaluate((node) => node.contains(document.activeElement)),
      )
      .toBe(true)
    // Focus can return between keydown and keyup. The release must not also
    // act as a second Escape in the collapsed selection palette.
    await page.keyboard.down('Escape')
    await expect(overlay).toBeHidden()
    await expect(
      panel().getByRole('button', { name: /Expand actions/ }),
    ).toBeFocused()
    await page.keyboard.up('Escape')
    // Also cover a release delivered after the overlay restores its opener.
    await panel()
      .getByRole('button', { name: /Expand actions/ })
      .dispatchEvent('keyup', { key: 'Escape', bubbles: true })
    await expect(
      panel().getByRole('button', { name: /Expand actions/ }),
    ).toBeFocused({ timeout: 3000 })
    const more = page.getByRole('button', { name: 'More toolbar actions' })
    await more.click()
    await page
      .getByRole('menuitem', {
        name: dialog === 'settings' ? 'Settings' : /Keyboard Shortcuts/i,
        exact: true,
      })
      .click()
    await expect(overlay).toBeVisible()
    await expect
      .poll(() =>
        overlay.evaluate((node) => node.contains(document.activeElement)),
      )
      .toBe(true)
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
  })
}

for (const recovery of [
  'retry',
  'destination',
  'selection',
  'cancel',
] as const) {
  test(`inline failed move supports ${recovery} without losing focus or reselecting old tabs`, async () => {
    const destination = await page.evaluate(async () => {
      const win = await chrome.windows.create({
        url: 'data:text/html,<title>Destination window</title>',
        focused: false,
      })
      return win.id
    })
    await select(0)
    await focusActions()
    await query().fill('move to window or group')
    await query().press('Enter')
    await expect(query()).toHaveAccessibleName('Search selection destinations')
    await page.evaluate(() => {
      const original = chrome.tabs.move
      chrome.tabs.move = (() => {
        chrome.tabs.move = original
        throw new Error('Tabs cannot currently be edited')
      }) as typeof original
    })
    const destinations = panel().getByRole('option')
    await destinations.last().click()
    await expect(panel().getByRole('alert')).toHaveText(
      'Couldn’t move these tabs.',
    )
    await expect(
      panel().getByRole('button', { name: 'Retry', exact: true }),
    ).toBeFocused()
    if (recovery === 'retry') {
      await page.keyboard.press('Enter')
      await expect(panel().getByRole('alert')).toBeHidden()
      await expect(panel()).toBeHidden()
      await expect(row(0)).toBeFocused()
      await expect
        .poll(() =>
          page.evaluate(
            async (id) => (await chrome.tabs.get(id)).windowId,
            ids[0],
          ),
        )
        .toBe(destination)
    } else if (recovery === 'destination') {
      await page.evaluate((id) => chrome.windows.remove(id), destination)
      const choose = panel().getByRole('button', {
        name: 'Choose another destination',
      })
      await expect(choose).toBeVisible()
      await choose.click()
      await expect(query()).toBeFocused()
      await expect(query()).toHaveValue('')
    } else if (recovery === 'cancel') {
      await panel().getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(
        panel().getByRole('button', { name: /Expand actions/ }),
      ).toBeVisible()
      await expect(row(0).getByRole('checkbox')).toBeChecked()
    } else {
      await select(1)
      await expect(panel().getByRole('alert')).toBeHidden()
      await expect(
        panel().getByRole('button', { name: 'Retry', exact: true }),
      ).toBeHidden()
      await expect(row(0).getByRole('checkbox')).toBeChecked()
      await expect(row(1).getByRole('checkbox')).toBeChecked()
    }
  })
}

test('theme changes keep the palette and toolbar edges flush with the viewport', async () => {
  await select(0)
  await focusActions()
  const shell = page.locator('.selection-toolbar')
  const base = page.locator('.toolbar > .corner-dock:not(.selection-toolbar)')
  for (let theme = 0; theme < 4; theme++) {
    await expect(shell).toHaveCSS('border-bottom-width', '0px', {
      timeout: 3000,
    })
    await expect(shell).toHaveCSS('border-right-width', '0px', {
      timeout: 3000,
    })
    await expect(base).toHaveCSS('border-bottom-width', '0px', {
      timeout: 3000,
    })
    await expect(base).toHaveCSS('border-right-width', '0px', { timeout: 3000 })
    await page.getByRole('button', { name: 'Toggle light/dark theme' }).click()
  }
})

for (const mode of ['light', 'dark', 'classic'] as const) {
  test(`selection palette ${mode} view has bounded scrolling at large font sizes`, async () => {
    await page.evaluate(
      async (mode) =>
        chrome.storage.sync.set({
          useSystemTheme: false,
          darkTheme: mode === 'dark',
          uiPreset: mode === 'classic' ? 'classic' : 'modern',
          fontSize: 20,
          increaseContrast: true,
        }),
      mode,
    )
    await page.reload()
    await select(0)
    await focusActions()
    const list = panel().getByRole('listbox')
    await expect
      .poll(() =>
        list.evaluate((node) => node.scrollHeight > node.clientHeight),
      )
      .toBe(true)
    const scrollBefore = await page
      .getByTestId('window-list-scroll-container')
      .evaluate((node) => node.scrollTop)
    await query().press('End')
    for (let i = 0; i < 15; i++) await query().press('ArrowDown')
    expect(
      await page
        .getByTestId('window-list-scroll-container')
        .evaluate((node) => node.scrollTop),
    ).toBe(scrollBefore)
    await query().fill('no-such-selection-action')
    await expect(
      panel().getByRole('status').filter({ hasText: 'No matching actions' }),
    ).toBeVisible()
    await query().fill('')
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBe(0)
    await page.mouse.move(10, 10)
    // The base toolbar has dedicated snapshots. Capture this surface directly
    // so Playwright measures it after fonts and transitions have settled.
    const selection = page.locator('.selection-toolbar')
    await waitForSurfaceToFullyAppear(page, selection)
    await expect(selection).toHaveScreenshot(`selection-palette-${mode}.png`)
  })
}

test('toolbar More menu stays above its dock when viewport height changes', async () => {
  const more = page.getByRole('button', { name: 'More toolbar actions' })
  await more.click()
  const menu = page.getByRole('menu')
  for (const height of [420, 900, 540]) {
    await page.setViewportSize({ width: 980, height })
    await expect
      .poll(async () => {
        const bounds = await menu.boundingBox()
        const dock = await page.locator('.toolbar').first().boundingBox()
        return bounds.y >= 0 && bounds.y + bounds.height <= dock.y + 1
      })
      .toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
})

for (const key of ['Enter', 'Escape', 'color Escape']) {
  test(`group editor returns keyboard focus after ${key}`, async () => {
    const groupId = await page.evaluate(async (id) => {
      const group = await chrome.tabs.group({ tabIds: [id] })
      await chrome.tabGroups.update(group, {
        title: 'Sample group',
        color: 'blue',
      })
      return group
    }, ids[0])
    const header = page.getByTestId('tab-group-header-' + groupId)
    await header.press('Shift+F10')
    await page.getByRole('menuitem', { name: /Edit group/ }).click()
    const editor = page.getByTestId('tab-group-editor-' + groupId)
    if (key === 'color Escape') {
      await editor.getByRole('button', { name: 'grey', exact: true }).focus()
      await page.keyboard.press('Escape')
    } else await editor.getByRole('textbox').press(key)
    await expect(editor).toBeHidden()
    await expect(header).toBeFocused()
  })
}

test('keeps the group color picker open while renaming a filtered workspace group', async () => {
  const groupId = await page.evaluate(async (id) => {
    await chrome.storage.sync.set({
      showSearchResultMenu: false,
      showUnmatchedTab: false,
    })
    const group = await chrome.tabs.group({ tabIds: [id] })
    await chrome.tabGroups.update(group, {
      title: 'Workspace color fixture',
      color: 'blue',
    })
    return group
  }, ids[0])
  await page.reload()

  const search = page.getByRole('combobox', { name: 'Search tabs or URLs' })
  await search.fill('Workspace color fixture')
  const title = page.getByTestId('tab-group-title-' + groupId)
  await title.click({ modifiers: ['Alt'] })
  const editor = page.getByTestId('tab-group-editor-' + groupId)
  const name = editor.getByRole('textbox', { name: 'Group name' })
  await name.fill('Renamed group')

  const red = editor.getByRole('button', { name: 'red', exact: true })
  await red.click()
  await expect(red).toHaveAttribute('aria-pressed', 'true')
  await expect(name).toHaveValue('Renamed group')
  await expect(title).toHaveText('Workspace color fixture')

  await search.click()
  await expect(editor).toBeHidden()
  await expect(title).toBeHidden()
  await expect
    .poll(() => page.evaluate((id) => chrome.tabGroups.get(id), groupId))
    .toMatchObject({ title: 'Renamed group', color: 'red' })
})

const openSearchGroupFixtures = async () => {
  const fixtures = await page.evaluate(async ([alpha, beta]) => {
    const gamma = await chrome.tabs.create({
      active: false,
      url: 'data:text/html,<title>Selection Gamma</title>Sample',
    })
    const delta = await chrome.tabs.create({
      active: false,
      url: 'data:text/html,<title>Selection Delta</title>Sample',
    })
    const firstGroup = await chrome.tabs.group({ tabIds: [alpha, beta] })
    const secondGroup = await chrome.tabs.group({
      tabIds: [gamma.id, delta.id],
    })
    await Promise.all([
      chrome.tabGroups.update(firstGroup, { title: 'Search group Alpha' }),
      chrome.tabGroups.update(secondGroup, { title: 'Search group Bravo' }),
    ])
    return { firstGroup, secondGroup, gamma: gamma.id }
  }, ids)
  await page.reload()
  const search = page.getByRole('combobox', { name: 'Search tabs or URLs' })
  await search.fill('Search group')
  return { ...fixtures, search }
}

for (const entryPoint of ['search', 'workspace']) {
  test(`saves a pending ${entryPoint} group rename before opening the command palette`, async () => {
    const { firstGroup, search } = await openSearchGroupFixtures()
    if (entryPoint === 'workspace') await search.press('Escape')
    const title = page.getByTestId(
      (entryPoint === 'search'
        ? 'search-group-header-chip-'
        : 'tab-group-title-') + firstGroup,
    )
    await title.click({ modifiers: ['Alt'] })

    const editor = page.getByTestId('tab-group-editor-' + firstGroup)
    await editor
      .getByRole('textbox', { name: 'Group name' })
      .fill('Renamed Alpha')
    await editor.locator('..').click({ position: { x: 5, y: 24 } })
    await expect(editor).toBeVisible()

    await page.keyboard.press('Alt+k')
    await expect(
      page.getByRole('combobox', { name: 'Search commands' }),
    ).toBeFocused()
    await expect(editor).toBeHidden()
    await expect
      .poll(() =>
        page.evaluate(
          async (id) => (await chrome.tabGroups.get(id)).title,
          firstGroup,
        ),
      )
      .toBe('Renamed Alpha')

    if (entryPoint === 'search') {
      await page.keyboard.press('Escape')
      await expect(search).toBeFocused()
      await expect(search).toHaveValue('Search group')
    }
  })
}

test('saves a pending group rename when the popup document closes', async () => {
  const groupId = await page.evaluate(async (id) => {
    const group = await chrome.tabs.group({ tabIds: [id] })
    await chrome.tabGroups.update(group, {
      title: 'Popup color fixture',
      color: 'blue',
    })
    return group
  }, ids[0])

  const popupUrl = new URL(page.url())
  popupUrl.searchParams.delete('not_popup')
  const popup = await browserContext.newPage()
  await popup.goto(popupUrl.href)
  await popup.bringToFront()
  await popup
    .getByTestId('tab-group-title-' + groupId)
    .click({ modifiers: ['Alt'] })
  const editor = popup.getByTestId('tab-group-editor-' + groupId)
  await editor
    .getByRole('textbox', { name: 'Group name' })
    .fill('Renamed in popup')
  await editor.getByRole('button', { name: 'red', exact: true }).click()
  await expect(editor).toBeVisible()

  await popup.close()
  await expect
    .poll(() => page.evaluate((id) => chrome.tabGroups.get(id), groupId))
    .toMatchObject({ title: 'Renamed in popup', color: 'red' })
})

test('commits a group edit before switching to another search group or tab', async () => {
  const { firstGroup, secondGroup, gamma, search } =
    await openSearchGroupFixtures()
  const firstHeading = page.getByTestId(
    'search-group-header-chip-' + firstGroup,
  )
  const secondHeading = page.getByTestId(
    'search-group-header-chip-' + secondGroup,
  )

  await page.getByTestId('search-tab-row-' + ids[0]).click({ button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  // Group headings are disabled as selectable search options.
  await firstHeading.click({ modifiers: ['Alt'], force: true })
  await expect(page.getByRole('menu')).toBeHidden()
  const firstName = page
    .getByTestId('tab-group-editor-' + firstGroup)
    .getByRole('textbox', { name: 'Group name' })
  await expect(firstName).toBeFocused()
  await firstName.fill('Renamed Alpha')
  await secondHeading.click({ modifiers: ['Alt'], force: true })

  const secondEditor = page.getByTestId('tab-group-editor-' + secondGroup)
  const secondName = secondEditor.getByRole('textbox', { name: 'Group name' })
  await expect(secondName).toBeFocused()
  await expect(secondName).toHaveValue('Search group Bravo')
  await expect(firstHeading).toBeHidden()
  await expect(search).toHaveValue('Search group')
  const readGroupName = (groupId: number) =>
    page.evaluate(async (id) => (await chrome.tabGroups.get(id)).title, groupId)
  await expect.poll(() => readGroupName(firstGroup)).toBe('Renamed Alpha')

  await secondName.fill('Renamed Bravo')
  await page.getByTestId('search-tab-row-' + gamma).click()
  await expect(secondEditor).toBeHidden()
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(search).toHaveValue('')
  await expect.poll(() => readGroupName(secondGroup)).toBe('Renamed Bravo')
  await expect
    .poll(() =>
      page.evaluate(async (id) => (await chrome.tabs.get(id)).active, gamma),
    )
    .toBe(true)
})

test('right-click saves a group rename and opens the clicked tab menu after refiltering', async () => {
  const { firstGroup, search } = await openSearchGroupFixtures()
  await search.fill('Search group Alpha')
  const groupChip = page.getByTestId('search-group-header-chip-' + firstGroup)
  await groupChip.click({ modifiers: ['Alt'], force: true })
  const editor = page.getByTestId('tab-group-editor-' + firstGroup)
  await editor
    .getByRole('textbox', { name: 'Group name' })
    .fill('Renamed Alpha')

  const clickedTabId = ids[1]
  const result = page.getByTestId('search-tab-row-' + clickedTabId)
  await result.click({ button: 'right' })

  const menu = page.getByTestId(`search-tab-${clickedTabId}-actions-menu`)
  await expect(menu).toBeVisible()
  await expect(editor).toBeHidden()
  await expect(result).toBeHidden()
  await expect(
    menu.getByRole('menuitem', { name: 'Remove from Renamed Alpha' }),
  ).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(
        async (id) => (await chrome.tabGroups.get(id)).title,
        firstGroup,
      ),
    )
    .toBe('Renamed Alpha')
  await page.keyboard.press('Escape')

  await expect(menu).toBeHidden()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Search group Alpha')
})

test('right-clicking another search group heading saves the pending rename', async () => {
  const { firstGroup, secondGroup, search } = await openSearchGroupFixtures()
  const firstHeading = page.getByTestId(
    'search-group-header-chip-' + firstGroup,
  )
  const secondHeading = page.getByTestId(
    'search-group-header-chip-' + secondGroup,
  )
  const editor = page.getByTestId('tab-group-editor-' + firstGroup)
  await firstHeading.click({ modifiers: ['Alt'], force: true })
  await editor
    .getByRole('textbox', { name: 'Group name' })
    .fill('Renamed Alpha')

  await secondHeading.click({ button: 'right', force: true })

  const workspaceMenu = page.getByTestId('workspace-menu')
  await expect(workspaceMenu).toBeVisible()
  await expect(editor).toBeHidden()
  await expect(search).toHaveValue('Search group')
  await expect
    .poll(() =>
      page.evaluate(
        async (id) => (await chrome.tabGroups.get(id)).title,
        firstGroup,
      ),
    )
    .toBe('Renamed Alpha')

  await page.keyboard.press('Escape')
  await expect(workspaceMenu).toBeHidden()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Search group')

  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('')
  await expect(page.getByRole('listbox')).toBeHidden()
})

test('dismisses a search tab menu when another result is activated', async () => {
  const { gamma, search } = await openSearchGroupFixtures()
  const menu = page.getByTestId(`search-tab-${ids[0]}-actions-menu`)
  await page.getByTestId('search-tab-row-' + ids[0]).click({
    button: 'right',
    position: { x: 20, y: 14 },
  })
  await expect(menu).toBeVisible()

  await page.getByTestId('search-tab-row-' + gamma).click()

  await expect(menu).toBeHidden()
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(search).toHaveValue('')
  await expect
    .poll(() =>
      page.evaluate(async (id) => (await chrome.tabs.get(id)).active, gamma),
    )
    .toBe(true)
})

test('dismisses a search tab menu when the results scroll away', async () => {
  const firstId = await page.evaluate(async () => {
    const first = await chrome.tabs.create({
      active: false,
      url: 'data:text/html,<title>Menu scroll fixture 00</title>Sample',
    })
    await Promise.all(
      Array.from({ length: 31 }, (_, index) =>
        chrome.tabs.create({
          active: false,
          url: `data:text/html,<title>Menu scroll fixture ${String(index + 1).padStart(2, '0')}</title>Sample`,
        }),
      ),
    )
    return first.id!
  })
  await page.reload()
  const search = page.getByRole('combobox', { name: 'Search tabs or URLs' })
  await search.fill('Menu scroll fixture')
  const result = page.getByTestId('search-tab-row-' + firstId)
  await result.click({ button: 'right', position: { x: 20, y: 14 } })
  const menu = page.getByTestId(`search-tab-${firstId}-actions-menu`)
  await expect(menu).toBeVisible()

  const bounds = (await result.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width - 50, bounds.y + 14)
  await page.mouse.wheel(0, 1600)

  await expect(menu).toBeHidden()
  await expect(result).toBeHidden()
  await expect(search).toHaveValue('Menu scroll fixture')
})

test('saves a search group rename on a plain heading click or a tab close', async () => {
  const { firstGroup, secondGroup, gamma, search } =
    await openSearchGroupFixtures()
  const firstHeading = page.getByTestId(
    'search-group-header-chip-' + firstGroup,
  )
  const secondHeading = page.getByTestId(
    'search-group-header-chip-' + secondGroup,
  )
  const firstEditor = page.getByTestId('tab-group-editor-' + firstGroup)
  const secondEditor = page.getByTestId('tab-group-editor-' + secondGroup)
  const groupTitle = (id: number) =>
    page.evaluate(
      async (groupId) => (await chrome.tabGroups.get(groupId)).title,
      id,
    )

  await firstHeading.click({ modifiers: ['Alt'], force: true })
  await firstEditor
    .getByRole('textbox', { name: 'Group name' })
    .fill('Renamed Alpha')
  await secondHeading.click({ force: true })
  await expect(firstEditor).toBeHidden()
  await expect(search).toBeFocused()
  await expect.poll(() => groupTitle(firstGroup)).toBe('Renamed Alpha')

  await secondHeading.click({ modifiers: ['Alt'], force: true })
  await secondEditor
    .getByRole('textbox', { name: 'Group name' })
    .fill('Renamed Bravo')
  await page
    .getByTestId('search-tab-row-' + gamma)
    .getByRole('button', { name: 'Close', exact: true })
    .click()
  await expect(secondEditor).toBeHidden()
  await expect(search).toHaveValue('Search group')
  await expect.poll(() => groupTitle(secondGroup)).toBe('Renamed Bravo')
  await expect
    .poll(() =>
      page.evaluate(
        async (id) =>
          (await chrome.tabs.query({})).some((tab) => tab.id === id),
        gamma,
      ),
    )
    .toBe(false)
})

test('keeps search results open when clicking inside the group editor padding', async () => {
  const { firstGroup, search } = await openSearchGroupFixtures()
  const groupChip = page.getByTestId('search-group-header-chip-' + firstGroup)
  await groupChip.click({ modifiers: ['Alt'], force: true })

  const editor = page.getByTestId('tab-group-editor-' + firstGroup)
  await expect(
    editor.getByRole('textbox', { name: 'Group name' }),
  ).toBeFocused()
  await editor.locator('..').click({ position: { x: 5, y: 24 } })
  await expect(editor).toBeVisible()
  await expect(groupChip).toBeVisible()
  await expect(search).toHaveValue('Search group')

  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  await expect(groupChip).toBeVisible()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Search group')
})

test('Escape cancels a search group edit while hovering a tab result', async () => {
  const { firstGroup, gamma, search } = await openSearchGroupFixtures()
  const tab = page
    .getByTestId('search-tab-row-' + gamma)
    .getByRole('button', { name: /^Selection Gamma/ })
  const details = page.getByTestId('tab-details-tooltip')
  await tab.hover()
  await expect(details).toBeVisible()

  const groupChip = page.getByTestId('search-group-header-chip-' + firstGroup)
  await groupChip.click({ modifiers: ['Alt'], force: true })
  const editor = page.getByTestId('tab-group-editor-' + firstGroup)
  const name = editor.getByRole('textbox', { name: 'Group name' })
  await expect(name).toBeFocused()
  await name.fill('Discard this draft')
  await tab.hover()
  // Allow Tab Details' hover delay to elapse before pressing Escape.
  await page.waitForTimeout(1100)
  await page.keyboard.press('Escape')

  await expect(editor).toBeHidden()
  await expect(details).toBeHidden()
  await expect(search).toBeFocused()
  await expect(groupChip).toHaveText('Search group Alpha')
})
