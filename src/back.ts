import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'

/** Asks the top sheet to close, as Escape does. False when none is open. */
export function closeTopDialog(): boolean {
  const menu = document.querySelector<HTMLElement>('[popover]:popover-open')
  if (menu) {
    menu.hidePopover()
    return true
  }
  const top = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)
  if (!top) return false
  if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close()
  return true
}

/** Android's back button: the open sheet first, then the previous screen, then out of the app. */
export function handleBackButton() {
  if (!Capacitor.isNativePlatform()) return
  void App.addListener('backButton', () => {
    if (closeTopDialog()) return
    if (window.history.state?.idx > 0) window.history.back()
    else void App.exitApp()
  })
}
