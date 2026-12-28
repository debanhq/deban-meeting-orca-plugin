// With nobody at the panel and nothing going on, the plugin stops asking the recorder it fetched, so
// that it goes by its own rule; a click, or the recording page, brings it back. Never while it
// records, is paused, finishes, fetches its model or waits for the person to answer.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createPresence, SAY_EVERY } from '../../src/lib/presence.js'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession, HOLD_FOR, REST_AFTER } from '../../worker/deban/session.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const OWN = '/downloaded/Deban.app'
const REST = 150
const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what) {
  for (let i = 0; i < 400; i++) {
    if (await check()) return
    await pause()
  }
  assert.fail(`never: ${what}`)
}

async function plugin(context, { app = OWN, quittable = true, setup = null, ready = true, models = null, system = {}, ...limits } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'idle-test-'))
  const fake = await startFakeDeban({ pairFolder: join(work, 'pair') })
  Object.assign(fake.state, { quittable, ready, models, features: ['consent', 'disconnect', ...(setup ? ['setup'] : [])], setup })
  const kept = new Map()
  // What the status bar shows at the moment: '' when the item is put away.
  const bar = { text: '' }
  const host = {
    call: async (method, params) => {
      if (method === 'statusBar.update') bar.text = params.visible ? params.text : ''
      if (method === 'secrets.get' || method === 'storage.get') return { value: kept.get(params.key) ?? null }
      if (method === 'secrets.set' || method === 'storage.set') return kept.set(params.key, structuredClone(params.value)), { ok: true }
      if (method === 'secrets.delete') return kept.delete(params.key), { ok: true }
      return { ok: true }
    }
  }
  const deban = { gone: false, opened: 0 }
  const options = {
    handoffs: { started: async () => {}, counted: async () => {}, list: async () => [], silent: async () => {} },
    port: fake.port, machine: () => '', tick: 10, restAfter: REST, ...limits,
    find: async () => ({ path: app, version: '1.0.5' }),
    installer: { path: OWN, offer: () => null, present: async () => true, running: async () => false, waiting: async () => false },
    listening: async () => !deban.gone,
    open: async () => {
      deban.opened += 1
      deban.gone = false
    },
    isDeban: async () => true,
    prepare: () => prepareSecret(join(work, 'pair')),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep: () => pause() }),
    sleep: () => pause(),
    ...(typeof system === 'function' ? system(deban, fake) : system)
  }
  const session = createSession(host, options)
  /** The plugin as Orca starts it again, over what it had written down. */
  const again = () => {
    session.stop()
    const next = createSession(host, options)
    context.after(() => next.stop())
    return next
  }
  context.after(async () => {
    session.stop()
    await fake.close()
    rmSync(work, { recursive: true, force: true })
  })
  /** What was asked of the recorder over the connection while `ms` went by with nobody there. */
  const asked = async (ms = 120) => {
    const before = fake.requests.length
    for (const end = Date.now() + ms; Date.now() < end;) {
      await session.beat()
      await pause()
    }
    return fake.requests.length - before
  }
  const connect = async () => {
    session.start({ consent: false })
    await until(() => fake.asking() || ['idle', 'setup', 'models', 'loading'].includes(session.state().phase), 'the question or a page')
    if (fake.asking()) fake.approve()
  }
  const meeting = async () => {
    session.start({ consent: true })
    await until(() => fake.asking() || session.state().phase === 'meeting', 'the meeting')
    if (fake.asking()) fake.approve()
    await until(() => session.state().phase === 'meeting', 'the meeting')
  }
  return { fake, session, deban, asked, connect, meeting, bar, again, kept }
}
const away = () => pause(REST + 50)

test('after a meeting, with nobody there, nothing more is asked of the recorder', async (context) => {
  const x = await plugin(context)
  await x.meeting()
  await away() // a long meeting nobody clicked in
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'the end')
  assert.ok((await x.asked(60)) > 0, 'the wait is counted from the end of the meeting')
  await away()
  assert.equal(await x.asked(), 0)
  assert.deepEqual(await x.session.level(), { ok: false })
  assert.equal((await x.session.titles([x.fake.state.asked.meeting])).size, 0)
  // The panel says somebody is there again: asked at once.
  const before = x.fake.requests.length
  x.session.here()
  await until(() => x.fake.requests.length > before, 'asked again')
})

test('a meeting, running or paused, is watched with nobody there', async (context) => {
  const x = await plugin(context)
  await x.meeting()
  await away()
  const watched = async () => {
    const before = x.fake.requests.length
    await pause(120)
    return x.fake.requests.length - before
  }
  assert.ok((await watched()) > 0, 'recording')
  x.fake.meetings.get(x.fake.state.current).state = 'paused'
  await pause(60)
  assert.ok((await watched()) > 0, 'paused')
  assert.equal(x.session.state().phase, 'meeting')
})

test('a meeting being finished, or with lines still to be written, is watched with nobody there', async (context) => {
  for (const after of [{ state: 'finishing' }, { state: 'final', unsaved: 2 }]) {
    const x = await plugin(context)
    await x.meeting()
    const meeting = x.fake.meetings.get(x.fake.state.current)
    Object.assign(meeting, after)
    x.fake.state.current = null
    await pause(60)
    await away()
    const before = x.fake.requests.length
    await pause(150)
    assert.ok(x.fake.requests.length > before, JSON.stringify(after))
  }
})

