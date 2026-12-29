import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

/** Hands a text file to the manager: the share sheet on the phone, a download in a browser. False when they closed the sheet. */
export async function saveFile(name: string, text: string): Promise<boolean> {
  if (Capacitor.getPlatform() === 'web') {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href))
    return true
  }
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
  try {
    // Android resolves with no target when the sheet is dismissed after the app was in the background.
    const { activityType } = await Share.share({ files: [uri] })
    return !!activityType
  } catch (error) {
    // Closing the share sheet is a choice, not a failure.
    if (!/cancel/i.test(String((error as Error).message))) throw error
    return false
  }
}
