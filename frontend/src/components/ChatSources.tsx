/** Settings: whose sessions the chat shows for each client. On a Windows computer with WSL, OpenCode and Claude Code each
 *  live on both sides with their own sessions: the chat reads the runner of the side chosen here (OpenCode Harbor must
 *  run on that side too: `och start` there). Automatic: the first computer connected, or the one picked in the chat. */
import { useLoad } from '../hooks/useLoad'
import { SIDE_NAMES, type PlanSide } from './claudePlan'
import { Select, type Option } from './select'
import { Field } from './ui'

type Runner = { id: string; machine: string; versions: Record<string, string | null> }

/** Automatic, then each side a runner could be on: the ones connected (with what they have) and, on a Windows computer,
 *  both Windows and WSL so a side can be chosen before its runner is started. */
export function chatSideOptions(runners: Runner[], client: 'opencode' | 'claude', chosen: string): Option[] {
  const name = (m: string) => SIDE_NAMES[m as PlanSide] ?? m
  const connected = new Map(runners.map((r) => [r.machine, r]))
  const windowsPc = runners.some((r) => r.machine === 'wsl' || r.machine === 'windows')
  const sides = [...new Set([...(windowsPc ? ['wsl', 'windows'] : []), ...connected.keys(), ...(chosen !== 'auto' ? [chosen] : [])])]
  return [{ value: 'auto', label: 'Automatic (the first computer connected)' }, ...sides.map((m) => {
    const r = connected.get(m)
    const state = !r ? 'no runner connected' : r.versions[client] ? 'connected' : `connected, ${client === 'claude' ? 'Claude Code' : 'OpenCode'} not found`
    return { value: m, label: `${name(m)} · ${state}` }
  })]
}

export function ChatSources({ opencode, claude, onOpencode, onClaude }: {
  opencode: string; claude: string; onOpencode: (v: string) => void; onClaude: (v: string) => void
}) {
  const { data } = useLoad<{ runners: Runner[] }>('/agents/settings', 15000)
  const runners = data?.runners ?? []
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Field label="OpenCode sessions from" hint="The runner of that side serves the chat's OpenCode: its sessions, its projects and its models. Start OpenCode Harbor there (och start) if it says no runner is connected.">
        <Select label="OpenCode sessions from" value={opencode} onChange={onOpencode} options={chatSideOptions(runners, 'opencode', opencode)} />
      </Field>
      <Field label="Claude Code sessions from" hint="The sessions Claude Code has on that side, the ones of your terminal and of this chat, and the folders they ran in. Nothing of the other side is mixed in.">
        <Select label="Claude Code sessions from" value={claude} onChange={onClaude} options={chatSideOptions(runners, 'claude', claude)} />
      </Field>
    </div>
  )
}
