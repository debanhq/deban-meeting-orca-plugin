// The rest of what the review asked for, and quitting Deban and fetching its model on a click.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { spaced } from '../../src/lib/app-name.js'
import { translator } from '../../src/lib/i18n.js'
import { withLines } from '../../src/lib/meeting-record.js'
import { makeTrial } from '../../scripts/make-trial.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { recordHandlers } from '../../worker/index.mjs'
import { BUILD, BUILDS } from '../../worker/deban/build.mjs'
import { findApp, openApp } from '../../worker/deban/machine.mjs'
import { createMeetings } from '../../worker/meetings.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))
// Waited for by the clock, not by a count of turns: the page asks again only every five seconds after
// an empty answer (record-view.js, SLOW_TICKS), and a busy machine is slower than that.
const PATIENCE = 20_000
async function until(ok, what) {
  const from = Date.now()
  while (!(await ok())) {
    if (Date.now() - from > PATIENCE) assert.fail(`never: ${what}`)
    await pause()
  }
}
const temporary = (t) => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'fixes-test-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  return work
}
function store(over = () => null) {
  const secrets = new Map()
  const stored = new Map()
  const bar = []
  const calls = []
  return {
    secrets, stored, bar, calls,
    host: {
      call: async (method, params) => {
        calls.push([method, params])
        const own = over(method, params)
        if (own !== null) return own
        if (method === 'secrets.get') return { value: secrets.get(params.key) ?? null }
        if (method === 'secrets.set') return secrets.set(params.key, params.value), { ok: true }
        if (method === 'secrets.delete') return secrets.delete(params.key), { ok: true }
        if (method === 'storage.get') return { value: stored.get(params.key) ?? null }
        if (method === 'storage.set') return stored.set(params.key, structuredClone(params.value)), { ok: true }
        if (method === 'statusBar.update') return bar.push(params), { ok: true }
        throw new Error(`not stood in for: ${method}`)
      }
    }
  }
}
async function setUp(t, over = {}) {
  const work = temporary(t)
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const kept = store()
  const meetings = createMeetings(kept.host)
  const installer = {
    path: '/downloaded/Deban.app', offer: () => null, present: async () => false, running: async () => false,
    sweeps: 0, sweep: async () => void (installer.sweeps += 1)
  }
  const sleep = () => pause()
  const system = {
    installer, meetings, aiSet: async () => false, port: fake.port, machine: () => '',
    find: async () => ({ path: '/Applications/Deban.app', version: '1.0.5' }),
    open: async () => {}, isDeban: async () => true,
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep }),
    sleep, ...over
  }
  const sessions = []
  const make = () => {
    const made = createSession(kept.host, system)
    sessions.push(made)
    return made
  }
  t.after(async () => {
    sessions.forEach((each) => each.stop())
    await fake.close()
  })
  return { ...kept, fake, meetings, installer, make, session: make() }
}
async function toMeeting(x, given = {}) {
  x.session.start({ consent: true, language: 'zh', fresh: true, ...given })
  if (!x.fake.connections.size) {
    await until(() => x.fake.asking(), 'pairing')
    x.fake.approve()
  }
  await until(() => x.fake.waitingToStart(), 'start question')
  await until(() => x.session.state().phase === 'waiting' && x.fake.waitingToStart(), 'waiting')
  x.fake.confirm()
  await until(() => x.session.state().phase === 'meeting', 'meeting')
}
const phase = (x, wanted) => until(() => x.session.state().phase === wanted, `${wanted}, at ${x.session.state().phase}`)

test('"try again" after an earlier meeting could not be opened goes back to it; a new one is asked for from the start card only', async (t) => {
  let there = true
  const x = await setUp(t, { isDeban: async () => there })
  await toMeeting(x)
  const id = x.fake.state.current
  x.fake.end()
  await phase(x, 'ended')
  there = false
  await x.session.review(id, {}).finished
  assert.equal(x.session.state().phase, 'untrusted')
  there = true
  const asked = () => x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length
  const before = asked()
  x.session.start({ consent: true })
  await phase(x, 'ended')
  assert.deepEqual([asked(), x.session.state().meeting.id], [before, id])
  there = false
  await x.session.review(id, {}).finished
  there = true
  x.session.start({ consent: true, fresh: true })
  await until(() => x.fake.waitingToStart(), 'a new meeting is asked for')
  assert.equal(asked(), before + 1)
})

