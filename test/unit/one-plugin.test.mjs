// The one plugin a person installs: the Deban it downloaded runs behind the panel. What the plugin's
// process does of that, with Deban stood in for. No program is started.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { release, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openApp } from '../../worker/deban/machine.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createMeetings } from '../../worker/meetings.mjs'
import { recordHandlers } from '../../worker/index.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what) {
  for (let i = 0; i < 1000; i++) {
    if (await check()) return
    await pause()
  }
  assert.fail(`never: ${what}`)
}

const OWN = '/downloaded/Deban.app'

/** `own`: the app found is the copy the plugin downloaded. */
async function setUp(t, { own = true } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'one-plugin-test-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const secrets = new Map()
  const bar = []
  const opened = []
  const shown = []
  const shownApps = []
  const processes = []
  const killed = []
  let cleared = false
  let ignoresTerm = false
  let muted = false
  // What the app notes beside itself: the run the person opened, and whether all is written.
  let openedPid = 0
  let unwritten = ''
  let stillWaiting = false
  const stored = new Map()
  const host = {
    call: async (method, params) => {
      if (method === 'secrets.get') return { value: secrets.get(params.key) ?? null }
      if (method === 'secrets.set') return secrets.set(params.key, params.value), { ok: true }
      if (method === 'secrets.delete') return secrets.delete(params.key), { ok: true }
      if (method === 'statusBar.update') return bar.push(params), { ok: true }
      if (method === 'storage.get') return { value: stored.get(params.key) ?? null }
      if (method === 'storage.set') return stored.set(params.key, structuredClone(params.value)), { ok: true }
      throw new Error(`not stood in for: ${method}`)
    }
  }
  const sleep = () => pause()
  const noted = createMeetings(host)
  const path = own ? OWN : '/Applications/Deban.app'
  const system = {
    meetings: noted,
    aiSet: async () => false,
    installer: {
      path: OWN, offer: () => null, present: async () => own,
      running: async () => processes.length > 0,
      processes: async () => [...processes],
      openedByPerson: async () => openedPid,
      unwritten: async () => unwritten,
      waiting: async () => stillWaiting,
      sizes: async () => ({ appBytes: 1, modelBytes: 1, models: false }),
      clear: async () => ((cleared = true), { removedModels: false })
    },
    kill: (pid, signal) => {
      killed.push([pid, signal])
      if (signal === 'SIGKILL') processes.splice(processes.findIndex((each) => each.pid === pid), 1)
      // The launcher gone, its service saves and follows.
      else if (!ignoresTerm) processes.length = 0
    },
    port: fake.port, machine: () => '',
    find: async () => ({ path, version: '1.0.5' }),
    open: async (appPath, pairName) => {
      opened.push([appPath, pairName ?? null, readdirSync(folder)])
      // As Deban reads it at its start.
      if (pairName) fake.state.launched = pairName
    },
    isDeban: async () => true,
    show: async (appPath) => shownApps.push(appPath),
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show: (code) => (shown.push(code), show(code)), sleep }),
    sleep
  }
  // Nothing listens until Deban has been opened.
  let listening = false
  system.listening = async () => listening && !muted
  const openIt = system.open
  system.open = async (...args) => {
    await openIt(...args)
    listening = !stillWaiting  // waiting for the data, it opens no port
    muted = false
  }
  const made = []
  const make = () => {
    made.push(createSession(host, system))
    return made.at(-1)
  }
  const session = make()
  t.after(async () => {
    made.forEach((each) => each.stop())
    await fake.close()
    rmSync(work, { recursive: true, force: true })
  })
  const meetings = async () => (await recordHandlers(session, { host, meetings: noted })['record.meetings']({})).meetings
  return {
    fake, session, secrets, opened, shown, shownApps, bar, stored, meetings, processes, killed, make,
    cleared: () => cleared,
    quit: () => (listening = false),
    gone: () => ((listening = false), (processes.length = 0)),
    mute: () => (muted = true),
    forget: () => secrets.clear(),
    openedIt: (pid) => (openedPid = pid),
    holdsUnwritten: (kind) => (unwritten = kind),
    waitsForAnEarlierRun: (yes) => (stillWaiting = yes),
    stubborn: () => (ignoresTerm = true)
  }
}

