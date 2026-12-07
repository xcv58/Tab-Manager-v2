import browser from 'webextension-polyfill'

export const canMoveStartupFocus = () =>
  !('isDemoBrowser' in browser && window.parent !== window) ||
  document.hasFocus()
