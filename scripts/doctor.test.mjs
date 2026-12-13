import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checks, installCommand } from './doctor.mjs'

test('each computer gets its own install command, and apt ones only where apt exists', () => {
  assert.match(installCommand('opencode', 'linux'), /opencode\.ai\/install \| bash/)
  assert.equal(installCommand('opencode', 'windows'), 'npm install -g opencode-ai')
  assert.match(installCommand('docker', 'linux'), /docker\.io docker-compose-v2.*get\.docker\.com.*usermod -aG docker/)
  assert.match(installCommand('docker', 'wsl'), /winget install -e --id Docker\.DockerDesktop/)
  assert.match(installCommand('node', 'linux'), /nvm-sh\/nvm\/v\d+\.\d+\.\d+\/install\.sh.*nvm install --lts/)
  assert.equal(installCommand('git', 'linux', () => true), 'sudo apt-get install -y git')
  assert.equal(installCommand('git', 'linux', () => false), null)   // no apt: only the hint
  assert.equal(installCommand('daemon', 'wsl'), null)                 // Docker Desktop is started by hand
  assert.equal(installCommand('nothing', 'linux'), null)
})

test('the installer requires OpenCode on this side; an update only recommends it', async () => {
  const strict = (await checks({ requireOpenCode: true })).find((c) => c.id === 'opencode')
  const loose = (await checks()).find((c) => c.id === 'opencode')
  if (strict.status === 'ok') return assert.equal(loose.status, 'ok')
  assert.equal(strict.status, 'missing')
  assert.equal(loose.status, 'warn')
  assert.ok(strict.why && strict.after)
})

test('every check that can be installed says why and what to do after', async () => {
  for (const c of await checks()) {
    if (c.install) assert.ok(c.why && c.after, c.name)
    if (c.status === 'ok') assert.equal(c.install, null, c.name)
  }
})