test('the plugin’s own copy is opened with its one-time file named, and connects with no card', async (t) => {
  const x = await setUp(t)
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.fake.connections.size === 1, 'connected')
  const [[path, name, files]] = x.opened
  assert.deepEqual([path, files], [OWN, [name]])
  assert.match(name, /^[0-9a-f]{32}$/)
  await until(() => x.secrets.size === 1, 'the key kept')
  assert.deepEqual([x.fake.asking(), x.shown], [null, []])
})

test('an app the person installed is opened with nothing named, and asks in its window', async (t) => {
  const x = await setUp(t, { own: false })
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.fake.asking(), 'the card')
  assert.deepEqual(x.opened.map(([, name]) => name), [null])
  await until(() => x.shown.length === 1, 'the digits shown in the panel')
})

test('once a key is kept, the own copy is opened with nothing named', async (t) => {
  const x = await setUp(t)
  x.secrets.set('deban-connection', JSON.stringify({ id: 'a'.repeat(32), key: 'b'.repeat(64) }))
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.opened.length === 1, 'opened')
  assert.equal(x.opened[0][1], null)
})

test('the name goes to Deban as one more word after the plugin’s', async () => {
  const ran = []
  const launch = async (...args) => ran.push(args)
  await openApp('/A.app', launch)
  await openApp('/A.app', launch, 'c'.repeat(32))
  assert.deepEqual(ran.map(([, args]) => args.slice(-2)), [['--args', '--orca'], ['--orca', `--orca-pair=${'c'.repeat(32)}`]])
})

const asked = (x) => x.fake.requests.filter((request) => request === 'POST /v1/meeting/start').length

test('consent given in the panel goes with the request, and nothing is asked in a window', async (t) => {
  const x = await setUp(t)
  x.fake.state.features = ['consent']
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'meeting', `the meeting, at ${x.session.state().phase}`)
  assert.equal(x.fake.state.agreed, true)
  const state = x.session.state()
  assert.deepEqual([state.answerIn, state.own, state.connected, state.aiPending], ['panel', true, true, false])
})

test('without the consent nothing is asked for: connected, and no further', async (t) => {
  const x = await setUp(t)
  x.fake.state.features = ['consent']
  x.fake.state.aiPending = true
  await x.session.start({ language: 'zh' }).finished
  assert.deepEqual([x.session.state().phase, asked(x), x.fake.connections.size], ['idle', 0, 1])
  assert.equal(x.session.state().aiPending, true)
})

test('a Deban that cannot take the consent asks in its window, as before', async (t) => {
  const x = await setUp(t)
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'waiting' && x.fake.waitingToStart(), `waiting, at ${x.session.state().phase}`)
  assert.deepEqual([x.fake.state.agreed, x.session.state().answerIn], [false, 'window'])
})

async function inMeeting(t) {
  const x = await setUp(t)
  x.fake.state.features = ['consent', 'disconnect']
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
  return x
}

test('disconnected from the panel: Deban is told, the key is dropped, and a meeting going on is said to go on', async (t) => {
  const x = await inMeeting(t)
  await x.session.act('disconnect')
  assert.deepEqual([x.fake.connections.size, x.secrets.size], [0, 0])
  const state = x.session.state()
  assert.deepEqual([state.phase, state.note, state.connected], ['idle', 'disconnected_recording', false])
  assert.equal(x.bar.at(-1).visible, false)
  // The meeting is Deban's to end: nothing was sent to end it.
  assert.ok(!x.fake.requests.some((request) => request.endsWith('/end')))
})

test('disconnected with no meeting going on', async (t) => {
  const x = await inMeeting(t)
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  await x.session.act('disconnect')
  assert.deepEqual([x.session.state().note, x.secrets.size], ['disconnected', 0])
})