test('the model being fetched, and a box waiting to be answered, are waited for; an untouched set-up page is not', async (context) => {
  const setup = (computer, state) => ({ setup: { permissions: { microphone: 'notAsked', computer }, names: null }, ready: false, models: { state, done: 1, total: 9 } })
  for (const [computer, state, waited] of [['granted', 'downloading', true], ['granted', 'loading', true], ['asking', 'waiting', true],
    ['notAsked', 'waiting', false]]) {
    const x = await plugin(context, setup(computer, state))
    await x.connect()
    await until(() => x.session.state().phase === 'setup', `the set-up page (${computer}, ${state})`)
    await away()
    const before = x.fake.requests.length
    await pause(150)
    assert.equal(x.fake.requests.length > before, waited, `${computer} ${state}`)
    assert.equal(x.session.state().phase, waited ? 'setup' : 'idle', `${computer} ${state}`)
  }
})

test('a Deban that is not the plugin’s to let go of is asked as before', async (context) => {
  for (const [app, quittable] of [['/Applications/Deban.app', true], [OWN, false]]) {
    const x = await plugin(context, { app, quittable })
    await x.connect()
    await until(() => x.session.state().phase === 'idle', 'connected')
    await away()
    assert.ok((await x.asked()) > 0, `${app} ${quittable}`)
  }
})

test('after it has gone, nothing starts it until the recording page is opened or a click; then no new pairing', async (context) => {
  const x = await plugin(context)
  await x.meeting()
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'the end')
  await away()
  await x.session.beat()
  x.deban.gone = true // three minutes later it has left
  await x.asked()
  x.session.here() // the panel is looked at: nothing is started by that
  await pause(80)
  assert.equal(x.deban.opened, 0)
  const pairings = () => x.fake.requests.filter((each) => each === 'POST /v1/pair').length
  const before = pairings()
  await away()
  await x.session.beat()
  await x.session.wake() // the recording page is opened
  // The page of the ended meeting stays as it is while the recorder is started behind it.
  await until(() => x.session.state().phase === 'ended' && x.deban.opened === 1, 'started again')
  assert.equal(x.fake.state.asked.status, 'started', 'nothing was asked that records')
  await x.meeting()
  assert.equal(pairings(), before, 'the key that was kept is used')
  // Opened while it is there, the page starts nothing more.
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'the end')
  await x.session.wake()
  await pause(60)
  assert.equal(x.deban.opened, 1)
})

test('a click on a Deban just started holds while the model is read; no second click', async (context) => {
  const setup = { permissions: { microphone: 'granted', computer: 'granted' }, names: ['me'] }
  const x = await plugin(context, { setup, ready: false, models: { state: 'loading', done: 0, total: 9 } })
  x.session.start({ consent: true })
  await until(() => x.fake.asking() || x.session.state().phase === 'loading', 'loading')
  if (x.fake.asking()) x.fake.approve()
  await until(() => x.session.state().phase === 'loading', 'loading')
  await pause(80)
  assert.equal(x.session.state().phase, 'loading', 'the set-up page is not shown')
  Object.assign(x.fake.state, { ready: true, models: { state: 'ready', done: 9, total: 9 } })
  await until(() => x.fake.asking() || x.session.state().phase === 'meeting', 'the meeting')
  if (x.fake.asking()) x.fake.approve()
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
})

test('a click does not hold past anything the person still has to answer', async (context) => {
  for (const setup of [{ permissions: { microphone: 'granted', computer: 'notAsked' }, names: ['me'] }]) {
    const x = await plugin(context, { setup, ready: false, models: { state: 'loading', done: 0, total: 9 } })
    x.session.start({ consent: true })
    await until(() => x.fake.asking() || x.session.state().phase === 'setup', 'the set-up page')
    if (x.fake.asking()) x.fake.approve()
    await until(() => x.session.state().phase === 'setup', 'the set-up page')
    Object.assign(x.fake.state, { ready: true, models: { state: 'ready', done: 9, total: 9 } })
    await pause(120)
    assert.equal(x.session.state().phase, 'setup')
    assert.equal(x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length, 0)
  }
})

// A click with its yes on a Deban still reading its model, and then whatever the person or Deban
// does, before the model is there.
const LOADING = { setup: { permissions: { microphone: 'granted', computer: 'granted' }, names: ['me'] }, ready: false,
  models: { state: 'loading', done: 0, total: 9 } }
const started = (x) => x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length
const NOT_RECORDING = '⚠ This recording didn’t start'
async function held(context, limits = {}, start = {}) {
  const x = await plugin(context, { ...LOADING, ...limits })
  x.session.start({ consent: true, ...start })
  await until(() => x.fake.asking() || x.session.state().phase === 'loading', 'loading')
  if (x.fake.asking()) x.fake.approve()
  await until(() => x.session.state().phase === 'loading', 'loading')
  assert.equal(x.session.state().held, true)
  return x
}
const read = (x) => Object.assign(x.fake.state, { ready: true, models: { state: 'ready', done: 9, total: 9 } })
// The yes is not used: said on the page, and in the status bar unless it was the person's doing.
async function notUsed(x, what, byPerson) {
  await pause(40)
  assert.equal(x.session.state().unstarted, true, what)
  assert.notEqual(x.session.state().held, true, what)
  assert.equal(x.bar.text, byPerson ? '' : NOT_RECORDING, what)
  read(x)
  await pause(150)
  assert.equal(started(x), 0, `${what}: nothing was asked that records`)
  assert.notEqual(x.session.state().phase, 'meeting', what)
  assert.equal(x.session.state().unstarted, true, `${what}: still said`)
  // The next click records, and nothing of the old one is left.
  await x.meeting()
  assert.notEqual(x.session.state().unstarted, true, what)
  assert.notEqual(x.bar.text, NOT_RECORDING, what)
}

