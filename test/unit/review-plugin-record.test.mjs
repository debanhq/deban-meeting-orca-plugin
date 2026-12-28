// The reviewer's findings on recording (R1-R10), each stating what should happen.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { translator } from '../../src/lib/i18n.js'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(ok, what) {
  for (let i = 0; i < 400; i++) {
    if (ok()) return
    await pause()
  }
  assert.fail(`never: ${what}`)
}
const temporary = (t) => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'review-test-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  return work
}

// Same stand-ins as test/unit/record.test.mjs: nothing on this computer is looked at.
async function setUp(t) {
  const work = temporary(t)
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const secrets = new Map()
  const noted = []
  const host = {
    call: async (method, params) => {
      if (method === 'secrets.get') return { value: secrets.get(params.key) ?? null }
      if (method === 'secrets.set') return secrets.set(params.key, params.value), { ok: true }
      if (method === 'secrets.delete') return secrets.delete(params.key), { ok: true }
      if (method === 'statusBar.update') return { ok: true }
      throw new Error(`not stood in for: ${method}`)
    }
  }
  const sleep = () => pause()
  const system = {
    installer: { path: '/downloaded/Deban.app', offer: () => null, present: async () => false },
    meetings: { started: async (id, what) => noted.push({ id, ...what }) },
    aiSet: async () => false,
    port: fake.port,
    machine: () => '',
    find: async () => ({ path: '/Applications/Deban.app', version: '1.0.5' }),
    open: async () => {},
    isDeban: async () => true,
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep }),
    sleep
  }
  const sessions = []
  const make = () => {
    const made = createSession(host, system)
    sessions.push(made)
    return made
  }
  t.after(async () => {
    sessions.forEach((s) => s.stop())
    await fake.close()
  })
  return { fake, noted, make, session: make() }
}

async function toMeeting(x) {
  x.session.start({ consent: true, language: 'zh' })
  if (!x.fake.connections.size) {
    await until(() => x.fake.asking(), 'pairing')
    x.fake.approve()
  }
  await until(() => x.fake.waitingToStart(), 'start question')
  await until(() => x.session.state().phase === 'waiting' && x.fake.waitingToStart(), 'waiting')
  x.fake.confirm()
  await until(() => x.session.state().phase === 'meeting', 'meeting')
}

test('R2 "try again" after losing Deban shows that meeting, and asks for no new one', async (t) => {
  const x = await setUp(t)
  await toMeeting(x, null)
  x.fake.state.impostor = true
  await until(() => x.session.state().phase === 'lost', 'lost')
  // Deban meanwhile ended it, as after a crash.
  x.fake.end({ state: 'incomplete', reason: 'unknown' })
  x.fake.state.impostor = false
  const asked = x.fake.requests.filter((r) => r === 'POST /v1/meeting/start').length
  x.session.start({ consent: true, language: 'zh' })
  await pause(300)
  assert.equal(x.fake.requests.filter((r) => r === 'POST /v1/meeting/start').length, asked, 'a new recording was requested')
  assert.equal(x.session.state().phase, 'ended')
})

test('R3 a meeting opened again while still being written is watched until it is final', async (t) => {
  const x = await setUp(t)
  await toMeeting(x, null)
  const id = x.fake.state.current
  x.fake.end({ state: 'finishing' })
  await until(() => x.session.state().phase === 'finishing', 'finishing')
  x.session.stop()
  const again = x.make()
  // Not awaited: a fix that goes on watching does not finish until the meeting does.
  again.review(id, { language: 'zh' })
  await until(() => again.state().phase === 'finishing', 'finishing again')
  x.fake.set({ state: 'final' }, id)
  await pause(400)
  assert.equal(again.state().phase, 'ended', 'stuck: nobody looks again')
})

test('R4 a computer that stayed silent to the end is still said after the meeting', async (t) => {
  const x = await setUp(t)
  await toMeeting(x, null)
  x.fake.set({ silent: true })
  await until(() => x.session.state().meeting.computerSilent === true, 'silent shown')
  const id = x.fake.state.current
  // As Deban does: the flag goes back to false when the meeting ends.
  x.fake.set({ silent: false }, id)
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  const { meeting } = x.session.state()
  assert.ok(meeting.computerSilent || meeting.missing.length, 'ends as complete, with no word of the silence')
})

test('R5 one bad answer while waiting for consent does not give up on a meeting that began', async (t) => {
  const x = await setUp(t)
  x.session.start({ consent: true, language: 'zh' })
  await until(() => x.fake.asking(), 'pairing')
  x.fake.approve()
  await until(() => x.session.state().phase === 'waiting' && x.fake.waitingToStart(), 'waiting')
  x.fake.state.impostor = true
  await pause(25)
  x.fake.confirm()
  x.fake.state.impostor = false
  await pause(400)
  assert.equal(x.session.state().phase, 'meeting', `Deban records, the plugin says ${x.session.state().phase}`)
})

