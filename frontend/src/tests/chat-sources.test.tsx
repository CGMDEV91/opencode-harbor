// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatSources, chatSideOptions } from '../components/ChatSources'

const WSL = { id: 'a', machine: 'wsl', versions: { opencode: '1.19.6', claude: '2.1.340' } }
const WIN = { id: 'b', machine: 'windows', versions: { opencode: '1.19.6', claude: null } }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('chat sessions source', () => {
  it('offers Automatic, then WSL and Windows on a Windows computer, saying which has a runner', () => {
    const labels = (o: { label: string }[]) => o.map((x) => x.label)
    expect(labels(chatSideOptions([WSL], 'claude', 'auto'))).toEqual([
      'Automatic (the first computer connected)', 'WSL · connected', 'Windows · no runner connected'])
    expect(labels(chatSideOptions([WSL, WIN], 'claude', 'windows')).at(-1)).toBe('Windows · connected, Claude Code not found')
    expect(labels(chatSideOptions([WSL, WIN], 'opencode', 'windows')).at(-1)).toBe('Windows · connected')
  })

  it('on a plain Linux computer there is nothing to choose between but what is connected', () => {
    expect(chatSideOptions([{ id: 'x', machine: 'linux', versions: { opencode: '1', claude: '1' } }], 'opencode', 'auto').map((o) => o.value)).toEqual(['auto', 'linux'])
  })

  it('a side chosen earlier stays in the list even when nothing is connected there', () => {
    expect(chatSideOptions([WSL], 'claude', 'mac').map((o) => o.value)).toContain('mac')
  })

  it('changes each client apart', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ runners: [WSL, WIN] }), { headers: { 'content-type': 'application/json' } })))
    const claude = vi.fn()
    const opencode = vi.fn()
    render(<ChatSources opencode="auto" claude="auto" onOpencode={opencode} onClaude={claude} />)
    await waitFor(() => expect(screen.getAllByRole('combobox', { name: /sessions from/ })).toHaveLength(2))
    fireEvent.click(screen.getByRole('combobox', { name: 'Claude Code sessions from' }))
    fireEvent.click(await screen.findByRole('option', { name: /^Windows/ }))
    expect(claude).toHaveBeenCalledWith('windows')
    expect(opencode).not.toHaveBeenCalled()
  })
})