test('a click held for the model outlasts a panel that says nothing at all', async (context) => {
  const x = await held(context, {}, { load: 'one' })
  await pause(200)
  read(x)
  await until(() => {
    if (x.fake.asking()) x.fake.approve()
    return x.session.state().phase === 'meeting'
  }, 'the meeting')
  assert.notEqual(x.session.state().unstarted, true)
})

test('past a minute the click is not used, and that is said until it is looked at', async (context) => {
  const x = await held(context, { holdFor: 100 })
  await until(() => x.bar.text === NOT_RECORDING, 'the status bar')
  x.session.state({})
  assert.equal(x.bar.text, NOT_RECORDING, 'a look from a page out of sight is not a look')
  await notUsed(x, 'too long', false)

  const y = await held(context, { holdFor: 100 })
  await until(() => y.bar.text === NOT_RECORDING, 'the status bar')
  y.session.state({ seen: true })
  await until(() => y.bar.text === '', 'put away once looked at')
  assert.equal(y.session.state().unstarted, true, 'the page still says it')
})

test('back and cancel let the click go, said on the page only', async (context) => {
  const left = await held(context)
  left.session.state({ left: true })
  await notUsed(left, 'left the page', true)
  const cancelled = await held(context)
  await cancelled.session.act('cancel', {})
  await notUsed(cancelled, 'cancelled', true)
})

test('a panel loaded again lets the click go and says so', async (context) => {
  const x = await held(context, {}, { load: 'one' })
  x.session.state({ load: 'one' })
  await pause(20)
  assert.notEqual(x.session.state().unstarted, true)
  x.session.state({ load: 'two' })
  await notUsed(x, 'loaded again', false)
})

test('a model to be fetched lets the click go and says so', async (context) => {
  const x = await held(context)
  x.fake.state.models = { state: 'waiting', done: 0, total: 9 }
  await until(() => x.session.state().phase === 'setup', 'the set-up page')
  await notUsed(x, 'to be fetched', false)
})

test('a click that ends in anything but a meeting is said', async (context) => {
  const x = await held(context)
  x.fake.state.setup = { permissions: { microphone: 'granted', computer: 'notAsked' }, names: ['me'] }
  x.fake.state.models = { state: 'ready', done: 9, total: 9 }
  x.fake.state.ready = true
  await until(() => x.session.state().phase === 'setup', 'the set-up page')
  await until(() => x.bar.text === NOT_RECORDING, 'the status bar')
  assert.equal(x.session.state().unstarted, true)
  assert.equal(started(x), 0)
})

test('the limit is a minute', () => {
  assert.equal(HOLD_FOR, 60_000)
})

test('an earlier meeting clicked while the recorder is being started again is what is opened', async (context) => {
  const x = await plugin(context)
  await x.meeting()
  const id = x.fake.state.current
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'the end')
  await away()
  await x.session.beat()
  x.deban.gone = true
  // As the panel sends them: the page opened, and at once the meeting on it.
  const woken = x.session.wake()
  const read = x.session.review(id)
  await woken
  await read.finished
  assert.equal(x.session.state().phase, 'ended')
  assert.equal(x.session.state().meeting.id, id)
})

test('the panel says it is used when opened, brought back or operated, and not for being on screen', () => {
  let at = 0
  let said = 0
  let drawing = true
  const listeners = {}
  const page = { addEventListener: (kind, listener) => (listeners[kind] = listener) }
  const tick = createPresence({ say: () => (said += 1), page, frame: (then) => drawing && then(), now: () => at })
  const run = (ms) => {
    const before = said
    for (const end = at + ms; at < end;) {
      at += SAY_EVERY
      tick()
    }
    return said - before
  }
  assert.equal(said, 1, 'opened')
  assert.equal(run(20 * 60_000), 0, 'left on screen')
  listeners.pointerdown()
  listeners.wheel()
  assert.equal(said, 2, 'operated, said once')
  drawing = false // behind another tab: no frame comes
  assert.equal(run(60_000), 0, 'out of view')
  drawing = true
  assert.equal(run(30_000), 1, 'brought back into view')
})

test('the wait is six and a half minutes, so that with Deban’s own three it is about ten', () => {
  assert.equal(REST_AFTER, 390_000)
})

// Every way start() can be pressed while something else is under way. A yes either goes with what is
// being made ready, or is said to have started nothing: it is never just dropped.
const gate = () => {
  let open
  const shut = new Promise((resolve) => (open = resolve))
  return { shut, open }
}
const YES = { consent: true, fresh: true, load: 'one' }
const asked = (x) => x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length
async function records(x, what) {
  await until(() => {
    if (x.fake.asking()) x.fake.approve()
    return x.session.state().phase === 'meeting'
  }, `the meeting (${what}), at ${x.session.state().phase}`)
  await pause(40)
  assert.notEqual(x.session.state().unstarted, true, what)
  assert.notEqual(x.bar.text, NOT_RECORDING, what)
  assert.equal(asked(x), 1, what)
}
async function refused(x, what) {
  await pause(60)
  assert.equal(x.session.state().unstarted, true, what)
  assert.equal(x.bar.text, NOT_RECORDING, what)
}
async function connected(context, options) {
  const x = await plugin(context, options)
  await x.connect()
  await until(() => x.session.state().phase === 'idle', `connected, at ${x.session.state().phase}`)
  return x
}
const at = (x, phase) => until(() => x.session.state().phase === phase, `${phase}, at ${x.session.state().phase}`)