test('a meeting begun with nothing chosen is still among the recent ones', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  await until(async () => (await x.meetings.list()).length === 1, 'noted')
  // Its number and when it began, and nothing of where it was to go.
  assert.deepEqual(Object.keys((await x.meetings.list())[0]).sort(), ['id', 'startedAt'])
})

test('the status bar warns while some of the sound may be missing', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  assert.match(x.bar.at(-1).text, /^● /)
  x.fake.set({ silent: true })
  await until(() => x.bar.at(-1).text.startsWith('⚠ ●'), 'warned')
  assert.equal(x.bar.at(-1).tone, 'warning')
  x.fake.set({ silent: false, missing: ['microphone'] })
  await pause(40)
  assert.match(x.bar.at(-1).text, /^⚠ /)
})

test('a meeting that stayed silent to the end says so again when it is opened later', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  const id = x.fake.state.current
  x.fake.set({ silent: true })
  await until(() => x.session.state().meeting.computerSilent, 'silent')
  x.fake.set({ silent: false })
  await pause(30)
  x.fake.set({ silent: true })
  await pause(30)
  x.fake.set({ silent: false }, id)
  x.fake.end()
  await phase(x, 'ended')
  const again = x.make()
  await again.review(id, {}).finished
  await until(() => again.state().phase === 'ended', 'ended again')
  assert.equal(again.state().meeting.computerSilent, true)
})

test('a meeting Deban no longer has is said to be gone', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.meetings.delete(x.fake.state.current)
  await phase(x, 'idle')
  assert.equal(x.session.state().note, 'gone')
})

test('a lost meeting is picked up when Deban answers the next greeting', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.state.impostor = true
  await phase(x, 'lost')
  x.fake.state.impostor = false
  await x.session.beat()
  await phase(x, 'meeting')
})

test('a download that was cut off is swept when the plugin starts again', async (t) => {
  const x = await setUp(t)
  await x.session.resume()
  assert.equal(x.installer.sweeps, 1)
})

test('a downloaded Deban that runs without listening is not cleared', async (t) => {
  const x = await setUp(t)
  x.installer.running = async () => true
  x.installer.sizes = async () => assert.fail('asked further')
  await x.fake.close()
  // Running and not to be asked: why is not known, and it is not said to record.
  await assert.rejects(x.session.clear(), { code: 'noAnswer' })
})

test('quitting is offered only for the downloaded copy that says it may be, and a refusal leaves the meeting recording', async (t) => {
  let found = { path: '/Applications/Deban.app', version: '1.0.5' }
  const x = await setUp(t, { find: async () => found })
  x.fake.state.quittable = true
  await toMeeting(x)
  assert.equal(x.session.state().quit, false, 'the person’s own copy')
  await x.session.act('quit')
  assert.equal(x.fake.state.quits, 0)
  x.fake.end()
  await phase(x, 'ended')
  found = { path: x.installer.path, version: '1.0.5' }
  await toMeeting(x)
  assert.equal(x.session.state().quit, true)
  x.fake.state.quitRefusal = 'in_use'
  await assert.rejects(x.session.act('quit'), { code: 'in_use' })
  await pause(30)
  assert.deepEqual([x.session.state().phase, x.session.state().meeting.state, x.session.state().quitting], ['meeting', 'recording', false])
  x.fake.state.quitRefusal = ''
  await x.session.act('quit')
  assert.deepEqual([x.fake.state.quits, x.session.state().quitting, x.session.state().quit], [1, true, false])
  await phase(x, 'ended')
})

test('a Deban that could not start is said to be that, and no model is asked for', async (t) => {
  const x = await setUp(t)
  Object.assign(x.fake.state, { ready: false, startFailed: true, models: { state: 'failed', done: 0, total: 486e6 } })
  x.session.start({ consent: true, fresh: true })
  await until(() => x.fake.asking(), 'pairing')
  x.fake.approve()
  await phase(x, 'startFailed')
  await x.session.act('models')
  await pause(40)
  assert.equal(x.fake.requests.includes('POST /v1/models/download'), false)
  // Put right in Deban's window: on it goes.
  Object.assign(x.fake.state, { ready: true, startFailed: false, models: { state: 'ready', done: 0, total: 486e6 } })
  await until(() => x.fake.waitingToStart(), 'on to the meeting')
})

