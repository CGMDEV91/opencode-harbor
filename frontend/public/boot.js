// The saved theme on the page before its first paint, so the loading screen (index.html) already shows it.
// The app sets it again when it starts (App.tsx, useTheme).
try {
  const t = new URLSearchParams(location.search).get('theme') || localStorage.getItem('och-theme')
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t
} catch { /* no storage: dark */ }

// The chat-only app (?app=chat, kept for the window in sessionStorage): the page is installed with the chat's own
// manifest, so it becomes a second app beside the whole dashboard. Set before the browser reads the manifest.
try {
  if (new URLSearchParams(location.search).get('app') === 'chat') sessionStorage.setItem('och-app', 'chat')
  if (sessionStorage.getItem('och-app') === 'chat') {
    document.querySelector('link[rel="manifest"]')?.setAttribute('href', './manifest-chat.webmanifest')
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', 'Harbor Chat')
  }
} catch { /* no storage: the whole dashboard */ }
