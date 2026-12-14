import { useEffect, useState } from 'react'

/** Tabs inside one page, for a page with too much in it: the choice is the second part of the address (`#settings/notifications`),
 *  so a link, a reload and the back button keep it. Look: the same as the tabs of a group of pages. */
export function useSubTab<T extends string>(page: string, tabs: readonly T[]): [T, (t: T) => void] {
  const read = (): T => {
    const [p, t] = location.hash.slice(1).split('/')
    return p === page && (tabs as readonly string[]).includes(t) ? (t as T) : tabs[0]
  }
  const [tab, setTab] = useState<T>(read)
  useEffect(() => {
    const on = () => setTab(read())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])
  return [tab, (t) => { setTab(t); history.replaceState(null, '', `#${page}${t === tabs[0] ? '' : `/${t}`}`) }]
}

export function SubTabs<T extends string>({ label, value, tabs, onChange }: { label: string; value: T; tabs: readonly (readonly [T, string])[]; onChange: (t: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="tabs mb-4 flex flex-wrap gap-1">
      {tabs.map(([key, text]) => (
        <button key={key} type="button" role="tab" aria-selected={key === value} onClick={() => onChange(key)}
          className={`log-tab ${key === value ? 'log-tab-on' : ''}`}>{text}</button>
      ))}
    </div>
  )
}
