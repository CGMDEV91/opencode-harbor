// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FolderBrowser, runnerPath, wholeDisk } from '../components/folderBrowser'

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const ROOTS = [{ label: 'Home', path: '/home/me' }, { label: 'Linux (/)', path: '/' }, { label: 'Windows C:', path: '/mnt/c' }]

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('folder paths', () => {
  it('writes a Windows path the way WSL opens it, and knows a whole disk', () => {
    expect(runnerPath('C:\\Users\\me\\code', 'wsl')).toBe('/mnt/c/Users/me/code')
    expect(runnerPath('d:/work/', 'wsl')).toBe('/mnt/d/work')
    expect(runnerPath('C:\\code', 'linux')).toBe('C:\\code')
    expect(runnerPath(' /home/me ', 'wsl')).toBe('/home/me')
    expect([wholeDisk('/'), wholeDisk('/mnt/c'), wholeDisk('/mnt/c/Users')]).toEqual([true, true, false])
  })
})

describe('folder browser', () => {
  it('opens folders with clicks, jumps to Windows, and gives back the folder chosen', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const p = decodeURIComponent(url.split('path=')[1] ?? '')
      asked.push(p)
      if (p === '' || p === '/home/me') return json({ path: '/home/me', parent: '/home', dirs: ['code', 'docs'], roots: ROOTS })
      if (p === '/home/me/code') return json({ path: '/home/me/code', parent: '/home/me', dirs: ['app'], roots: ROOTS })
      if (p === '/mnt/c') return json({ path: '/mnt/c', parent: '/mnt', dirs: ['Users'], roots: ROOTS })
      return json({ detail: 'That folder does not exist.' }, 404)
    }))
    let picked = ''
    render(<FolderBrowser runner="0123abcd" onPick={(p) => { picked = p }} onCancel={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'code' }))
    await screen.findByRole('button', { name: 'app' })
    fireEvent.click(screen.getByRole('button', { name: /Use this folder: code/ }))
    expect(picked).toBe('/home/me/code')
    fireEvent.click(screen.getByRole('button', { name: 'Windows C:' }))
    await screen.findByRole('button', { name: 'Users' })
    expect((screen.getByRole('button', { name: /Use this folder/ }) as HTMLButtonElement).disabled).toBe(true)   // a whole drive
    await waitFor(() => expect(asked).toEqual(['', '/home/me/code', '/mnt/c']))
  })
})
