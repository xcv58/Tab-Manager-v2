import { browser, newManagerTab } from 'libs'
import { getManagerSearchContext, openManagerTab } from '../managerViews'

const mockManagerURL = 'chrome-extension://test/popup.html?not_popup=1'
const mockSession = new Map<string, boolean>()

jest.mock('libs', () => ({
  browser: {
    storage: {
      session: {
        set: async (entries: Record<string, boolean>) => {
          Object.entries(entries).forEach(([key, value]) =>
            mockSession.set(key, value),
          )
        },
        get: async (key: string) => ({ [key]: mockSession.get(key) }),
        remove: async (key: string) => mockSession.delete(key),
      },
    },
    tabs: { remove: jest.fn() },
    windows: { get: jest.fn() },
  },
  hasLegacyPrivateSearchContext: () => false,
  hasRegularSearchContext: (tab: chrome.tabs.Tab) =>
    tab.url?.includes('restore_search=1'),
  isSelfPopupTab: (tab: chrome.tabs.Tab) => tab.url?.startsWith(mockManagerURL),
  newManagerTab: jest.fn(),
}))

it('waits for the private tab ID before classifying the manager and its toolbar popup', async () => {
  const source = { id: 2, incognito: true } as chrome.tabs.Tab
  const manager = {
    id: 7,
    url: mockManagerURL,
    incognito: false,
    active: true,
  } as chrome.tabs.Tab
  const regular = {
    id: 8,
    url: 'https://example.com',
    incognito: false,
    active: true,
  } as chrome.tabs.Tab
  let madeTab: (tab: chrome.tabs.Tab) => void
  jest.mocked(newManagerTab).mockReturnValue(
    new Promise((resolve) => {
      madeTab = resolve
    }),
  )
  jest
    .mocked(browser.windows.get)
    .mockResolvedValueOnce({
      id: 10,
      incognito: false,
      tabs: [manager],
    })
    .mockResolvedValueOnce({
      id: 10,
      incognito: false,
      tabs: [regular],
    })

  const opening = openManagerTab(undefined, source)
  const searchContextAtLoad = getManagerSearchContext(manager)
  madeTab!(manager)
  await opening

  await expect(searchContextAtLoad).resolves.toBe('private')
  await expect(getManagerSearchContext(undefined, 10)).resolves.toBe('private')
  await expect(getManagerSearchContext(undefined, 10)).resolves.toBe('regular')
})

it('requires a regular launch marker before restoring searches in a manager tab', async () => {
  const manager = {
    id: 9,
    url: mockManagerURL,
    incognito: false,
  } as chrome.tabs.Tab

  await expect(getManagerSearchContext(manager)).resolves.toBe('unclassified')
  await expect(
    getManagerSearchContext({
      ...manager,
      url: mockManagerURL + '&restore_search=1',
    }),
  ).resolves.toBe('regular')
  await expect(
    getManagerSearchContext({ ...manager, incognito: true }),
  ).resolves.toBe('private')
})
