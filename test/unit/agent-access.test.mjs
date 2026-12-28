// Letting agents look up meetings: Deban's own switch, worked from the panel only in the copy the
// plugin downloaded, and the commands as Deban gives them. The commands here are stand-ins that run
// nothing; the panel runs nothing either. And the names of the meetings, where the recorder has gone.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createInstaller } from '../../worker/deban/install.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { agentOf, createSession } from '../../worker/deban/session.mjs'
import { AGENT_STAND_INS, startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what) {
  for (let i = 0; i < 1000; i++) {
    if (await check()) return
    await pause()
  }
  assert.fail(`never: ${what}`)
}
const OWN = '/downloaded/Deban.app'

async function setUp(t, { features = ['consent', 'disconnect', 'agent_access'], own = true, clear = null } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'agent-test-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  Object.assign(fake.state, { features })
  const kept = new Map()
  const host = {
    call: async (method, params) => {
      if (method === 'secrets.get') return { value: kept.get(params.key) ?? null }
      if (method === 'secrets.set') return kept.set(params.key, params.value), { ok: true }
      if (method === 'storage.get') return { value: kept.get(`storage:${params.key}`) ?? null }
      if (method === 'storage.set') return kept.set(`storage:${params.key}`, structuredClone(params.value)), { ok: true }
      return { ok: true }
    }
  }
  const app = { up: true, opened: 0 }
  const sleep = () => pause()
  const system = {
    port: fake.port,
    machine: () => '',
    find: async () => ({ path: own ? OWN : '/Applications/Deban.app', version: '1.0.7' }),
    listening: async () => app.up,
    open: async () => {
      app.up = true
      app.opened += 1
    },
    isDeban: async () => true,
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep }),
    sleep,
    installer: { path: OWN, offer: () => null, present: async () => true, running: async () => false, ...(clear ?? {}) }
  }
  let session = createSession(host, system)
  t.after(async () => {
    session.stop()
    await fake.close()
    rmSync(work, { recursive: true, force: true })
  })
  const connect = async () => {
    session.start({})
    await until(() => fake.asking(), 'the pairing question')
    fake.approve()
    await until(() => session.state().phase === 'idle', 'idle')
  }
  const restart = async () => {
    session.stop()
    Object.assign(app, { up: false, opened: 0 })
    session = createSession(host, system)
    await session.resume()
  }
  return { fake, app, connect, restart, get session() { return session } }
}

test('off to begin with; turned on it gives three commands, turned off none', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.session.act('agent_open')
  assert.deepEqual(x.session.state().agent, { on: false, problem: '' })
  assert.ok(!x.fake.requests.includes('POST /v1/setup/agent_access'), 'nothing is set by looking')
  await x.session.act('agent_access', { on: true })
  assert.deepEqual(x.session.state().agent, { on: true, problem: '', commands: AGENT_STAND_INS })
  assert.deepEqual(x.fake.state.posted.at(-1), ['/v1/setup/agent_access', { on: true }])
  await x.session.act('agent_access', { on: false })
  assert.deepEqual(x.session.state().agent, { on: false, problem: '' })
})

test('already on, from the window: the page asks for the commands by setting it to what it is', async (t) => {
  const x = await setUp(t)
  x.fake.state.agentOn = true
  await x.connect()
  assert.deepEqual(x.session.state().agent, { on: true, problem: '' })
  await x.session.act('agent_open')
  assert.deepEqual(x.session.state().agent.commands, AGENT_STAND_INS)
  assert.deepEqual(x.fake.state.posted.map(([path, body]) => [path, body.on]), [['/v1/setup/agent_access', true]])
  // Turned off in the window since: gone at the next look, and not turned on again.
  x.fake.state.agentOn = false
  await x.session.act('agent_open')
  assert.deepEqual(x.session.state().agent, { on: false, problem: '' })
  assert.equal(x.fake.state.agentOn, false)
})

test('a switch that cannot be written stays as it was', async (t) => {
  const x = await setUp(t)
  await x.connect()
  x.fake.state.agentRefusal = 'not_saved'
  await assert.rejects(x.session.act('agent_access', { on: true }), { code: 'not_saved' })
  assert.equal(x.session.state().agent.on, false)
})

test('an app the person installed, or one from before: no switch here, and nothing is set', async (t) => {
  for (const over of [{ own: false }, { features: ['consent', 'disconnect'] }]) {
    const x = await setUp(t, over)
    await x.connect()
    await x.session.act('agent_open')
    await x.session.act('agent_access', { on: true })
    assert.equal(x.session.state().agent, undefined, JSON.stringify(over))
    assert.equal(x.session.state().agentElsewhere, true)
    assert.ok(!x.fake.requests.includes('POST /v1/setup/agent_access'))
  }
})

test('the page opened with the recorder gone starts it and reads the switch', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.restart()
  assert.equal(x.session.state().agent, undefined)
  await x.session.act('agent_open')
  assert.equal(x.app.opened, 1)
  assert.equal(x.session.state().agent.on, false)
  assert.ok(!x.fake.requests.includes('POST /v1/meeting/start'))
})

test('names that could not be read: the plugin’s own copy is started, and nothing is recorded; a desktop app is not', async (t) => {
  for (const own of [true, false]) {
    const x = await setUp(t, { own })
    await x.connect()
    await x.restart()
    await x.session.wake()
    assert.equal(x.app.opened, 0, 'looking at the page starts nothing')
    await x.session.wake({ names: true })
    await pause(50)
    assert.equal(x.app.opened, own ? 1 : 0, `own ${own}`)
    assert.ok(!x.fake.requests.includes('POST /v1/meeting/start'))
  }
})

test('only one line of plain text is a command; a problem or a switch off gives none', () => {
  const commands = { claude: 'a', codex: 'b', orca: 'c' }
  const said = (over) => agentOf({ available: true, on: true, problem: '', commands, ...over })
  assert.deepEqual(said({}).commands, commands)
  for (const bad of ['', 'a\nb', 'a\r', 'a\u2028b', 'a\u0000', 'x'.repeat(4001), 7, undefined]) assert.equal(said({ commands: { ...commands, orca: bad } }).commands, undefined, JSON.stringify(bad)?.slice(0, 20))
  assert.equal(said({ on: false }).commands, undefined)
  assert.equal(said({ problem: 'move' }).problem, 'move')
  assert.equal(said({ available: false }), null)
  assert.equal(agentOf({ on: 'true', available: true }), null)
})

test('before the recorder is deleted, a switch that is on is said', async (t) => {
  const work = mkdtempSync(join(tmpdir(), 'agent-switch-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const installer = createInstaller({ root: join(work, 'support'), models: join(work, 'data', 'models') })
  assert.equal(await installer.agentOn(), false)
  mkdirSync(join(work, 'data'), { recursive: true })
  for (const [settings, on] of [['{"agent_access": true}', true], ['{"agent_access": "true"}', false], ['not json', false]]) {
    writeFileSync(join(work, 'data', 'config.json'), settings)
    assert.equal(await installer.agentOn(), on, settings)
  }
  for (const own of [true, false]) {
    const x = await setUp(t, { own, clear: { agentOn: async () => true, sizes: async () => ({ appBytes: 1 }) } })
    await x.connect()
    await x.session.wake()
    // Not running: what clearing would take away is asked first.
    x.app.up = false
    const { confirm } = await x.session.clear()
    assert.equal(confirm.agent, own ? true : undefined, `own ${own}`)
  }
})
