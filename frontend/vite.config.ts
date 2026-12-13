import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** chat.html: the same page as index.html with the chat-only app's manifest written in it, so the browser installs the
 *  chat app from it with no script involved (a script that swaps the manifest can be an old cached copy on a phone). */
const chatPage = (): Plugin => ({
  name: 'och-chat-page',
  apply: 'build',
  closeBundle() {
    const dist = resolve(__dirname, 'dist')
    const html = readFileSync(resolve(dist, 'index.html'), 'utf8')
    const chat = html.replace('href="./manifest.webmanifest"', 'href="./manifest-chat.webmanifest"')
      .replace('name="apple-mobile-web-app-title" content="Harbor"', 'name="apple-mobile-web-app-title" content="Harbor Chat"')
      .replace('<title>OpenCode Harbor</title>', '<title>Harbor Chat</title>')
    if (chat === html || !chat.includes('manifest-chat.webmanifest')) throw new Error('chat.html: index.html no longer has the manifest link it expects')
    writeFileSync(resolve(dist, 'chat.html'), chat)
  },
})

export default defineConfig({
  // Relative: the same build works on this computer (/) and through the website (/dashboard/).
  base: './',
  plugins: [react(), tailwindcss(), chatPage()],
  server: {
    host: '127.0.0.1',
    port: 8788,
    proxy: { '/api': process.env.OCH_BACKEND_URL ?? process.env.FAM_BACKEND_URL ?? 'http://127.0.0.1:8787' },
  },
})
