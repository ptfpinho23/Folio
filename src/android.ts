// The Android WebView handles these requests synchronously in onJsPrompt.
// Older apps and regular browsers retain their session-only sign-in behavior.
export const androidSession =
  location.protocol === 'https:' && /\bFolioAndroid\/2\b/.test(navigator.userAgent)
type Command = 'restore' | 'save' | 'lock' | 'server' | 'forget'
export function androidRequest(command: Command, value = '') {
  if (!androidSession) return ''
  try {
    return window.prompt('folio-' + command, value) || ''
  } catch {
    return ''
  }
}
