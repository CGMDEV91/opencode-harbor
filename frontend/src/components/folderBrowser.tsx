import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'
import { Icon } from './icons'

export type BrowseResult = { path: string; parent: string | null; dirs: string[]; more?: boolean; roots: { label: string; path: string }[] }

/** A Windows path (C:\code, C:/code) as the runner's side writes it: /mnt/c/code in WSL, as it is anywhere else. */
export function runnerPath(p: string, machine: string | undefined): string {
  const text = p.trim()
  if (machine !== 'wsl') return text
  const m = text.match(/^([A-Za-z]):(?:[\\/](.*))?$/)
  return m ? (`/mnt/${m[1].toLowerCase()}/${(m[2] ?? '').replace(/\\/g, '/')}`.replace(/\/+$/, '') || '/') : text
}

const join = (base: string, name: string) => `${base.replace(/\/+$/, '')}/${name}`
/** A whole disk: / or a Windows drive seen from WSL (/mnt/c). Never an allowed folder. */
export const wholeDisk = (p: string) => p === '/' || /^\/mnt\/[a-z]\/?$/.test(p)

/** Folders of the runner's computer, one level at a time, to pick one with clicks instead of typing it. Shown inside the
 *  form that uses it (never a second window over the first). Only on the computer itself: the server refuses it through Remote. */
export function FolderBrowser({ runner, start, onPick, onCancel, pickLabel = 'Use this folder' }: {
  runner: string; start?: string; onPick: (path: string) => void; onCancel: () => void; pickLabel?: string
}) {
  const [here, setHere] = useState<BrowseResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = useCallback((path: string) => {
    api<BrowseResult>(`/agents/${runner}/browse?path=${encodeURIComponent(path)}`)
      .then((r) => { setHere(r); setError(null) }, (e) => setError((e as Error).message))
  }, [runner])
  useEffect(() => { open(start ?? '') }, [open, start])
  const parts = here ? here.path.split('/').filter(Boolean) : []
  return (
    <div className="folder-browser space-y-2" role="group" aria-label="Browse folders">
      {here && (
        <div className="flex flex-wrap gap-1.5" aria-label="Places">
          {here.roots.map((r) => (
            <button key={r.path} type="button" className={`btn btn-sm ${here.path === r.path ? 'btn-primary' : ''}`} onClick={() => open(r.path)}>
              <Icon name={r.path.startsWith('/mnt/') ? 'office' : 'folder'} size={12} />{r.label}
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-xs" style={{ color: 'var(--bad)' }}>{error}</p>}
      {here && <>
        <nav aria-label="Folder" className="folder-crumbs mono text-xs break-all">
          <button type="button" className="link" onClick={() => open('/')}>/</button>
          {parts.map((part, i) => (
            <span key={i}>{i > 0 && ' / '}<button type="button" className="link" onClick={() => open(`/${parts.slice(0, i + 1).join('/')}`)}>{part}</button></span>
          ))}
        </nav>
        <ul className="folder-list" aria-label="Subfolders">
          {here.parent !== null && <li><button type="button" className="folder-row" onClick={() => open(here.parent ?? '/')}><Icon name="back" size={14} />Up</button></li>}
          {here.dirs.map((d) => (
            <li key={d}><button type="button" className="folder-row" onClick={() => open(join(here.path, d))}><Icon name="folder" size={14} />{d}</button></li>
          ))}
          {!here.dirs.length && <li className="muted text-xs">No folders here.</li>}
          {here.more && <li className="muted text-xs">Only the first 1000 are listed.</li>}
        </ul>
      </>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!here || wholeDisk(here.path)} onClick={() => here && onPick(here.path)}
          title={here && wholeDisk(here.path) ? 'A whole disk is not allowed: open a folder inside it' : undefined}>
          <Icon name="check" size={12} />{pickLabel}{here && !wholeDisk(here.path) ? `: ${here.path.split('/').pop()}` : ''}
        </button>
      </div>
    </div>
  )
}
