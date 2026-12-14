// Notifications for the installed app: the dashboard on the computer sends a push message and this shows it, even with the
// app closed. It caches nothing and never touches a request: it only shows notices and opens the dashboard when one is tapped.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let n = {}
  try { n = event.data ? event.data.json() : {} } catch { /* a message that is not ours */ }
  const url = new URL(typeof n.url === 'string' ? n.url : './', self.registration.scope).href
  event.waitUntil(self.registration.showNotification(typeof n.title === 'string' && n.title ? n.title : 'OpenCode Harbor', {
    body: typeof n.body === 'string' ? n.body : '',
    tag: typeof n.tag === 'string' ? n.tag : undefined,   // the same tag replaces the notice before it instead of piling up
    icon: new URL('./pwa/icon-192.png', self.registration.scope).href,
    data: { url },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data && event.notification.data.url
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const mine = open.find((c) => c.url.startsWith(self.registration.scope))
    if (mine) {
      await mine.focus()
      if (url && 'navigate' in mine) await mine.navigate(url).catch(() => undefined)
      return
    }
    await self.clients.openWindow(url || self.registration.scope)
  })())
})
