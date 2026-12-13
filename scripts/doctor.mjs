// Dependency checks shared by the installer (stops early) and `och describe`.
// Only what runs on this computer: Python and the app's libraries live inside the Docker images.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const HOST = process.platform === 'win32' ? 'windows' : /microsoft/i.test(os.release()) ? 'wsl' : process.platform === 'darwin' ? 'mac' : 'linux'
const tty = process.stdout.isTTY
const color = (n) => (s) => (tty ? `\x1b[${n}m${s}\x1b[0m` : s)
const bold = color(1), dim = color(2), red = color(31), green = color(32), yellow = color(33), cyan = color(36)

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 30_000 })
  return { ok: r.status === 0, out: `${r.stdout || ''}`.replace(/\r|\0/g, '').trim() }
}
const version = (text) => text.match(/\d+\.\d+(\.\d+)?/)?.[0] ?? ''

const HELP = {
  node: { windows: 'winget install OpenJS.NodeJS.LTS', mac: 'brew install node', default: 'https://nodejs.org (or: nvm install --lts)' },
  docker: {
    windows: 'winget install Docker.DockerDesktop', mac: 'brew install --cask docker',
    wsl: 'Install Docker Desktop on Windows, then Settings > Resources > WSL integration > enable this distribution',
    default: 'https://docs.docker.com/engine/install/',
  },
  daemon: { windows: 'Open Docker Desktop and wait for "Engine running"', mac: 'Open Docker Desktop and wait until it is running',
    wsl: 'Open Docker Desktop on Windows and check Settings > Resources > WSL integration', default: 'sudo systemctl start docker, and add your user to the docker group' },
  compose: { default: 'https://docs.docker.com/compose/install/' },
  git: { windows: 'winget install Git.Git', mac: 'brew install git', default: 'sudo apt install git' },
  opencode: { default: 'https://opencode.ai/docs' },
}
const how = (id) => HELP[id][HOST] ?? HELP[id].default

// Commands the installer can run for the person, after asking (shell syntax of this computer). Missing = only the hint above.
const CURL = '{ command -v curl >/dev/null || sudo apt-get install -y curl; }'
const NVM = 'v0.42.0'
const INSTALL = {
  node: { windows: 'winget install -e --id OpenJS.NodeJS.LTS', mac: 'brew install node',
    default: `${CURL} && curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/${NVM}/install.sh | bash && . "$HOME/.nvm/nvm.sh" && nvm install --lts && nvm alias default 'lts/*'` },
  docker: {
    windows: 'winget install -e --id Docker.DockerDesktop', mac: 'brew install --cask docker',
    wsl: 'cmd.exe /c winget install -e --id Docker.DockerDesktop',
    // The distribution's packages first (Linux Mint is not supported by get.docker.com), Docker's own script otherwise.
    linux: `if command -v apt-get >/dev/null; then sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2; else ${CURL} && curl -fsSL https://get.docker.com | sudo sh; fi && sudo systemctl enable --now docker && sudo usermod -aG docker "$USER"`,
  },
  compose: { linux: 'sudo apt-get install -y docker-compose-v2 || sudo apt-get install -y docker-compose-plugin' },
  daemon: { linux: 'sudo systemctl enable --now docker' },
  opencode: { windows: 'npm install -g opencode-ai', default: `${CURL} && curl -fsSL https://opencode.ai/install | bash` },
  git: { windows: 'winget install -e --id Git.Git', mac: 'brew install git', linux: 'sudo apt-get install -y git', wsl: 'sudo apt-get install -y git' },
}
const hasApt = () => run('sh', ['-c', 'command -v apt-get']).ok
/** The command that installs a requirement here, or null when it has to be done by hand. */
export function installCommand(id, host = HOST, apt = hasApt) {
  const cmd = INSTALL[id]?.[host] ?? INSTALL[id]?.default ?? null
  if (!cmd || (host !== 'windows' && host !== 'mac' && cmd.startsWith('sudo apt-get') && !apt())) return null
  return cmd
}
/** What the person must do after installing, when this terminal cannot use it yet. */
const AFTER = {
  node: 'Open a new terminal (so it finds the new Node.js) and run the installer again.',
  docker: { windows: 'Start Docker Desktop and wait for "Engine running", then open a new terminal and run the installer again.',
    mac: 'Open Docker Desktop and wait until it is running, then run the installer again.',
    wsl: 'Start Docker Desktop on Windows, enable Settings > Resources > WSL integration for this distribution, then open a new terminal and run the installer again.',
    default: 'Log out and back in (so your user can use Docker), then run the installer again.' },
  compose: 'Open a new terminal and run the installer again.',
  daemon: 'Log out and back in (so your user can use Docker), then run the installer again.',
  opencode: 'Open a new terminal (so it finds OpenCode) and run the installer again.',
  git: 'Open a new terminal and run the installer again.',
}
const after = (id) => (typeof AFTER[id] === 'string' ? AFTER[id] : AFTER[id]?.[HOST] ?? AFTER[id]?.default)
/** Why each requirement is needed, said before offering to install it. */
const WHY = {
  node: 'it runs the installer, the och command and the Agents chat.',
  docker: 'the proxy and the dashboard run in Docker containers.',
  compose: 'it starts the containers.',
  daemon: 'the containers need the Docker engine running.',
  opencode: 'the Agents chat runs it on this computer, and it uses the models of your accounts.',
  git: 'och update downloads new versions with it.',
}