test('where Deban cannot be told, the key is kept and it is said that nothing was disconnected', async (t) => {
  const x = await inMeeting(t)
  delete x.fake.state.features
  await assert.rejects(x.session.act('disconnect'), { code: 'disconnect' })
  assert.deepEqual([x.fake.connections.size, x.secrets.size, x.session.state().phase], [1, 1, 'meeting'])
})

test('a Deban that is not running is started, on this click, to be told', async (t) => {
  const x = await inMeeting(t)
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  const before = x.opened.length
  x.quit()
  await x.session.act('disconnect')
  assert.deepEqual([x.opened.length - before, x.fake.connections.size, x.secrets.size], [1, 0, 0])
  assert.equal(x.opened.at(-1)[1], null)
})

test('a disconnect Deban could not write down is not called done', async (t) => {
  const x = await inMeeting(t)
  x.fake.state.disconnectUnsaved = true
  await assert.rejects(x.session.act('disconnect'), { code: 'disconnect' })
  assert.deepEqual([x.secrets.size, x.session.state().phase, x.session.state().connected], [1, 'meeting', true])
})

test('whether a meeting goes on after a disconnect is Deban’s to say', async (t) => {
  const x = await inMeeting(t)
  // Deban says one is still being recorded although the page had not got there yet, and the other way round.
  x.fake.state.disconnectRecording = false
  await x.session.act('disconnect')
  assert.equal(x.session.state().note, 'disconnected')
})

const FIRST = () => ({ permissions: { microphone: 'notAsked', computer: 'notAsked' }, names: null })
const SET = () => ({ permissions: { microphone: 'granted', computer: 'unknown' }, names: [] })
const posted = (x, path) => x.fake.state.posted.filter(([at]) => at === path).map(([, body]) => body)

async function withSetup(t, setup, more) {
  const x = await setUp(t, more)
  x.fake.state.features = ['consent', 'disconnect', 'setup']
  x.fake.state.setup = setup
  return x
}

test('something still to be answered: the page shows it, and no meeting is asked for', async (t) => {
  const x = await withSetup(t, FIRST())
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'setup', `setup, at ${x.session.state().phase}`)
  const { setup } = x.session.state()
  assert.deepEqual([setup.ready, setup.permissions, setup.models.state],
    [false, { microphone: 'notAsked', computer: 'notAsked' }, 'ready'])
  assert.equal(asked(x), 0)
  await x.session.act('permission', { which: 'microphone' })
  await x.session.act('settings', { which: 'computer' })
  assert.deepEqual(posted(x, '/v1/setup/permission'), [{ which: 'microphone' }])
  assert.deepEqual(posted(x, '/v1/setup/settings'), [{ which: 'computer' }])
  x.fake.state.setup = SET()
  await until(() => x.session.state().setup?.ready === true, 'ready')
  // Ready, it waits for the click that says everyone agreed: the one before does not count.
  await pause(30)
  assert.deepEqual([x.session.state().phase, asked(x)], ['setup', 0])
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
})

test('nothing left to answer: the click starts the meeting, and without one it is the start card', async (t) => {
  const x = await withSetup(t, SET())
  await x.session.start({ language: 'zh' }).finished
  assert.equal(x.session.state().phase, 'idle')
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
})

test('the model not fetched yet is part of the same page, and fetched by its click', async (t) => {
  const x = await withSetup(t, SET())
  x.fake.state.ready = false
  x.fake.state.models = { state: 'waiting', done: 0, total: 5e8 }
  x.session.start({ language: 'zh' })
  await until(() => x.session.state().phase === 'setup', 'setup')
  assert.equal(x.session.state().setup.models.state, 'waiting')
  await x.session.act('models')
  await until(() => x.session.state().setup?.models.state === 'downloading', 'downloading')
  await x.session.act('cancel')
  assert.equal(x.session.state().phase, 'idle')
})