test('the trial build offers to quit its Deban wherever it lies', async (t) => {
  const x = await setUp(t, { quitAnywhere: true })
  x.fake.state.quittable = true
  await toMeeting(x)
  assert.equal(x.session.state().quit, true, 'dragged into Applications')
  await x.session.act('quit')
  assert.equal(x.fake.state.quits, 1)
})

test('the speech model is fetched by the click that named it, and offered where there was none', async (t) => {
  const x = await setUp(t)
  x.fake.state.ready = false
  x.fake.state.models = { state: 'waiting', done: 0, total: 486e6 }
  x.session.start({ consent: true, fresh: true })
  await until(() => x.fake.asking(), 'pairing')
  x.fake.approve()
  await phase(x, 'models')
  await pause(40)
  assert.equal(x.fake.requests.includes('POST /v1/models/download'), false, 'nothing is fetched by itself')
  await x.session.act('models')
  await until(() => x.fake.requests.includes('POST /v1/models/download'), 'asked for')
  x.fake.state.models = { state: 'downloading', done: 100e6, total: 486e6 }
  await until(() => x.session.state().phase === 'loading' && x.session.state().done === 100e6, 'progress')
  x.fake.state.models = { state: 'failed', done: 0, total: 486e6 }
  await phase(x, 'models')
  assert.equal(x.session.state().why, 'failed')
  x.fake.state.ready = true
  x.fake.state.models = { state: 'ready', done: 0, total: 486e6 }
  await until(() => x.fake.waitingToStart(), 'on to the meeting')
})

test('a wish to fetch the model does not stay for another day once it is cancelled', async (t) => {
  const x = await setUp(t)
  x.fake.state.ready = false
  x.fake.state.models = { state: 'waiting', done: 0, total: 486e6 }
  x.session.start({ consent: true, fresh: true })
  await until(() => x.fake.asking(), 'pairing')
  x.fake.approve()
  await phase(x, 'models')
  await x.session.act('models')
  await x.session.act('cancel')
  x.fake.state.models = { state: 'waiting', done: 0, total: 486e6 }
  const asked = x.fake.requests.filter((each) => each === 'POST /v1/models/download').length
  x.session.start({ consent: true, fresh: true })
  await phase(x, 'models')
  await pause(40)
  assert.equal(x.fake.requests.filter((each) => each === 'POST /v1/models/download').length, asked)
})

