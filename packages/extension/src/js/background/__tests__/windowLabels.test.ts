import { registerWindowLabelActions } from '../windowLabels'
import { windowLabelStorageKey } from 'libs/windowLabel'

it('cleans up after an in-flight label save when its window closes', async () => {
  const windowId = 7
  const key = windowLabelStorageKey(windowId)
  const entries: Record<string, string> = { [key]: 'Original' }
  let windowExists = true
  let onRemoved: (id: number) => void
  let finishWrite: () => void
  let notifyWriteStarted: () => void
  let notifyLabelRemoved: () => void
  const writeStarted = new Promise<void>((resolve) => {
    notifyWriteStarted = resolve
  })
  const labelRemoved = new Promise<void>((resolve) => {
    notifyLabelRemoved = resolve
  })
  const saveLabel = registerWindowLabelActions({
    storage: {
      session: {
        set: async (values) => {
          notifyWriteStarted()
          await new Promise<void>((resolve) => {
            finishWrite = resolve
          })
          Object.assign(entries, values)
        },
        remove: async (key) => {
          delete entries[key]
          notifyLabelRemoved()
        },
      },
    },
    windows: {
      get: async (id) => {
        if (!windowExists) throw new Error('Window closed')
        return { id }
      },
      onRemoved: {
        addListener: (listener) => {
          onRemoved = listener
        },
      },
    },
  })!

  const saving = saveLabel({ windowId, label: 'In flight' })
  await writeStarted
  windowExists = false
  onRemoved(windowId)
  expect(entries[key]).toBe('Original')

  const lateSave = saveLabel({ windowId, label: 'Too late' })
  finishWrite()
  await expect(saving).resolves.toEqual({ ok: true })
  await labelRemoved
  await expect(lateSave).resolves.toEqual({ ok: false })
  expect(entries).not.toHaveProperty(key)
})