test('a name that is too long, or too many, is refused here', async (t) => {
  const x = await withSetup(t, FIRST())
  x.session.start({ language: 'zh' })
  await until(() => x.session.state().phase === 'setup', 'setup')
  await assert.rejects(x.session.act('name', { names: ['x'.repeat(21)] }), { code: 'badInput' })
  await assert.rejects(x.session.act('name', { names: Array(11).fill('a') }), { code: 'badInput' })
  await assert.rejects(x.session.act('permission', { which: 'camera' }), { code: 'badInput' })
  assert.deepEqual(x.fake.state.posted, [])
})

test('“open Deban Meeting” opens it as a person would, and nothing else', async (t) => {
  const x = await setUp(t)
  await x.session.act('show')
  assert.deepEqual([x.shownApps, x.opened], [[OWN], []])
})

test('the sound of a meeting is passed on as Deban says it, and asked of nothing that is not there', async (t) => {
  const x = await withSetup(t, SET())
  assert.deepEqual(await x.session.level(), { ok: false })
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
  x.fake.state.sound = false   // a Deban from before there was such a thing
  assert.deepEqual(await x.session.level(), { ok: false })
  x.fake.state.sound = { meeting: 'a'.repeat(32), microphone: { level: 0.4, heard: 'yes' }, notice: null }
  assert.deepEqual(await x.session.level(), { ok: true, id: 'a'.repeat(32), microphone: { level: 0.4, heard: 'yes' }, notice: null })
  const opened = x.opened.length
  x.quit()
  assert.deepEqual([await x.session.level(), x.opened.length], [{ ok: false }, opened])
})

test('the recent meetings carry their titles, read from Deban and never kept, and their line counts', async (t) => {
  const x = await withSetup(t, SET())
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
  x.fake.say('A', 'one')
  x.fake.say('A', 'two')
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  await until(async () => (await x.meetings())[0]?.lineCount === 2, 'counted')
  const [meeting] = await x.meetings()
  assert.deepEqual([meeting.title, meeting.lineCount], ['Weekly sync', 2])
  assert.ok(!JSON.stringify([...x.stored]).includes('Weekly sync'))
  x.quit()
  const [away] = await x.meetings()
  assert.deepEqual([away.title, away.lineCount], [undefined, 2])
})

// A meeting of ours that has ended, in a Deban that lists its earlier meetings.
async function ended(t, { own = true } = {}) {
  const x = await withSetup(t, SET(), { own })
  x.fake.state.features = ['consent', 'disconnect', 'setup', 'past_meetings']
  x.session.start({ language: 'zh', fresh: true, consent: true })
  if (!own) {
    await until(() => x.fake.asking(), 'the card')
    x.fake.approve()
  }
  await until(() => x.session.state().phase === 'meeting', `the meeting, at ${x.session.state().phase}`)
  const { id } = x.session.state().meeting
  x.fake.say('A', 'one')
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  // What the downloaded copy lists; an installed Deban lists none.
  const list = (...ids) => (x.fake.state.past = own ? { available: true, meetings: ids.map((each) => ({ id: each })), more: false } : null)
  const shown = async () => (await x.meetings()).map((each) => each.id)
  const noted = () => x.stored.get('meetings').map((each) => each.id)
  return { ...x, id, list, shown, noted }
}

test('a meeting deleted in the downloaded copy leaves the list, and comes back when brought back there', async (t) => {
  const x = await ended(t)
  x.list(x.id)
  assert.deepEqual(await x.shown(), [x.id])
  const bringBack = x.fake.erase(x.id)
  x.list()
  assert.deepEqual(await x.shown(), [])
  assert.deepEqual(x.noted(), [x.id])
  // With the recorder gone by itself nothing is asked, and what was last said holds.
  x.quit()
  assert.deepEqual(await x.shown(), [])
  x.session.start({ language: 'zh' })
  await until(() => x.opened.length === 2, 'opened again')
  bringBack()
  x.list(x.id)
  await until(async () => (await x.shown())[0] === x.id, 'listed again')
})