test('pressed at once on coming back to a Deban that had left: the click is not overtaken by the waking', async (context) => {
  const slow = gate()
  const x = await connected(context, { system: (deban) => ({ open: async () => (await slow.shut, (deban.opened += 1), (deban.gone = false)) }) })
  await away()
  await x.session.beat()
  x.deban.gone = true
  const woken = x.session.wake()
  await pause(30)
  x.session.start(YES)
  await pause(30)
  slow.open()
  await woken
  await records(x, 'woken and pressed')
})

test('busy, getting ready without a yes: the yes goes with it', async (context) => {
  for (const where of ['checking', 'opening']) {
    const slow = gate()
    let wait = false
    const x = await connected(context, {
      system: (deban) => ({
        find: async () => (wait && where === 'checking' && (await slow.shut), { path: OWN, version: '1.0.5' }),
        open: async () => (wait && where === 'opening' && (await slow.shut), (deban.gone = false))
      })
    })
    wait = true
    if (where === 'opening') x.deban.gone = true
    x.session.start({ consent: false, fresh: true })
    await at(x, where)
    x.session.start(YES)
    await pause(30)
    slow.open()
    await records(x, where)
  }
})

test('busy, the pairing question up from a look without a yes: the yes goes with it', async (context) => {
  const x = await plugin(context)
  x.session.start({ consent: false })
  await until(() => x.fake.asking(), 'the question')
  x.session.start(YES)
  await pause(30)
  assert.notEqual(x.session.state().unstarted, true)
  await records(x, 'pairing')
  assert.equal(x.fake.requests.filter((each) => each === 'POST /v1/pair').length, 1)
})

test('busy, the model being read after a look without a yes: the yes goes with it', async (context) => {
  const x = await plugin(context, { ready: false, models: { state: 'loading', done: 0, total: 9 } })
  x.session.start({ consent: false })
  await until(() => x.fake.asking(), 'the question')
  x.fake.approve()
  await at(x, 'loading')
  x.session.start(YES)
  await pause(30)
  Object.assign(x.fake.state, { ready: true, models: { state: 'ready', done: 9, total: 9 } })
  await records(x, 'loading')
})

test('busy, a yes already waiting: pressed again, the minute is counted from the last press', async (context) => {
  const x = await held(context, { holdFor: 400 }, { load: 'one' })
  await pause(250)
  x.session.start(YES)
  await pause(250)
  read(x)
  await records(x, 'pressed again')
})

test('busy, Deban already asked: pressed again, it is not asked twice', async (context) => {
  const x = await connected(context)
  const { confirm } = x.fake
  x.fake.confirm = () => {}
  x.session.start(YES)
  await until(() => asked(x) === 1, 'asked')
  x.session.start(YES)
  await pause(60)
  assert.notEqual(x.session.state().unstarted, true)
  x.fake.confirm = confirm
  x.fake.confirm()
  await records(x, 'asked')
})

test('busy, an older Deban waiting for the answer in its window: pressed again, it is not asked twice', async (context) => {
  const x = await plugin(context)
  x.fake.state.features = []
  await x.connect()
  await at(x, 'idle')
  x.session.start(YES)
  await at(x, 'waiting')
  await until(() => x.fake.waitingToStart(), 'Deban has it')
  x.session.start(YES)
  await pause(60)
  assert.equal(x.session.state().phase, 'waiting')
  assert.notEqual(x.session.state().unstarted, true)
  x.fake.confirm()
  await records(x, 'window')
})

test('busy, a meeting going on: it stays, and nothing says it has not started', async (context) => {
  const x = await plugin(context)
  await x.meeting()
  x.session.start(YES)
  await pause(60)
  assert.equal(x.session.state().phase, 'meeting')
  assert.notEqual(x.session.state().unstarted, true)
  assert.notEqual(x.bar.text, NOT_RECORDING)
  assert.equal(asked(x), 1)
})

test('busy, the meeting before still being finished: not started, and the status bar keeps saying so', async (context) => {
  const x = await plugin(context)
  await x.meeting()
  const meeting = x.fake.meetings.get(x.fake.state.current)
  meeting.state = 'finishing'
  x.fake.state.current = null
  await at(x, 'finishing')
  x.session.start(YES)
  await refused(x, 'finishing')
  meeting.state = 'final'
  await at(x, 'ended')
  await refused(x, 'ended')
  x.session.state({ seen: true })
  await until(() => x.bar.text !== NOT_RECORDING, 'looked at')
  assert.equal(asked(x), 1)
})