// The to-do page with a stand-in for the DOM.
test('the trial copy works with the trial Deban alone, under its own id', async (t) => {
  assert.deepEqual([BUILD, BUILDS.release.quitAnywhere], [BUILDS.release, false])
  const out = join(temporary(t), 'trial')
  makeTrial(out)
  const manifest = JSON.parse(readFileSync(join(out, 'orca-plugin.json'), 'utf8'))
  assert.deepEqual([manifest.id, manifest.name], ['deban-meeting-trial', 'Deban Meeting (trial)'])
  const script = "import('./worker/deban/build.mjs').then((m) => console.log(JSON.stringify(m.BUILD)))"
  const build = JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: out, encoding: 'utf8' }))
  assert.deepEqual([build.appId, build.appName, build.port, build.support, build.release.sha256], ['app.deban.desktop.trial2', 'Deban 测试2.app', 47654, 'Deban-Orca-Trial2', null])
  assert.equal(build.quitAnywhere, true)
  // Nothing of the released Deban's, nor of the trial one handed out before.
  assert.deepEqual(build.models, ['.local', 'share', 'deban-trial2', 'models'])
  // Nobody is sent to the released app's download page from it, and it can be told from the released plugin.
  assert.deepEqual([build.downloadPage, BUILDS.release.downloadPage], [false, true])
  assert.deepEqual([manifest.contributes.panels[0].title, manifest.contributes.statusBarItems[0].text], ['Deban Meeting (trial)', 'Deban trial'])
  // No screenshots listed, and a version that cannot be taken for a released one.
  assert.equal(manifest.screenshots, undefined)
  // Every file the manifest does name is there: with one missing Orca installs nothing.
  for (const named of [manifest.icon, manifest.cover.path, manifest.main, ...manifest.contributes.panels.map((panel) => panel.entry)]) {
    assert.ok(existsSync(join(out, named)), named)
  }
  assert.equal(manifest.version, '0.3.0-trial.1')
  // Nor does the panel say where to get an app: the trial one is not to be had there.
  const released = readFileSync(new URL('../../panel/index.html', import.meta.url), 'utf8')
  const made = readFileSync(join(out, 'panel', 'index.html'), 'utf8')
  assert.ok(!released.includes("id: 'about'") && !made.includes("id: 'about'"))
  assert.ok(made.includes("const PANEL_NAME = 'Deban Meeting (trial)'"))
  // Its panel calls that Deban by its name; the released one by its own.
  const panel = readFileSync(join(out, 'panel', 'index.html'), 'utf8')
  assert.match(panel, /const APP = \{"en":"Deban Meeting Trial","zh":"Deban Meeting 测试","zh-Hant":"Deban Meeting 測試","ja":"Deban Meeting テスト"\}/)
  assert.ok(readFileSync(new URL('../../panel/index.html', import.meta.url), 'utf8').includes(`const APP = ${JSON.stringify(BUILDS.release.names)}`))
  assert.equal(spaced('请到 Deban Meeting 测试 的窗口'), '请到 Deban Meeting 测试的窗口')
  // The copy's own worker loads: nothing it needs was left out.
  execFileSync(process.execPath, ['-e', "import('./worker/index.mjs').then((m) => { if (typeof m.default !== 'function') process.exit(1) })"], { cwd: out })
})

test('once Deban has gone, the panel stops saying that it is quitting', async (t) => {
  const x = await setUp(t, { quitAnywhere: true })
  x.fake.state.quittable = true
  await toMeeting(x)
  x.fake.end()
  await phase(x, 'ended')
  await x.session.act('quit')
  await pause(50)
  // Still there, saving: still said.
  assert.equal(x.session.state().quitting, true)
  await x.fake.close()
  await until(() => !x.session.state().quitting, 'the word about quitting gone')
  assert.equal(x.session.state().quit, false)
})

test('lines heard and not yet written are said of a meeting that records and of one that is being finished', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  const held = x.fake.meetings.get(x.fake.state.current)
  assert.equal(x.session.state().meeting.linesUnsaved, false)
  held.unsaved = 2
  await until(() => x.session.state().meeting.linesUnsaved, 'said while recording')
  await until(() => x.bar.at(-1).text.startsWith('⚠ '), 'marked in the status bar')
  held.state = 'finishing'
  await phase(x, 'finishing')
  await until(() => x.bar.at(-1).tone === 'warning' && x.bar.at(-1).text.startsWith('⚠ '), 'marked while finishing')
  held.unsaved = 0
  await until(() => !x.session.state().meeting.linesUnsaved && x.bar.at(-1).tone === 'neutral', 'written: no longer said')
})

async function toFailedModel(x, reason) {
  Object.assign(x.fake.state, { ready: false, quittable: true, models: { state: 'failed', done: 0, total: 486e6, ...(reason ? { reason } : {}) } })
  x.session.start({ consent: true, fresh: true })
  await until(() => x.fake.asking(), 'pairing')
  x.fake.approve()
  await phase(x, 'models')
}

test('a speech model that will not load is not fetched again, and a Deban that could not get ready is quit at once', async (t) => {
  const x = await setUp(t, { quitAnywhere: true })
  await toFailedModel(x, 'load')
  assert.equal(x.session.state().why, 'load')
  await x.session.act('models')
  await pause(40)
  assert.equal(x.fake.requests.includes('POST /v1/models/download'), false)
  await x.session.act('quit')
  await pause(40)
  assert.deepEqual([x.fake.state.quits, x.session.state().phase, x.session.state().quitting], [1, 'idle', true])
})