test('what the panel is given of a meeting says nothing of these notes', async (t) => {
  const x = await ended(t)
  x.list(x.id)
  const [first] = await x.meetings()
  const [again] = await x.meetings()
  for (const meeting of [first, again]) assert.deepEqual(['copy', 'gone'].filter((key) => key in meeting), [])
})

test('not found, of a meeting the copy never listed, is not taken for deleted', async (t) => {
  const x = await ended(t)
  // As of one recorded in an installed Deban before, under an earlier connection.
  x.fake.erase(x.id)
  x.list()
  assert.deepEqual(await x.shown(), [x.id])
})

test('an installed Deban gives the same answer for an earlier connection’s meeting, so it stays', async (t) => {
  const x = await ended(t, { own: false })
  assert.deepEqual(await x.shown(), [x.id])
  x.fake.erase(x.id)
  assert.deepEqual(await x.shown(), [x.id])
})

// The downloaded copy running: what it takes to end it, and what it says of itself.
async function running(t, { holding = null, quittable = true, meeting = false, command = `${OWN}/Contents/MacOS/Deban --orca` } = {}) {
  const x = await withSetup(t, SET())
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
  if (!meeting) {
    x.fake.end()
    await until(() => x.session.state().phase === 'ended', 'ended')
  }
  Object.assign(x.fake.state, { holding, quittable })
  x.processes.push({ pid: 11, command }, { pid: 12, command: `${OWN}/Contents/Resources/backend/python/bin/python3 -u main.pyc` })
  x.fake.state.onQuit = () => x.gone()
  return x
}
const quits = (x) => x.fake.state.quits

test('why Deban could not start, or load its model, is one word for the page', async (t) => {
  const x = await withSetup(t, SET())
  Object.assign(x.fake.state, { startFailed: true, problem: 'backup_space', needBytes: 12345, ready: false })
  x.session.start({ language: 'zh' })
  await until(() => x.session.state().phase === 'startFailed', `startFailed, at ${x.session.state().phase}`)
  assert.deepEqual([x.session.state().problem, x.session.state().needBytes], ['backup_space', 12345])
})

test('restarting a Deban that answers: asked to quit, waited for, and opened again', async (t) => {
  const x = await running(t)
  const opened = x.opened.length
  await x.session.act('restart')
  await until(() => x.opened.length === opened + 1 && x.session.state().phase === 'idle', `again, at ${x.session.state().phase}`)
  assert.deepEqual([quits(x), x.killed, x.opened.at(-1)[1]], [1, [], null])
})

test('while it records, a restart needs a yes, and without one the meeting is looked at again', async (t) => {
  const x = await running(t, { meeting: true, holding: 'recording' })
  await assert.rejects(x.session.act('restart'), { code: 'confirm_restart' })
  assert.deepEqual([quits(x), x.killed], [0, []])
  await x.session.act('restart', { confirmed: true })
  assert.equal(quits(x), 1)
})

test('a recording not written yet is not restarted over, yes or no', async (t) => {
  const x = await running(t, { holding: 'unsaved' })
  await assert.rejects(x.session.act('restart', { confirmed: true }), { code: 'unsaved' })
  assert.deepEqual([quits(x), x.killed], [0, []])
})

test('one that answers nothing: only the downloaded copy this plugin started, asked first, then made to', async (t) => {
  const x = await running(t)
  x.mute()
  // Nothing can be asked of it, so it may be recording: a yes first, whatever the page shows.
  await assert.rejects(x.session.act('restart'), { code: 'confirm_restart' })
  assert.deepEqual(x.killed, [])
  await x.session.act('restart', { confirmed: true })
  assert.deepEqual(x.killed, [[11, 'SIGTERM']])
  const stuck = await running(t)
  stuck.mute()
  stuck.stubborn()
  await stuck.session.act('restart', { confirmed: true })
  assert.deepEqual(stuck.killed, [[11, 'SIGTERM'], [11, 'SIGKILL'], [12, 'SIGKILL']])
})

