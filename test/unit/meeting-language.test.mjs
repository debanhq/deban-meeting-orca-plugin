// The language of a meeting, picked on the start page and told to Deban only as a meeting is begun.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { recordHandlers } from '../../worker/index.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what) {
  for (let i = 0; i < 1000; i++) {
    if (await check()) return
    await pause()
  }
  assert.fail(`never: ${what}`)
}

// `kept`: the plugin's storage and secrets, which outlive a session as over a restart of Orca.
async function setUp(t, { features = ['consent', 'disconnect', 'meeting_language'], meetingLanguage = 'ja' } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'language-test-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  Object.assign(fake.state, { features, meetingLanguage })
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
  const sleep = () => pause()
  // The recorder: running, or gone until it is opened.
  const app = { up: true, opened: 0 }
  const system = {
    port: fake.port,
    machine: () => '',
    find: async () => ({ path: '/Applications/Deban.app', version: '1.0.6' }),
    listening: async () => app.up,
    open: async () => {
      app.up = true
      app.opened += 1
    },
    isDeban: async () => true,
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep }),
    sleep,
    installer: { path: '/downloaded/Deban.app', offer: () => null, present: async () => false, running: async () => false }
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
  const begin = (meetingLanguage) =>
    recordHandlers(session, { host, meetings: { list: async () => [], note: async () => {} } })['record.start']({ fresh: true, consent: true, ...(meetingLanguage ? { meetingLanguage } : {}) })
  const starts = () => fake.requests.filter((each) => each === 'POST /v1/meeting/start').length
  // Orca started again, with the recorder gone by itself: a new process, the same storage.
  const restart = async () => {
    session.stop()
    Object.assign(app, { up: false, opened: 0 })
    session = createSession(host, system)
    await session.resume()
  }
  return {
    fake, app, kept, connect, begin, starts, restart,
    get session() {
      return session
    }
  }
}

test('nothing is said of a language before connecting; then what Deban remembers', async (t) => {
  const x = await setUp(t)
  assert.equal(x.session.state().meetingLanguage, undefined)
  assert.equal(x.session.state().languageInDeban, undefined)
  await x.connect()
  assert.equal(x.session.state().meetingLanguage, 'ja')
})

test('the one picked goes with the start, and with nothing else', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.begin('en')
  await until(() => x.session.state().phase === 'meeting', 'a meeting')
  assert.equal(x.fake.state.startLanguage, 'en')
  assert.equal(x.session.state().meetingLanguage, 'en')
  assert.ok(!x.fake.requests.some((each) => each.includes('/v1/setup/meeting_language')))
})

test('a yes from a page that showed no language starts nothing; the page then shows it, and the next yes records in it', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.begin()
  await until(() => x.session.state().note === 'checkLanguage', 'the note')
  assert.equal(x.starts(), 0)
  assert.equal(x.session.state().unstarted, true)
  assert.equal(x.session.state().meetingLanguage, 'ja')
  await x.begin('ja')
  await until(() => x.session.state().phase === 'meeting', 'a meeting')
  assert.equal(x.fake.state.startLanguage, 'ja')
})

test('where Deban remembers none and none is picked, nothing is begun and the person is told to pick', async (t) => {
  const x = await setUp(t, { meetingLanguage: '' })
  await x.connect()
  assert.equal(x.session.state().meetingLanguage, '')
  await x.begin()
  await until(() => x.session.state().note === 'pickLanguage', 'the note')
  assert.equal(x.starts(), 0)
  await x.begin('zh')
  await until(() => x.session.state().phase === 'meeting', 'a meeting')
  assert.equal(x.fake.state.startLanguage, 'zh')
})

test('a language that is none of the three counts as none', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.begin('fr')
  await until(() => x.session.state().note === 'checkLanguage', 'the note')
  assert.equal(x.starts(), 0)
})

test('a language Deban cannot write down begins nothing and is said in a few words', async (t) => {
  const x = await setUp(t)
  await x.connect()
  x.fake.state.languageUnsaved = true
  await x.begin('en')
  await until(() => x.session.state().note === 'languageNotSaved', 'the note')
  assert.equal(x.session.state().phase, 'idle')
})

test('a Deban from before is sent no language, and the page is told to send the person to it', async (t) => {
  const x = await setUp(t, { features: ['consent', 'disconnect'] })
  await x.connect()
  assert.equal(x.session.state().languageInDeban, true)
  assert.equal(x.session.state().meetingLanguage, undefined)
  await x.begin()
  await until(() => x.session.state().phase === 'meeting', 'a meeting')
  assert.equal(x.fake.state.startLanguage, null)
})

test('after Orca is started again with the recorder gone, the last language is shown, and that is what goes with the yes', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.restart()
  assert.equal(x.app.opened, 0)
  assert.equal(x.session.state().meetingLanguage, 'ja')
  await x.begin(x.session.state().meetingLanguage)
  await until(() => x.session.state().phase === 'meeting', `a meeting, at ${x.session.state().phase}`)
  assert.equal(x.app.opened, 1)
  assert.equal(x.fake.state.startLanguage, 'ja')
})

test('where the desktop app’s language was changed since, what was on the page is what is recorded in', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.restart()
  x.fake.state.meetingLanguage = 'en'
  assert.equal(x.session.state().meetingLanguage, 'ja')
  await x.begin('ja')
  await until(() => x.session.state().phase === 'meeting', 'a meeting')
  assert.equal(x.fake.state.startLanguage, 'ja')
  assert.equal(x.fake.state.meetingLanguage, 'ja')
})

test('with nothing kept and the recorder not running, the yes wakes it and records nothing until a language is seen', async (t) => {
  const x = await setUp(t)
  // Connected once by a version that kept no language: just updated.
  await x.connect()
  x.kept.delete('storage:language')
  await x.restart()
  assert.equal(x.session.state().meetingLanguage, undefined)
  assert.equal(x.session.state().languageInDeban, undefined)
  await x.begin()
  await until(() => x.session.state().note === 'checkLanguage', `the note, at ${x.session.state().phase}`)
  assert.equal(x.app.opened, 1)
  assert.equal(x.starts(), 0)
  assert.equal(x.session.state().meetingLanguage, 'ja')
})

test('an empty language is kept as empty: none is shown picked, and nothing starts without one', async (t) => {
  const x = await setUp(t, { meetingLanguage: '' })
  await x.connect()
  await x.restart()
  assert.equal(x.session.state().meetingLanguage, '')
  await x.begin()
  await until(() => x.session.state().note === 'pickLanguage', 'the note')
  assert.equal(x.starts(), 0)
})

test('a Deban from before is remembered as one, and starts as before', async (t) => {
  const x = await setUp(t, { features: ['consent', 'disconnect'] })
  await x.connect()
  await x.restart()
  assert.equal(x.session.state().languageInDeban, true)
  await x.begin()
  await until(() => x.session.state().phase === 'meeting', 'a meeting')
})

test('a language shown from before, which the Deban there now cannot take, starts nothing', async (t) => {
  const x = await setUp(t)
  await x.connect()
  await x.restart()
  x.fake.state.features = ['consent', 'disconnect']
  await x.begin('ja')
  await until(() => x.session.state().note === 'languageElsewhere', 'the note')
  assert.equal(x.starts(), 0)
  assert.equal(x.session.state().languageInDeban, true)
  await x.begin()
  await until(() => x.session.state().phase === 'meeting', 'a meeting')
})
