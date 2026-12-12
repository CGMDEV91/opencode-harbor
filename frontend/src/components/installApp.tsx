import { useEffect, useState } from 'react'
import { Icon } from './icons'
import { Modal } from './modal'
import { clearInstallFlag, chatInstallUrl, isChatApp, wantsInstall } from '../services/app'
import { type InstallMode, promptInstall, useInstallMode } from '../services/install'

/** How to add the page to the home screen when the browser has no install dialog of its own. */
function Steps({ mode }: { mode: InstallMode }) {
  return mode === 'ios' ? (
    <div className="space-y-3 text-sm">
      <div>
        <p className="font-semibold">Safari</p>
        <ol className="muted ml-5 list-decimal space-y-1">
          <li>Tap Share (the square with an arrow) in the bar at the bottom.</li>
          <li>Scroll down and tap Add to Home Screen, then Add.</li>
        </ol>
      </div>
      <div>
        <p className="font-semibold">Chrome</p>
        <ol className="muted ml-5 list-decimal space-y-1">
          <li>Tap Share in the address bar.</li>
          <li>Scroll to the end of the list and tap Add to Home Screen. If it is not there, tap Edit Actions and turn it on.</li>
        </ol>
      </div>
      <p className="muted text-xs">The share sheet must show this site at the top, not another page.</p>
    </div>
  ) : (
    <ol className="muted ml-5 list-decimal space-y-1 text-sm">
      <li>Open the browser menu (⋮ next to the address).</li>
      <li>Tap Install app, or Add to Home screen and then Install.</li>
      <li>If neither is there, reload the page and try again.</li>
    </ol>
  )
}

type View = null | 'choose' | 'steps' | 'chat'

/** The header's "Install app" button. In the whole dashboard it asks what to install: the whole dashboard or only the chat
 *  (a second app with its own icon and name, showing just the chat). Hidden inside the installed app and on desktop
 *  browsers that cannot install it. */
export function InstallAppButton() {
  const mode = useInstallMode()
  const chat = isChatApp()
  const [view, setView] = useState<View>(() => (chat && wantsInstall() ? 'chat' : null))
  useEffect(() => { if (wantsInstall()) clearInstallFlag() }, [])
  if (!mode) return null
  const install = () => { setView(null); void promptInstall() }
  const onClick = () => {
    if (chat) { if (mode === 'prompt') install(); else setView('steps') } else setView('choose')
  }
  const whole = () => { if (mode === 'prompt') install(); else setView('steps') }
  const label = chat ? 'chat' : 'dashboard'
  return (
    <>
      <button className="icon-btn" onClick={onClick} title="Install app" aria-label="Install app">
        <Icon name="download" size={17} />
      </button>
      {view === 'choose' && (
        <Modal label="Install app" title="Install app" subtitle="What do you want on your device?" onClose={() => setView(null)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <button className="card p-4 text-left" onClick={whole}>
              <p className="font-semibold">The whole dashboard</p>
              <p className="muted mt-1 text-sm">Accounts, usage, Office, Store and the chat.</p>
            </button>
            <button className="card p-4 text-left" onClick={() => location.assign(chatInstallUrl())}>
              <p className="font-semibold">Only the chat</p>
              <p className="muted mt-1 text-sm">A separate app with the chat of OpenCode and Claude Code, for general chats and for projects.</p>
            </button>
          </div>
        </Modal>
      )}
      {view === 'chat' && (
        <Modal label="Install the chat" title="Install the chat" subtitle="Adds Harbor Chat to your home screen" onClose={() => setView(null)}>
          {mode === 'prompt'
            ? <button className="btn btn-primary w-full" onClick={install}><Icon name="download" size={15} />Install the {label}</button>
            : <Steps mode={mode} />}
        </Modal>
      )}
      {view === 'steps' && (
        <Modal label="Install app" title="Install app" subtitle={`Adds OpenCode Harbor${chat ? ' Chat' : ''} to your home screen`} onClose={() => setView(null)}>
          <Steps mode={mode} />
        </Modal>
      )}
    </>
  )
}