test('one that answers nothing and was not started by the plugin, or may be recording, is left alone', async (t) => {
  const theirs = await running(t, { command: `${OWN}/Contents/MacOS/Deban` })
  theirs.mute()
  await assert.rejects(theirs.session.act('restart'), { code: 'app_open' })
  assert.deepEqual(theirs.killed, [])
  const recording = await running(t, { meeting: true })
  recording.mute()
  await assert.rejects(recording.session.act('restart'), { code: 'confirm_restart' })
  assert.deepEqual(recording.killed, [])
})

test('clearing the download quits its own copy first, and only when nothing would be lost', async (t) => {
  for (const [holding, code] of [['recording', 'running'], ['finishing', 'finishing'], ['unsaved', 'unsaved']]) {
    const x = await running(t, { holding })
    await assert.rejects(x.session.clear({ confirmed: true }), { code })
    assert.equal(quits(x), 0)
  }
  const opened = await running(t, { quittable: false })
  await assert.rejects(opened.session.clear({ confirmed: true }), { code: 'app_open' })
  const x = await running(t)
  assert.ok((await x.session.clear()).confirm)
  assert.equal(quits(x), 0)
  await x.session.clear({ confirmed: true })
  assert.deepEqual([quits(x), x.cleared()], [1, true])
})

test('a meeting still recording that the page is not looking at is offered: go on watching, or end it', async (t) => {
  const x = await running(t, { meeting: true })
  const id = x.session.state().meeting.id
  x.session.stop()
  const again = x.make()
  await again.beat()
  assert.equal(again.state().leftover?.id, id)
  assert.ok(Number.isFinite(again.state().leftover.startedAt))
  await again.act('end', { id })
  assert.ok(x.fake.requests.includes(`POST /v1/meeting/${id}/end`))
})

test('the details of a problem hold versions, the system, the code, the kind and the time, and nothing else', async (t) => {
  const x = await running(t)
  const report = await x.session.report()
  assert.deepEqual(Object.keys(report).sort(), ['at', 'code', 'kind', 'ok', 'system', 'version'])
  assert.match(report.version, /^\d+\.\d+\.\d+.* \/ 1\.0\.5$/)
  // The system's own number and nothing besides. A Mac's is digits and dots; the machine that runs
  // these tests elsewhere may add to it, as "7.0.0-1018-aws".
  assert.equal(report.system, `macOS (Darwin ${release()})`)
  if (process.platform === 'darwin') assert.match(report.system, /^macOS \(Darwin [\d.]+\)$/)
  assert.doesNotMatch(JSON.stringify(report), /Weekly|downloaded|Users|[0-9a-f]{32}/)
})

test('what Deban says went wrong reaches the page, while a meeting records and between them', async (t) => {
  const x = await running(t, { meeting: true })
  assert.equal(x.session.state().fault, undefined)
  x.fake.state.fault = 'mic'
  await until(() => x.session.state().fault === 'mic', 'the fault')
  x.fake.state.fault = undefined
  await until(() => x.session.state().fault === undefined, 'mended')
  // Only a word of ours goes to the page.
  x.fake.state.fault = '/Users/somebody/x'
  await pause(60)
  assert.equal(x.session.state().fault, undefined)
})

test('a click on a permission while its question is up, or too soon, is not a failure', async (t) => {
  const x = await withSetup(t, FIRST())
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'setup', `setup, at ${x.session.state().phase}`)
  for (const refusal of ['asking', 'not_now']) {
    x.fake.state.setupRefusal = refusal
    await x.session.act('permission', { which: 'microphone' })
    await x.session.act('settings', { which: 'computer' })
  }
  x.fake.state.setupRefusal = 'not_authorised'
  await assert.rejects(x.session.act('permission', { which: 'microphone' }))
})

test('after a reinstall with its question left unanswered, the recorder is restarted only with a yes', async (t) => {
  const x = await running(t)
  // The key is gone and Deban still holds the old connection: it asks no more this run.
  x.forget()
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'failed', `failed, at ${x.session.state().phase}`)
  assert.equal(x.session.state().code, 'already_connected')
  await assert.rejects(x.session.act('restart'), { code: 'confirm_restart' })
  assert.deepEqual(x.killed, [])
  await x.session.act('restart', { confirmed: true })
  assert.deepEqual(x.killed, [[11, 'SIGTERM']])
})