for (const reason of ['download', undefined]) {
  test(`a speech model that failed with ${reason ?? 'no reason given'} can be asked for again`, async (t) => {
    const x = await setUp(t)
    await toFailedModel(x, reason)
    assert.equal(x.session.state().why, 'failed')
    await x.session.act('models')
    await until(() => x.fake.requests.includes('POST /v1/models/download'), 'asked for')
  })
}

test('a meeting that ends with lines unwritten is looked at until they are written', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  const id = x.fake.state.current
  const held = x.fake.meetings.get(id)
  held.unsaved = 2
  x.fake.end({ state: 'incomplete', reason: 'error' })
  await phase(x, 'ended')
  assert.equal(x.session.state().meeting.linesUnsaved, true)
  held.unsaved = 0
  await until(() => !x.session.state().meeting.linesUnsaved, 'written: no longer said')
  await pause(40)
  const asked = x.fake.requests.filter((each) => each === `GET /v1/meeting/${id}`).length
  await pause(60)
  assert.equal(x.fake.requests.filter((each) => each === `GET /v1/meeting/${id}`).length, asked, 'and no further')
})

test('after quitting a Deban that could not load its model, the next start waits until it is gone', async (t) => {
  let opened = 0
  const x = await setUp(t, { quitAnywhere: true, open: async () => void (opened += 1) })
  await toFailedModel(x, 'load')
  await x.session.act('quit')
  x.session.start({ consent: true, fresh: true })
  await pause(60)
  assert.deepEqual([x.session.state().phase, opened], ['opening', 0])
  await x.fake.close()
  await until(() => opened === 1, 'started afresh')
})

test('no time is counted for a meeting taken up again: it would take the pauses for recording', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  await until(() => /\d\d:\d\d$/.test(x.bar.at(-1).text), 'counted from its start')
  assert.equal(typeof x.session.state().meeting.seconds, 'number')
  x.session.stop()
  const again = x.make()
  await again.resume()
  await until(() => again.state().phase === 'meeting', 'taken up again')
  await pause(60)
  assert.equal(again.state().meeting.seconds, undefined)
  assert.match(x.bar.at(-1).text, /^● [^\d]+$/)
})

test('a trial copy given another name goes by it wherever it names itself or that Deban', async (t) => {
  const out = join(temporary(t), 'trial')
  makeTrial(out, { name: 'Deban 测试' })
  const manifest = JSON.parse(readFileSync(join(out, 'orca-plugin.json'), 'utf8'))
  assert.deepEqual([manifest.id, manifest.name, manifest.contributes.panels[0].title, manifest.contributes.statusBarItems[0].text],
    ['deban-meeting-trial', 'Deban 测试', 'Deban 测试', 'Deban 测试'])
  assert.ok(manifest.contributes.commands[0].title.startsWith('Deban 测试: '))
  const { BUILD: made } = await import(join(out, 'worker/deban/build.mjs'))
  assert.deepEqual(made.names, { en: 'Deban 测试', zh: 'Deban 测试', 'zh-Hant': 'Deban 测试', ja: 'Deban 测试' })
  assert.deepEqual([made.appName, made.port, made.minVersion], ['Deban 测试2.app', 47654, '1.0.5'])
  const panel = readFileSync(join(out, 'panel/index.html'), 'utf8')
  assert.ok(panel.includes('"zh":"Deban 测试"') && !panel.includes('Deban Meeting Trial') && !panel.includes('Deban Meeting テスト'))
})

test('an app whose file name has a space and Chinese in it is found and started by its path', async (t) => {
  const places = temporary(t)
  const app = join(places, BUILDS.trial.appName)
  mkdirSync(join(app, 'Contents'), { recursive: true })
  writeFileSync(join(app, 'Contents', 'Info.plist'), `<plist><dict><key>CFBundleIdentifier</key><string>${BUILD.appId}</string><key>CFBundleShortVersionString</key><string>1.0.5</string></dict></plist>`)
  assert.deepEqual(await findApp([app]), { path: app, version: '1.0.5' })
  const launched = []
  await openApp(app, async (program, args) => void launched.push([program, args]))
  assert.deepEqual(launched, [['/usr/bin/open', ['-n', '-g', '-j', app, '--args', '--orca']]])
})
