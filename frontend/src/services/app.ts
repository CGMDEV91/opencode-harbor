/** The chat-only app: the same dashboard opened as `?app=chat`, showing only the chat (general chats and projects).
 *  It is installed apart from the whole dashboard from chat.html, which has its own manifest (public/manifest-chat.webmanifest). The window
 *  keeps the choice in sessionStorage, so a sign-in or a reload does not bring the whole panel back. */
const KEY = 'och-app'

/** chat.html (the page the chat app is installed from and opens), or `?app=chat` (links and shortcuts made before it). */
const asked = () => !!location.pathname?.endsWith('/chat.html') || new URLSearchParams(location.search).get('app') === 'chat'

export function isChatApp(): boolean {
  try {
    if (asked()) sessionStorage.setItem(KEY, 'chat')
    return sessionStorage.getItem(KEY) === 'chat'
  } catch { return asked() }
}

/** Back to the whole dashboard in this window. */
export function leaveChatApp() {
  try { sessionStorage.removeItem(KEY) } catch { /* nothing kept */ }
}

/** The chat page that offers its own install, next to wherever the dashboard is (`/` locally, `/dashboard/` by Remote). */
export const chatInstallUrl = () => new URL('./chat.html?install=1#agents', location.href).href

/** `?install=1`: the person just chose "Only the chat"; the install dialog opens on arrival. */
export const wantsInstall = () => new URLSearchParams(location.search).has('install')

export function clearInstallFlag() {
  const p = new URLSearchParams(location.search)
  p.delete('install')
  const q = p.toString()
  history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash)
}