test('the microphone may be left for later: with the computer’s sound asked, a meeting can start', async (t) => {
  const x = await withSetup(t, FIRST())
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'setup', `setup, at ${x.session.state().phase}`)
  // Not while the computer's sound has not been asked about, or its question is up.
  for (const computer of ['notAsked', 'asking']) {
    x.fake.state.setup = { permissions: { microphone: 'granted', computer }, names: [] }
    await until(() => x.session.state().setup?.permissions.computer === computer, computer)
    assert.equal(x.session.state().setup.ready, false, computer)
  }
  for (const microphone of ['notAsked', 'denied', 'asking']) {
    x.fake.state.setup = { permissions: { microphone, computer: 'unknown' }, names: [] }
    await until(() => x.session.state().setup?.permissions.microphone === microphone, microphone)
    assert.equal(x.session.state().setup.ready, true, microphone)
  }
})

test('why Deban could not start reaches the page also when no start was pressed', async (t) => {
  const x = await withSetup(t, SET())
  x.session.start({ language: 'zh', fresh: true })
  await until(() => x.session.state().phase === 'idle', `idle, at ${x.session.state().phase}`)
  Object.assign(x.fake.state, { startFailed: true, problem: 'data_damaged', fault: 'start', ready: false, quittable: true })
  await x.session.beat()
  const said = x.session.state()
  assert.deepEqual([said.phase, said.fault, said.problem], ['idle', 'start', 'data_damaged'])
  assert.equal((await x.session.report()).kind, 'data_damaged')
  Object.assign(x.fake.state, { startFailed: false, fault: undefined, ready: true })
  await x.session.beat()
  assert.deepEqual([x.session.state().problem, x.session.state().fault], [undefined, undefined])
})

test('one that answers nothing and that the person has opened since is theirs, and left alone', async (t) => {
  const x = await running(t)
  x.mute()
  x.openedIt(11)
  for (const input of [undefined, { confirmed: true }]) await assert.rejects(x.session.act('restart', input), { code: 'app_open' })
  assert.deepEqual(x.killed, [])
  // A note about an earlier run is about no program running now.
  x.openedIt(7)
  await x.session.act('restart', { confirmed: true })
  assert.deepEqual(x.killed, [[11, 'SIGTERM']])
})

test('one still writing, or holding a recording, is asked to end and never made to', async (t) => {
  const x = await running(t)
  x.mute()
  x.stubborn()
  x.holdsUnwritten('busy')
  await assert.rejects(x.session.act('restart', { confirmed: true }), { code: 'unsaved' })
  assert.deepEqual(x.killed, [[11, 'SIGTERM']])
  // Its launcher gone, its service goes on writing: said again, and still nothing is ended.
  x.processes.shift()
  await assert.rejects(x.session.act('restart', { confirmed: true }), { code: 'unsaved' })
  assert.deepEqual(x.killed, [[11, 'SIGTERM']])
})

test('one holding something in memory alone is not even told to end', async (t) => {
  const x = await running(t)
  x.mute()
  x.holdsUnwritten('memory')
  // Before any signal, and before being asked for a yes: there is nothing a yes could allow.
  for (const input of [undefined, { confirmed: true }]) await assert.rejects(x.session.act('restart', input), { code: 'unsaved' })
  assert.deepEqual(x.killed, [])
})

test('a Deban that does not answer because an earlier run is still writing is said as that', async (t) => {
  const x = await withSetup(t, SET())
  x.quit()
  x.waitsForAnEarlierRun(true)
  x.session.start({ language: 'zh', fresh: true, consent: true })
  await until(() => x.session.state().phase === 'failed', `failed, at ${x.session.state().phase}`)
  assert.deepEqual([x.session.state().code, x.session.state().fault], ['held', 'held'])
  assert.equal((await x.session.report()).kind, 'held')
})