test('busy, Deban Meeting being downloaded: not started', async (context) => {
  const fetching = gate()
  let there = false
  const x = await plugin(context, {
    system: {
      find: async () => (there ? { path: OWN, version: '1.0.5' } : null),
      installer: { path: OWN, offer: () => ({ bytes: 10 }), present: async () => there, running: async () => false, waiting: async () => false,
        download: async () => (await fetching.shut, (there = true)) }
    }
  })
  x.session.start({ consent: false })
  await at(x, 'noApp')
  x.session.download({})
  await at(x, 'downloading')
  x.session.start(YES)
  await refused(x, 'downloading')
  fetching.open()
  await until(() => x.fake.asking(), 'the download done')
  x.fake.approve()
  await at(x, 'idle')
  await refused(x, 'after the download')
  assert.equal(asked(x), 0)
})

test('busy, a model to be fetched, or a recorder that could not start: not started', async (context) => {
  for (const [phase, state] of [['models', { models: { state: 'waiting', done: 0, total: 9 } }],
    ['startFailed', { startFailed: true }]]) {
    const x = await plugin(context, { ready: false })
    Object.assign(x.fake.state, state)
    await x.connect()
    await at(x, phase)
    x.session.start(YES)
    await refused(x, phase)
    assert.equal(x.session.state().phase, phase)
    assert.equal(asked(x), 0)
  }
})

test('busy, an earlier meeting being opened: not started, and opening it does not wipe that', async (context) => {
  const slow = gate()
  let wait = false
  const x = await plugin(context, { system: { find: async () => (wait && (await slow.shut), { path: OWN, version: '1.0.5' }) } })
  await x.meeting()
  const id = x.fake.state.current
  x.fake.end()
  await at(x, 'ended')
  wait = true
  x.session.review(id, {})
  await at(x, 'checking')
  x.session.start(YES)
  await pause(30)
  wait = false
  slow.open()
  await at(x, 'ended')
  await refused(x, 'reread')
  assert.equal(asked(x), 1)
})

test('not busy by its page, but disconnecting, clearing the downloads or restarting: not started', async (context) => {
  for (const what of ['disconnect', 'clear', 'restart']) {
    const slow = gate()
    let wait = false
    const x = await connected(context, {
      system: (deban) => ({
        isDeban: async () => (wait && what === 'disconnect' && (await slow.shut), true),
        find: async () => (wait && what === 'restart' && (await slow.shut), { path: OWN, version: '1.0.5' }),
        installer: { path: OWN, offer: () => null, present: async () => true, waiting: async () => false, sizes: async () => ({}),
          running: async () => (wait && what === 'clear' && (await slow.shut), false), clear: async () => ({ removedModels: false }) }
      })
    })
    wait = true
    if (what !== 'disconnect') x.deban.gone = true
    const under = what === 'clear' ? x.session.clear({ confirmed: true }) : x.session.act(what, { confirmed: true })
    await pause(30)
    x.session.start(YES)
    await refused(x, what)
    wait = false
    slow.open()
    await under
    await pause(150)
    await refused(x, `after ${what}`)
    assert.equal(asked(x), 0, what)
  }
})

test('pressed while the plugin is still looking for a meeting of an earlier run: the click is not taken over', async (context) => {
  const slow = gate()
  let wait = false
  const x = await connected(context, { system: { isDeban: async () => (wait && ((wait = false), await slow.shut), true) } })
  wait = true
  const resumed = x.session.resume()
  await pause(30)
  Object.assign(x.fake.state, { ready: false, models: { state: 'loading', done: 0, total: 9 } })
  x.session.start(YES)
  await at(x, 'loading')
  slow.open()
  await resumed
  read(x)
  await records(x, 'resume')
})

test('busy, pressed without a yes: what is under way goes on, and nothing is said', async (context) => {
  const x = await plugin(context)
  x.session.start({ consent: false })
  await until(() => x.fake.asking(), 'the question')
  x.session.start({ consent: false })
  await pause(30)
  assert.equal(x.session.state().phase, 'pairing')
  assert.notEqual(x.session.state().unstarted, true)
  x.fake.approve()
  await at(x, 'idle')
  assert.equal(asked(x), 0)
})

test('a yes not sent from the start card goes back to the earlier meeting, and says nothing new started', async (context) => {
  let trusted = true
  const x = await plugin(context, { system: { isDeban: async () => trusted } })
  await x.meeting()
  const id = x.fake.state.current
  x.fake.end()
  await at(x, 'ended')
  trusted = false
  x.session.review(id, {})
  await at(x, 'untrusted')
  trusted = true
  x.session.start({ consent: true })
  await at(x, 'ended')
  await refused(x, 'back to the earlier one')
  assert.equal(x.session.state().meeting.id, id)
  assert.equal(asked(x), 1)
})

test('a yes that finds a meeting already being finished starts nothing, and says so', async (context) => {
  const x = await connected(context)
  x.fake.state.asked = { connection: [...x.fake.connections.keys()][0] }
  const id = x.fake.confirm()
  x.fake.meetings.get(id).state = 'finishing'
  x.session.start(YES)
  await at(x, 'finishing')
  await refused(x, 'found finishing')
  assert.equal(asked(x), 0)
})

// A start Deban was asked for, and no word of what became of it: nobody may say it does not record.
const UNSURE = '⚠ May be recording'
const RECONNECT = { fresh: true, load: 'one' }
const lose = (x, when, path = '/v1/meeting/start') => (x.fake.state.cut = (method, at) => (at.startsWith(path) ? when : null))
const mend = (x) => (x.fake.state.cut = null)
async function unsure(context, when, options) {
  const x = await connected(context, options)
  lose(x, when)
  x.session.start(YES)
  await until(() => x.session.state().unsure === true, `unsure, at ${x.session.state().phase}`)
  await pause(40)
  assert.equal(x.bar.text, UNSURE)
  assert.notEqual(x.session.state().unstarted, true, 'not said not to have started')
  assert.equal(asked(x), 1)
  mend(x)
  return x
}
async function known(x, what) {
  await until(() => x.session.state().unsure !== true, `known again (${what})`)
  await pause(40)
  assert.notEqual(x.bar.text, UNSURE, what)
}

