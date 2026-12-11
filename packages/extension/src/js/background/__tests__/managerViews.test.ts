import { browser, newManagerTab } from 'libs'
import { getPrivateSearchContext, openManagerTab } from '../managerViews'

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
  isSelfPopupTab: (tab: chrome.tabs.Tab) => tab.url === mockManagerURL,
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
  const searchContextAtLoad = getPrivateSearchContext(manager)
  madeTab!(manager)
  await opening

  await expect(searchContextAtLoad).resolves.toBe(true)
  await expect(getPrivateSearchContext(undefined, 10)).resolves.toBe(true)
  await expect(getPrivateSearchContext(undefined, 10)).resolves.toBe(false)
})
