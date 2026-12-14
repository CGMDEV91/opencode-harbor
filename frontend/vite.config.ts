import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** chat.html: icons added to a home screen while the chat had an app of its own still open it. It now sends them to the
 *  whole dashboard, on the chat. */
const chatPage = (): Plugin => ({
  name: 'och-chat-page',
  apply: 'build',
  closeBundle() {
    const page = '<!doctype html><meta charset="utf-8"><title>OpenCode Harbor</title><meta http-equiv="refresh" content="0;url=./#agents"><a href="./#agents">OpenCode Harbor</a>\n'
    writeFileSync(resolve(__dirname, 'dist', 'chat.html'), page)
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
