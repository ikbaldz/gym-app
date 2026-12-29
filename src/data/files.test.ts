import { expect, test, vi } from 'vitest'
import { saveFile } from './files'

const share = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }))
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { writeFile: async () => ({ uri: 'file://x' }) }, Directory: {}, Encoding: {} }))
vi.mock('@capacitor/share', () => ({ Share: { share } }))

test('only a share that reached a target counts as saved', async () => {
  share.mockResolvedValueOnce({ activityType: 'com.example.drive' })
  expect(await saveFile('a.json', '{}')).toBe(true)
  share.mockResolvedValueOnce({ activityType: '' })
  expect(await saveFile('a.json', '{}')).toBe(false)
  share.mockRejectedValueOnce(new Error('Share canceled'))
  expect(await saveFile('a.json', '{}')).toBe(false)
  share.mockRejectedValueOnce(new Error('disk full'))
  await expect(saveFile('a.json', '{}')).rejects.toThrow('disk full')
})