/** `{ here, text }`: here = OpenCode runs on this side (what the Agents chat's runner needs), text = everything found. */
function findOpenCode() {
  const found = []
  const cli = HOST === 'windows' ? run('cmd', ['/c', 'opencode --version'])
    : run('bash', ['-c', 'PATH="$HOME/.opencode/bin:$HOME/.local/bin:$PATH"; c=$(command -v opencode); case "$c" in ""|/mnt/*) exit 1;; esac; "$c" --version'])
  if (cli.ok) found.push(`terminal ${version(cli.out)}`)
  if (HOST === 'windows' || HOST === 'wsl') {
    const win = run(HOST === 'wsl' ? 'powershell.exe' : 'powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `if ((Get-Command opencode -ErrorAction SilentlyContinue) -or ('@opencode-aidesktop','OpenCode','ai.opencode.desktop' | Where-Object { Test-Path (Join-Path $env:LOCALAPPDATA "Programs\\$_") })) { 'yes' }`])
    if (win.out.includes('yes')) found.push('Windows')
  } else if (HOST === 'mac' && fs.existsSync('/Applications/OpenCode.app')) found.push('desktop')
  return { here: cli.ok, text: found.join(', ') }
}

const portFree = (port) => new Promise((resolve) => {
  const server = net.createServer().once('error', () => resolve(false)).once('listening', () => server.close(() => resolve(true)))
  server.listen(port, '127.0.0.1')
})

/** [{ id, name, status: 'ok' | 'warn' | 'missing', detail, fix, install, why, after }]. `missing` blocks the installation.
 *  `install` is the command the installer may offer to run. `requireOpenCode`: the installer needs OpenCode on this side
 *  (the Agents chat's runner); an update of a running install only recommends it. */
export async function checks({ ports = [], running = false, requireOpenCode = false } = {}) {
  const list = []
  const add = (name, status, detail, fix, id = null) => list.push({ id, name, status, detail, fix,
    install: id && status !== 'ok' ? installCommand(id) : null, why: id ? WHY[id] : null, after: id ? after(id) : null })
  const major = Number(process.versions.node.split('.')[0])
  // 22: the Agents chat's runner needs the WebSocket built into Node (och-runner.mjs).
  add('Node.js 22+', major >= 22 ? 'ok' : 'missing', major >= 22 ? process.versions.node : `${process.versions.node} is too old`, how('node'), 'node')
  const docker = run('docker', ['--version'])
  add('Docker', docker.ok ? 'ok' : 'missing', docker.ok ? version(docker.out) : 'not found', how('docker'), 'docker')
  const compose = run('docker', ['compose', 'version'])
  // Installed with Docker: offered only on its own when Docker is already there.
  add('Docker Compose v2', compose.ok ? 'ok' : 'missing', compose.ok ? version(compose.out) : 'not found', how('compose'), docker.ok ? 'compose' : null)
  const daemon = docker.ok && run('docker', ['info', '--format', '{{.ServerVersion}}']).ok
  add('Docker engine', daemon ? 'ok' : 'missing', daemon ? 'running' : 'not reachable', how('daemon'), docker.ok ? 'daemon' : null)
  const opencode = findOpenCode()
  const ocDetail = opencode.here ? opencode.text
    : opencode.text ? `only on ${opencode.text}: the Agents chat needs it here too` : 'not found: needed for the Agents chat and the models'
  add('OpenCode', opencode.here ? 'ok' : requireOpenCode ? 'missing' : 'warn', ocDetail, how('opencode'), 'opencode')
  const git = run('git', ['--version'])
  add('Git', git.ok ? 'ok' : 'warn', git.ok ? version(git.out) : 'not found: needed for och update', how('git'), 'git')
  if (!running) {
    for (const port of ports) {
      const free = await portFree(Number(port))
      add(`Port ${port}`, free ? 'ok' : 'missing', free ? 'free' : 'used by another program', 'Stop that program, or change OCH_PORT / OCH_DASHBOARD_PORT in .env')
    }
  }
  return list
}

export function printChecks(list) {
  const icon = { ok: green('✔'), warn: yellow('!'), missing: red('✘') }
  for (const c of list) console.log(`  ${icon[c.status]} ${c.name.padEnd(20)} ${c.status === 'ok' ? dim(c.detail) : c.detail}`)
}

/** A box with what to install, for everything missing (red) or recommended (yellow). Returns true if nothing blocks. */
export function printFixes(list) {
  const box = (items, paint, title) => {
    if (!items.length) return
    console.log(`\n  ${paint(`╭─ ${bold(title)}`)}`)
    for (const c of items) console.log(`  ${paint('│')} ${bold(c.name)}\n  ${paint('│')}   ${cyan(c.fix)}`)
    console.log(`  ${paint('╰─')}`)
  }
  const missing = list.filter((c) => c.status === 'missing')
  box(missing, red, 'Install or fix these before running the installer')
  box(list.filter((c) => c.status === 'warn'), yellow, 'Recommended')
  return missing.length === 0
}