test('the request never sent: it is said not to have started', async (context) => {
  const x = await connected(context)
  x.fake.state.shutAfter = 'GET /v1/status'
  x.session.start(YES)
  await until(() => x.session.state().phase === 'failed', `failed, at ${x.session.state().phase}`)
  await refused(x, 'never sent')
  assert.notEqual(x.session.state().unsure, true)
  assert.equal(asked(x), 0)
})

test('the request answered with a no: the reason, and not started', async (context) => {
  const x = await connected(context)
  x.fake.state.stopped = true
  x.session.start(YES)
  await until(() => x.session.state().phase === 'failed', 'failed')
  assert.equal(x.session.state().code, 'turned_off')
  await refused(x, 'turned off')
  assert.notEqual(x.session.state().unsure, true)
  x.fake.state.stopped = false
  x.fake.confirm = () => x.fake.refuse('failed', 'capture_unavailable')
  x.session.start(YES)
  await until(() => x.session.state().code === 'capture_unavailable', 'the reason')
  await refused(x, 'failed to start')
  assert.notEqual(x.session.state().unsure, true)
})

test('sent and never answered, and it did start: unsure, then the meeting on reconnecting, asked once', async (context) => {
  const x = await unsure(context, 'after')
  x.session.start(RECONNECT)
  await at(x, 'meeting')
  await known(x, 'reconnected')
  assert.match(x.bar.text, /^● /)
  assert.equal(asked(x), 1)
})

test('sent and never answered, and no meeting found, however long after: unsure, never "not started"', async (context) => {
  // The limit there was before, set small: no length of time makes finding nothing mean nothing.
  const x = await unsure(context, 'before', { startWithin: 50 })
  await pause(150)
  x.session.start(RECONNECT)
  await at(x, 'idle')
  await x.session.beat()
  await pause(60)
  assert.equal(x.session.state().unsure, true)
  assert.notEqual(x.session.state().unstarted, true)
  assert.equal(x.bar.text, UNSURE)
  // And when Deban does record, it is shown with no click.
  x.fake.state.asked = { connection: [...x.fake.connections.keys()][0] }
  x.fake.confirm()
  await x.session.beat()
  await at(x, 'meeting')
  await known(x, 'recorded at last')
  assert.match(x.bar.text, /^● /)
})

test('unsure, and start pressed again with the meeting there: it is shown, none is asked for', async (context) => {
  const x = await unsure(context, 'after')
  x.session.start(YES)
  await at(x, 'meeting')
  await known(x, 'pressed again')
  assert.notEqual(x.session.state().unstarted, true)
  assert.equal(asked(x), 1)
})

test('unsure, and start pressed again with nothing there: one new meeting is asked for', async (context) => {
  const x = await unsure(context, 'before')
  x.session.start(YES)
  await at(x, 'meeting')
  await known(x, 'asked anew')
  assert.equal(asked(x), 2)
  assert.equal(x.fake.meetings.size, 1)
})

test('the request taken and then nothing more heard: still being started, pressed again, it is waited for and not asked twice', async (context) => {
  const x = await connected(context)
  const { confirm } = x.fake
  x.fake.confirm = () => {}
  lose(x, 'before', '/v1/request/')
  x.session.start(YES)
  await until(() => x.session.state().unsure === true, 'unsure')
  assert.equal(x.bar.text, UNSURE)
  mend(x)
  x.session.start(YES)
  await pause(80)
  assert.equal(asked(x), 1)
  x.fake.confirm = confirm
  x.fake.confirm()
  await at(x, 'meeting')
  await known(x, 'waited for')
  assert.equal(asked(x), 1)
})

test('unsure, and Deban within reach again by itself: what is so is shown without a click', async (context) => {
  const x = await unsure(context, 'after')
  await x.session.beat()
  await at(x, 'meeting')
  await known(x, 'by itself')
})

test('the panel loaded again after Deban was asked: nothing is said not to have started', async (context) => {
  const x = await connected(context)
  const { confirm } = x.fake
  x.fake.confirm = () => {}
  x.session.start(YES)
  await until(() => asked(x) === 1, 'asked')
  x.session.state({ load: 'two' })
  x.session.state({ load: 'two', left: true })
  await pause(60)
  assert.notEqual(x.session.state().unstarted, true)
  assert.notEqual(x.bar.text, NOT_RECORDING)
  x.fake.confirm = confirm
  x.fake.confirm()
  await records(x, 'loaded again')
})

test('the plugin started again with the answer still out: unsure until Deban can be asked', async (context) => {
  const x = await connected(context)
  x.fake.confirm = () => {}
  x.session.start(YES)
  await until(() => asked(x) === 1, 'asked')
  delete x.fake.confirm
  x.deban.gone = true
  const next = x.again()
  x.bar.text = ''
  await next.resume()
  await pause(40)
  assert.equal(next.state().unsure, true)
  assert.equal(x.bar.text, UNSURE)
  assert.notEqual(next.state().unstarted, true)
})

