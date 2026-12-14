// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deviceLabel, PhoneNotifications, whyNot } from '../components/PhoneNotifications'

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const PUSH = {
  public_key: 'BAEC', categories: { chat: true, autoswitch: true, limits: false, problems: false }, devices: [],
  catalog: [{ key: 'chat', title: 'A chat asks you something', hint: 'h1' }, { key: 'limits', title: 'A limit is reached', hint: 'h2' }],
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('phone notifications', () => {
  it('names the device from its browser', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Version/18 Safari/604.1')).toBe('iPhone, Safari')
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537.36')).toBe('Android, Chrome')
  })

  it('an iPhone that has not installed the app is told to, and nothing is offered', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1', standalone: false })
    vi.stubGlobal('fetch', vi.fn(async () => json(PUSH)))
    expect(whyNot()).toMatch(/Add to Home Screen/)
    render(<PhoneNotifications />)
    expect(await screen.findByText(/Add to Home Screen/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Enable notifications/ })).toBeNull()
  })

  it('turns notifications on for this device: asks, subscribes and tells the computer', async () => {
    const sub = { endpoint: 'https://push.example.com/x', toJSON: () => ({ endpoint: 'https://push.example.com/x', keys: { p256dh: 'p', auth: 'a' } }) }
    const subscribe = vi.fn(async () => sub)
    const reg = { pushManager: { getSubscription: vi.fn(async () => null), subscribe } }
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/140', platform: 'Linux', maxTouchPoints: 5,
      serviceWorker: { register: vi.fn(async () => reg), ready: Promise.resolve(reg), getRegistration: vi.fn(async () => undefined) } })
    vi.stubGlobal('PushManager', class {})
    vi.stubGlobal('Notification', Object.assign(class {}, { permission: 'default', requestPermission: vi.fn(async () => 'granted') }))
    const calls: { url: string; method: string; body?: string }[] = []
    let on = false
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string | undefined })
      if (url.endsWith('/push/subscribe')) on = true
      return json(on ? { ...PUSH, devices: [{ id: 'd1', label: 'Android, Chrome', added: 1 }] } : PUSH)
    }))
    render(<PhoneNotifications />)
    fireEvent.click(await screen.findByRole('button', { name: /Enable notifications on this device/ }))
    expect(await screen.findByText('Notifications are on for this device.')).toBeTruthy()
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
    const posted = calls.find((c) => c.url.endsWith('/push/subscribe'))!
    expect(JSON.parse(posted.body!)).toEqual({ subscription: { endpoint: 'https://push.example.com/x', keys: { p256dh: 'p', auth: 'a' } }, label: 'Android, Chrome' })
    expect(await screen.findByRole('button', { name: 'Send a test' })).toBeTruthy()
    expect(screen.getAllByText('Android, Chrome').length).toBeGreaterThan(0)
  })

  it('chooses what to be told about and says so when the browser blocked notifications', async () => {
    const reg = { pushManager: { getSubscription: vi.fn(async () => null) } }
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/140', platform: 'Linux', maxTouchPoints: 5,
      serviceWorker: { getRegistration: vi.fn(async () => reg) } })
    vi.stubGlobal('PushManager', class {})
    vi.stubGlobal('Notification', Object.assign(class {}, { permission: 'denied' }))
    const calls: { url: string; method: string; body?: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string | undefined }); return json(PUSH) }))
    render(<PhoneNotifications />)
    expect(await screen.findByText(/Notifications are blocked/)).toBeTruthy()
    fireEvent.click(await screen.findByLabelText(/A limit is reached/))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/push/categories'))).toBe(true))
    expect(JSON.parse(calls.find((c) => c.method === 'PUT')!.body!)).toEqual({ categories: { limits: true } })
  })
})
