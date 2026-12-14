import { useEffect, useState } from 'react'
import { Banner, Card } from './ui'
import { Icon } from './icons'
import { useLoad } from '../hooks/useLoad'
import { api } from '../services/api'
import { isIOS, isStandalone } from '../services/install'

type Push = {
  public_key: string; categories: Record<string, boolean>; devices: { id: string; label: string; added: number | null }[]
  catalog: { key: string; title: string; hint: string }[]
}

const key = (b64: string) => {
  const raw = atob(b64.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** What to call this device in the list. */
export function deviceLabel(ua = navigator.userAgent) {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return browser ? `${os}, ${browser}` : os
}

/** Why this browser cannot get notifications yet, or null when it can. An iPhone only allows them for the app on the home screen. */
export function whyNot(): string | null {
  if (isIOS() && !isStandalone()) return 'On an iPhone or iPad notifications only work for the installed app: tap Share, then Add to Home Screen, and open OpenCode Harbor from its icon.'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'This browser cannot show notifications from a web app.'
  return null
}

/** Notices on this phone or computer when a chat asks for you or Autoswitch changes account, even with the app closed. */
export function PhoneNotifications() {
  const { data, error, reload } = useLoad<Push>('/push')
  const [here, setHere] = useState<string | null>(null)   // this browser's subscription endpoint, if it has one
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const blocked = whyNot()
  const denied = typeof Notification !== 'undefined' && Notification.permission === 'denied'

  useEffect(() => {
    if (blocked) return
    void navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setHere(s?.endpoint ?? null)).catch(() => undefined)
  }, [blocked, data])

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true)
    try { const m = await fn(); if (m) setMessage(m) } catch (e) { setMessage(`✕ ${(e as Error).message}`) } finally { setBusy(false) }
  }
  const turnOn = () => run(async () => {
    if (!data) return
    if ((await Notification.requestPermission()) !== 'granted') return '✕ The browser did not allow notifications. Allow them for this app in the device settings and try again.'
    const reg = await navigator.serviceWorker.register('./sw.js')
    await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(data.public_key) })
    await api('/push/subscribe', 'POST', { subscription: sub.toJSON(), label: deviceLabel() })
    setHere(sub.endpoint)
    await reload()
    return 'Notifications are on for this device.'
  })
  const turnOff = () => run(async () => {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) { await api('/push/unsubscribe', 'POST', { endpoint: sub.endpoint }); await sub.unsubscribe() }
    setHere(null)
    await reload()
    return 'Notifications are off for this device.'
  })
  const choose = (k: string, on: boolean) => run(async () => { await api('/push/categories', 'PUT', { categories: { [k]: on } }); await reload() })
  const test = () => run(async () => {
    const r = await api('/push/test', 'POST')
    if (r.dropped) {   // the push service forgot this device: forget it here too, so "Enable" is offered again
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
      await sub?.unsubscribe().catch(() => undefined)
      setHere(null)
    }
    await reload()
    return r.sent ? `Sent to ${r.sent} device${r.sent === 1 ? '' : 's'}. It should arrive in a few seconds.` : `✕ Nothing was delivered (${r.failed} failed, ${r.dropped} removed because the device no longer answers). ${(r.problems ?? []).join(' ')}`
  })
  const remove = (id: string) => run(async () => { await api(`/push/devices/${id}`, 'DELETE'); await reload() })

  return (
    <Card title="Notifications on your phone" subtitle="A notice on this device when a chat asks for a permission or a question, or when Autoswitch moves to another account. OpenCode Harbor must be running on your computer.">
      <div className="mb-4 empty:hidden"><Banner message={error ? `✕ ${error}` : message} onClose={() => setMessage(null)} /></div>
      {blocked && <p className="muted text-sm" role="note">{blocked}</p>}
      {!blocked && denied && <p className="text-sm" role="alert">Notifications are blocked for this app. Allow them in the device settings (on an iPhone: Settings, Notifications, OpenCode Harbor) and come back.</p>}
      {!blocked && !denied && (
        <div className="flex flex-wrap items-center gap-3">
          {here
            ? <button className="btn" disabled={busy} onClick={() => void turnOff()}><Icon name="bell" size={14} />Turn off on this device</button>
            : <button className="btn btn-primary" disabled={busy || !data} onClick={() => void turnOn()}><Icon name="bell" size={14} />Enable notifications on this device</button>}
          {(data?.devices.length ?? 0) > 0 && <button className="btn" disabled={busy} onClick={() => void test()}>Send a test</button>}
        </div>
      )}
      {data && (
        <fieldset className="mt-4">
          <legend className="mb-1 text-xs font-semibold">Tell me when</legend>
          <div className="grid gap-1">
            {data.catalog.map((c) => (
              <label key={c.key} className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--surface-2)]">
                <input type="checkbox" className="mt-1" checked={data.categories[c.key] ?? false} disabled={busy} onChange={(e) => void choose(c.key, e.target.checked)} />
                <span>{c.title}<span className="muted block text-xs">{c.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {data && data.devices.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-semibold">Devices with notifications on</p>
          <ul className="divide-y divide-[var(--border)]">
            {data.devices.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>{d.label}</span>
                <button className="btn btn-sm" disabled={busy} onClick={() => void remove(d.id)}>Remove</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