test('the plugin started again with a meeting there: shown, and nothing left in doubt', async (context) => {
  const x = await unsure(context, 'after')
  const next = x.again()
  await next.resume()
  await until(() => next.state().phase === 'meeting', `the meeting, at ${next.state().phase}`)
  await pause(40)
  assert.notEqual(next.state().unsure, true)
  assert.match(x.bar.text, /^● /)
  // Nothing of it is left written down for the next time.
  assert.equal(x.kept.get('asking'), null)
})

test('disconnected with the answer still out: Deban says whether it records', async (context) => {
  for (const recording of [false, true]) {
    const x = await connected(context)
    x.fake.confirm = () => {}
    x.fake.state.disconnectRecording = recording
    x.session.start(YES)
    await until(() => asked(x) === 1, 'asked')
    await x.session.act('disconnect', {})
    await pause(40)
    assert.notEqual(x.session.state().unsure, true)
    assert.equal(x.session.state().note, recording ? 'disconnected_recording' : 'disconnected')
    assert.equal(x.session.state().unstarted === true, !recording)
  }
})

test('no answer and Deban still starting it: finding no meeting yet is not "not started"', async (context) => {
  const x = await unsure(context, 'before')
  x.session.start(RECONNECT)
  await at(x, 'idle')
  await x.session.beat()
  await pause(60)
  assert.equal(x.session.state().unsure, true)
  assert.notEqual(x.session.state().unstarted, true)
  assert.equal(x.bar.text, UNSURE)
  // It gets there.
  x.fake.state.asked = { connection: [...x.fake.connections.keys()][0] }
  x.fake.confirm()
  x.session.start(RECONNECT)
  await at(x, 'meeting')
  await known(x, 'got there')
})

test('unsure, pressed again, and Deban refuses a second one: still unsure, and no "not started"', async (context) => {
  const x = await unsure(context, 'before')
  x.fake.busy = true
  x.session.start(YES)
  await until(() => asked(x) === 2, 'asked again')
  await pause(60)
  assert.equal(x.session.state().unsure, true)
  assert.notEqual(x.session.state().unstarted, true)
  assert.equal(x.bar.text, UNSURE)
  assert.notEqual(x.session.state().phase, 'failed')
})

test('unsure, and an earlier meeting opened: that says nothing about the request', async (context) => {
  const x = await connected(context)
  await x.meeting()
  const id = x.fake.state.current
  x.fake.end()
  await at(x, 'ended')
  lose(x, 'before')
  x.session.start(YES)
  await until(() => x.session.state().unsure === true, 'unsure')
  mend(x)
  x.session.review(id, {})
  await at(x, 'ended')
  await pause(60)
  assert.equal(x.session.state().unsure, true)
  assert.equal(x.bar.text, UNSURE)
})

test('unsure, and the meeting found already being finished: it did record, and the doubt is over', async (context) => {
  const x = await unsure(context, 'after')
  x.fake.meetings.get(x.fake.state.current).state = 'finishing'
  x.session.start(RECONNECT)
  await at(x, 'finishing')
  await known(x, 'finishing')
  assert.notEqual(x.session.state().unstarted, true)
})

test('the plugin started again, and start pressed before it has read what it had written: the doubt is kept', async (context) => {
  const x = await unsure(context, 'before')
  const next = x.again()
  x.fake.busy = true
  const resumed = next.resume()
  next.start(YES)
  await resumed
  await pause(120)
  assert.equal(next.state().unsure, true)
  assert.notEqual(next.state().unstarted, true)
})

// The request is on its way: Deban has it and has not answered. It cannot be called back.
const late = (x) => (x.fake.state.slow = (method, path) => (path === '/v1/meeting/start' ? 400 : 0))

test('cancel pressed while the request is on its way does nothing: the meeting is shown', async (context) => {
  // Cold, the model still being read, which leaves a cancel on the page until the request goes; warm;
  // and an older Deban, which asks in its own window.
  for (const [how, phase] of [['cold', 'checking'], ['warm', 'checking'], ['window', 'waiting']]) {
    const x = await plugin(context, how === 'cold' ? LOADING : {})
    if (how === 'window') x.fake.state.features = []
    if (how !== 'cold') {
      await x.connect()
      await at(x, 'idle')
    }
    late(x)
    x.session.start(YES)
    if (how === 'cold') {
      await until(() => x.fake.asking(), 'the question')
      x.fake.approve()
      await until(() => x.session.state().held === true, 'held')
      read(x)
    }
    await until(() => asked(x) === 1, 'asked')
    await pause(50)
    assert.equal(x.session.state().phase, phase, `${how}: a page with nothing to cancel`)
    await x.session.act('cancel', {})
    assert.equal(x.session.state().phase, phase, how)
    if (how === 'window') x.fake.confirm()
    await at(x, 'meeting')
    await pause(40)
    assert.match(x.bar.text, /^● /, phase)
  }
})

test('the answer is no longer waited for, whatever the reason: in doubt, and Deban asked at once', async (context) => {
  const x = await connected(context, { system: { installer: { path: OWN, offer: () => null, present: async () => true, running: async () => false, waiting: async () => false } } })
  Object.assign(x.fake.state, { quittable: true, onQuit: () => (x.deban.gone = true) })
  late(x)
  x.session.start(YES)
  await until(() => asked(x) === 1, 'asked')
  await pause(50)
  // Restarted under the request: the step that sent it is over before the answer comes.
  await x.session.act('restart', { confirmed: true })
  assert.equal(x.session.state().unsure, true)
  // No heartbeat runs here: only asking at once can show what became of it. It started, and the
  // restart ended it.
  await at(x, 'ended')
  await pause(40)
  assert.notEqual(x.session.state().unsure, true)
  assert.notEqual(x.bar.text, UNSURE)
  assert.ok(x.fake.requests.some((each) => each.startsWith('GET /v1/request/')), 'asked by its number')
  assert.equal(asked(x), 1)
})

test('the step that sent it is over while Deban goes on to record: shown at once, without a heartbeat', async (context) => {
  const x = await connected(context)
  late(x)
  x.session.start(YES)
  await until(() => asked(x) === 1, 'asked')
  await pause(50)
  // As when the plugin's own run moves on under the request: nothing else will look.
  x.session.stop()
  await at(x, 'meeting')
  await pause(40)
  assert.notEqual(x.session.state().unsure, true)
  assert.match(x.bar.text, /^● /)
  assert.equal(asked(x), 1)
})

test('said not to record, and a meeting of the plugin is then found: shown, and that is withdrawn', async (context) => {
  const x = await held(context)
  await x.session.act('cancel', {})
  assert.equal(x.session.state().unstarted, true)
  read(x)
  await at(x, 'idle')
  x.fake.state.asked = { connection: [...x.fake.connections.keys()][0] }
  x.fake.confirm()
  await x.session.beat()
  await at(x, 'meeting')
  await pause(40)
  assert.notEqual(x.session.state().unstarted, true)
  assert.match(x.bar.text, /^● /)
  assert.equal(asked(x), 0)
})

test('with no panel ever opened, the status bar follows what is done in Deban', async (context) => {
  const x = await plugin(context)
  await x.meeting()
  const meeting = () => x.fake.meetings.get(x.fake.state.current)
  const shows = (start, what) => until(() => x.bar.text.startsWith(start), `${what}: ${x.bar.text}`)
  await shows('● Recording', 'recording')
  x.fake.pauseInDeban()
  await shows('❚❚ Paused', 'paused there')
  Object.assign(meeting(), { state: 'recording', reason: undefined })
  await shows('● Recording', 'resumed')
  meeting().silent = true
  await shows('⚠ ● Recording', 'nothing from the computer')
  meeting().silent = false
  await shows('● Recording', 'heard again')
  x.fake.end({ state: 'finishing' })
  await shows('Finishing…', 'finishing')
  x.fake.meetings.get([...x.fake.meetings.keys()][0]).state = 'final'
  await until(() => x.bar.text === '', `ended: ${x.bar.text}`)
})

// A meeting recording, looked at as often as in Orca, and Deban stops answering. Nothing may go on
// saying it records for longer than about ten seconds.
const REAL = { tick: 1000, system: { sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } }
const meetingPath = (method, path) => method === 'GET' && path.startsWith('/v1/meeting/')
async function recording(context) {
  const x = await plugin(context, REAL)
  await x.meeting()
  await until(() => x.bar.text.startsWith('● Recording'), x.bar.text)
  const within = async (ms, check, what) => {
    for (const end = Date.now() + ms; !check();) {
      assert.ok(Date.now() < end, `${what}: ${x.bar.text}, ${x.session.state().phase}`)
      await pause(50)
    }
  }
  return { ...x, within }
}
const doubted = (x) => () => /not reachable/i.test(x.bar.text)

test('Deban stuck while recording: said within ten seconds, and taken back as soon as it answers', async (context) => {
  const x = await recording(context)
  x.fake.state.hang = meetingPath
  await x.within(10_000, doubted(x), 'said')
  assert.equal(x.bar.text, '⚠ Not reachable for now')
  assert.equal(x.session.state().quiet, true)
  x.fake.state.hang = null
  await x.within(6000, () => x.bar.text.startsWith('● Recording'), 'taken back')
  assert.notEqual(x.session.state().quiet, true)
  assert.equal(x.session.state().phase, 'meeting')
})

test('Deban gone while recording: said within ten seconds, and back without a greeting or a click', async (context) => {
  const x = await recording(context)
  x.fake.state.cut = () => 'before'
  await x.within(10_000, doubted(x), 'said')
  x.fake.state.cut = null
  await x.within(3000, () => x.bar.text.startsWith('● Recording'), 'back')
  assert.equal(x.session.state().phase, 'meeting')
})

test('Deban stuck so long that the meeting is out of reach: it is picked up the moment it answers', async (context) => {
  const x = await recording(context)
  x.fake.state.hang = meetingPath
  await until(async () => (await pause(3000), x.session.state().phase === 'lost'), 'out of reach')
  assert.match(x.bar.text, /not reachable/)
  x.fake.state.hang = null
  await x.within(6000, () => x.session.state().phase === 'meeting' && x.bar.text.startsWith('● Recording'), 'picked up')
})

test('one answer that is slow: nothing flickers', async (context) => {
  const x = await recording(context)
  let slowed = false
  x.fake.state.slow = (method, path) => (meetingPath(method, path) ? ((slowed = true), 4500) : 0)
  for (const end = Date.now() + 9000; Date.now() < end;) {
    assert.doesNotMatch(x.bar.text, /not reachable/i)
    assert.notEqual(x.session.state().quiet, true)
    await pause(100)
  }
  assert.ok(slowed)
})
