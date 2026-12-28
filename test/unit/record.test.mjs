// Recording through Deban, against a stand-in for Deban: pairing, what is checked before anything
// is said, a meeting from start to finish, and what happens when something goes wrong. No program is
// started and no real Deban is reached.
import { BUILD } from '../../worker/deban/build.mjs'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { connected } from '../../worker/deban/client.mjs'
import { findApp, genuine, newEnough, openApp, unsupported } from '../../worker/deban/machine.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { clock, createSession } from '../../worker/deban/session.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what) {
  for (let i = 0; i < 1000; i++) {
    if (await check()) return
    await pause()
  }
  assert.fail(`never: ${what}`)
}

async function setUp(t, over = {}) {
  const work = mkdtempSync(join(tmpdir(), 'record-test-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const secrets = new Map()
  const bar = []
  const opened = []
  const host = {
    call: async (method, params) => {
      if (method === 'secrets.get') return { value: secrets.get(params.key) ?? null }
      if (method === 'secrets.set') return secrets.set(params.key, params.value), { ok: true }
      if (method === 'secrets.delete') return secrets.delete(params.key), { ok: true }
      if (method === 'statusBar.update') return bar.push(params), { ok: true }
      throw new Error(`not stood in for: ${method}`)
    }
  }
  const sleep = () => pause()
  // Nothing on this computer is looked at: what was "downloaded" is only remembered here.
  const installer = {
    path: '/downloaded/Deban.app',
    there: false,
    offered: null,
    offer: () => installer.offered,
    present: async () => installer.there,
    download: async ({ progress, signal }) => {
      for (const done of [1, 2]) {
        progress(done * 1e6, 2e6)
        await pause(20)
        if (signal.aborted) throw Object.assign(new Error('aborted'), { code: 'aborted' })
      }
      installer.there = true
    },
    running: async () => false,
    sizes: async () => ({ appBytes: 3e8, modelBytes: 4e8, models: true }),
    clear: async ({ models }) => ((installer.there = false), { removedModels: models })
  }
  const system = {
    installer,
    port: fake.port,
    machine: () => '',
    find: async () => ({ path: '/Applications/Deban.app', version: '1.0.5' }),
    open: async (path) => opened.push(path),
    isDeban: async () => true,
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep }),
    sleep,
    ...over
  }
  const session = createSession(host, system)
  t.after(async () => {
    session.stop()
    await fake.close()
    rmSync(work, { recursive: true, force: true })
  })
  const phase = () => session.state().phase
  const reach = (wanted) => until(() => phase() === wanted, `phase ${wanted}, at ${phase()}`)
  return { work, folder, fake, secrets, bar, opened, host, system, session, phase, reach, installer }
}

async function toMeeting(x, language = 'zh') {
  x.session.start({ consent: true, language })
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.fake.waitingToStart(), 'the start question')
  await x.reach('waiting')
  x.fake.confirm()
  await x.reach('meeting')
}

test('what this computer can do', () => {
  const mac = { platform: 'darwin', system: '24.6.0', processor: 'Apple M3 Pro' }
  assert.equal(unsupported(mac), '')
  assert.equal(unsupported({ ...mac, system: '25.6.0' }), '')
  assert.equal(unsupported({ ...mac, system: '23.6.0' }), 'oldMac')
  assert.equal(unsupported({ ...mac, processor: 'Intel(R) Core(TM) i7' }), 'intel')
  assert.equal(unsupported({ ...mac, platform: 'win32' }), 'windows')
  assert.equal(unsupported({ ...mac, platform: 'linux' }), 'linux')
  for (const [version, enough] of [['1.0.5', true], ['1.0.10', true], ['1.1', true], ['2.0.0', true], ['1.0.4', false], ['1.0', false], ['', false]]) {
    assert.equal(newEnough(version), enough, version)
  }
  assert.equal(clock(5), '00:05')
  assert.equal(clock(3723), '1:02:03')
})

test('finding Deban, starting it and checking who answers', async (t) => {
  const work = mkdtempSync(join(tmpdir(), 'record-test-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const app = (name, id, version) => {
    mkdirSync(join(work, name, 'Contents'), { recursive: true })
    writeFileSync(join(work, name, 'Contents', 'Info.plist'),
      `<plist><dict>\n<key>CFBundleIdentifier</key><string>${id}</string>\n<key>CFBundleShortVersionString</key>\n<string>${version}</string>\n</dict></plist>`)
    return join(work, name)
  }
  const places = [app('a.app', 'app.deban.desktop', '1.0.3'), app('b.app', 'app.deban.desktop', '1.0.5'), app('c.app', 'other.app', '9.9'), join(work, 'none.app')]
  assert.deepEqual(await findApp(places), { path: places[1], version: '1.0.5' })
  assert.equal(await findApp([places[2], places[3]]), null)
  const ran = []
  await openApp('/Applications/Deban.app', async (...args) => ran.push(args))
  assert.deepEqual(ran, [['/usr/bin/open', ['-n', '-g', '-j', '/Applications/Deban.app', '--args', '--orca']]])
  const answering = (listeners, signed = true) => async (program, args) => {
    if (program === '/usr/sbin/lsof') return listeners
    assert.equal(program, '/usr/bin/codesign')
    assert.deepEqual([args[0], args[1], args[2]], ['--verify', '-R=anchor apple generic and certificate leaf[subject.OU] = "969VZL2M22"', '123'])
    if (!signed) throw new Error('code failed to satisfy specified code requirement(s)')
    return ''
  }
  assert.equal(await genuine(47651, answering('p123\nf5\n')), true)
  assert.equal(await genuine(47651, answering('p123\nf5\n', false)), false)
  assert.equal(await genuine(47651, answering('p123\np456\n')), false)
  assert.equal(await genuine(47651, answering('')), false)
  assert.equal(await genuine(47651, async () => Promise.reject(new Error('no listener'))), false)
})

const pairer = (x) => async (show = () => {}) =>
  pairWith(await prepareSecret(x.folder), { port: x.fake.port, show, sleep: () => pause() })

test('pairing: the same four digits, a private file that is gone afterwards, and a signed call', async (t) => {
  const x = await setUp(t)
  let shown = ''
  const done = pairer(x)((code) => (shown = code))
  await until(() => shown, 'the digits')
  assert.equal(shown, x.fake.asking())
  assert.deepEqual(readdirSync(x.folder), [])
  x.fake.approve()
  const connection = await done
  const call = connected({ port: x.fake.port, id: connection.id, key: Buffer.from(connection.key, 'hex') })
  assert.equal((await call('GET', '/v1/status')).ready, true)
  x.fake.state.impostor = true
  await assert.rejects(call('GET', '/v1/status'), { code: 'impostor' })
  assert.deepEqual(x.fake.problems, [])
})

test('pairing: every way it can end without a connection is told apart, and no file stays', async (t) => {
  const x = await setUp(t)
  const pair = pairer(x)
  const answered = (status) => pair(() => setTimeout(() => x.fake.answerPair(status), 10))
  for (const [status, code] of [['denied', 'pairDenied'], ['expired', 'pairExpired'], ['taken', 'taken'], ['failed', 'notSaved']]) {
    await assert.rejects(answered(status), { code }, status)
  }
  // Deban has forgotten the question altogether.
  await assert.rejects(pair(() => setTimeout(() => (x.fake.state.forgotten = x.fake.state.waiting.hello.id), 10)), { code: 'pairExpired' })
  x.fake.state.waiting = null
  x.fake.state.stopped = true
  await assert.rejects(pair(), { code: 'turned_off' })
  x.fake.state.stopped = false
  x.fake.connections.set('another', Buffer.alloc(32))
  await assert.rejects(pair(), { code: 'already_connected' })
  x.fake.connections.clear()
  assert.deepEqual(readdirSync(x.folder), [])
  assert.deepEqual(x.fake.problems, [])
})

test('pairing: something that does not hold the secret gets nothing more', async (t) => {
  const x = await setUp(t)
  x.fake.state.impostor = true
  const before = x.fake.requests.length
  await assert.rejects(pairer(x)(), { code: 'impostor' })
  assert.deepEqual(x.fake.requests.slice(before), ['POST /v1/pair'])
  assert.deepEqual(readdirSync(x.folder), [])
})

test('the one-time file is there before Deban is started, and unused it is removed', async (t) => {
  const work = mkdtempSync(join(tmpdir(), 'record-test-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const folder = join(work, 'pair')
  // A port nothing listens on until Deban is "started".
  const spare = await startFakeDeban({ pairFolder: folder })
  const port = spare.port
  await spare.close()
  let fake = null
  let kept = []
  const present = []
  const x = await setUp(t, {
    port,
    open: async () => {
      present.push(readdirSync(folder).length)
      fake = await startFakeDeban({ pairFolder: folder, port })
      // Deban keeps its connections from one start to the next.
      for (const [id, key] of kept) fake.connections.set(id, key)
    },
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port, show, sleep: () => pause() })
  })
  t.after(() => fake?.close())
  x.session.start({ consent: true })
  await until(() => fake?.asking(), 'the pairing question')
  assert.deepEqual(present, [1])
  fake.approve()
  await x.reach('waiting')
  assert.deepEqual(readdirSync(folder), [])
  // With a connection already there, the file written for the start is taken away unused.
  kept = [...fake.connections]
  await fake.close()
  const again = createSession(x.host, x.system)
  t.after(() => again.stop())
  again.start({ consent: true })
  await until(() => again.state().phase === 'waiting', 'asked again without pairing')
  assert.deepEqual(present, [1, 1])
  assert.deepEqual(readdirSync(folder), [])
})

for (const [name, over, phase] of [
  ['an unsupported computer', { machine: () => 'intel' }, 'unsupported'],
  ['no Deban', { find: async () => null }, 'noApp'],
  ['an old Deban', { find: async () => ({ path: '/Applications/Deban.app', version: '1.0.3' }) }, 'oldApp'],
  ['a listener that is not Deban', { isDeban: async () => false }, 'untrusted']
]) {
  test(`${name}: nothing is sent, paired or started`, async (t) => {
    const x = await setUp(t, over)
    await x.session.start({ consent: true }).finished
    assert.equal(x.phase(), phase)
    assert.deepEqual(x.fake.requests.filter((request) => request !== 'GET /v1/hello'), [])
    assert.equal(x.secrets.size, 0)
    assert.equal(existsSync(x.folder), false)
  })
}

test('a meeting from the first click to the complete transcript', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  assert.equal(x.secrets.size, 1)
  const first = x.fake.say('佐藤', '下周五发布。')
  x.fake.say('王', '我来写说明。', { translation: 'I will write the notes.' })
  await until(() => x.session.state().lines.length === 2, 'two lines')
  const seen = x.session.state()
  assert.equal(seen.lines[1].translation, 'I will write the notes.')
  assert.equal(x.session.state({ from: 2, rev: seen.rev }).lines.length, 0)
  // An echo is taken away: the panel is told to start over.
  x.fake.drop(first)
  await until(() => x.session.state().lines.length === 1, 'the echo gone')
  assert.notEqual(x.session.state().rev, seen.rev)
  await x.session.act('pause')
  await until(() => x.session.state().meeting.state === 'paused', 'paused')
  await until(() => x.bar.at(-1).text.startsWith('❚❚ 已暂停'), 'status bar says paused')
  await x.session.act('resume')
  await until(() => x.bar.at(-1).text.startsWith('● 录音中'), 'status bar says recording')
  await x.session.act('end')
  await x.reach('ended')
  assert.equal(x.session.state().meeting.complete, true)
  assert.deepEqual(x.bar.at(-1), { id: 'recording', visible: false })
  assert.deepEqual(x.fake.problems, [])
  // The next one needs no pairing.
  const paired = x.fake.requests.filter((request) => request === 'POST /v1/pair').length
  x.session.start({ consent: true })
  await until(() => x.fake.waitingToStart(), 'the second start question')
  assert.equal(x.fake.requests.filter((request) => request === 'POST /v1/pair').length, paired)
})

test('long transcripts are read page by page and handed to the panel in pieces', async (t) => {
  const x = await setUp(t)
  await toMeeting(x, 'en')
  x.fake.pageLines = 100
  for (let i = 0; i < 450; i++) x.fake.say('A', `line ${i}`)
  await until(() => x.session.state().meeting.total === 450, 'all lines')
  const first = x.session.state()
  assert.equal(first.lines.length, 200)
  const second = x.session.state({ from: 200, rev: first.rev })
  assert.equal(second.lines[0].text, 'line 200')
  const last = x.session.state({ from: 400, rev: first.rev })
  assert.equal(last.lines.length, 50)
})

test('a meeting cut short is never called complete', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.say('A', 'half')
  x.fake.end({ state: 'incomplete', reason: 'interrupted' })
  await x.reach('ended')
  assert.deepEqual([x.session.state().meeting.complete, x.session.state().meeting.reason], [false, 'interrupted'])
})

test('not agreed in Deban is not a meeting, and each reason is kept apart', async (t) => {
  const x = await setUp(t)
  x.session.start({ consent: true })
  await until(() => x.fake.asking(), 'pairing')
  // While Deban is asking there is nothing to cancel here: the answer is given there.
  await x.session.act('cancel')
  assert.equal(x.phase(), 'pairing')
  x.fake.approve()
  await x.reach('waiting')
  await x.session.act('cancel')
  assert.equal(x.phase(), 'waiting')
  for (const [status, note] of [['denied', 'notStarted'], ['expired', 'notStarted'], ['cancelled', 'ownMeeting']]) {
    await until(() => x.fake.waitingToStart(), 'the start question')
    await x.reach('waiting')
    x.fake.refuse(status)
    await x.reach('idle')
    assert.equal(x.session.state().note, note, status)
    x.session.start({ consent: true })
  }
  await until(() => x.fake.waitingToStart(), 'the start question')
  await x.reach('waiting')
  x.fake.refuse('failed', 'capture_unavailable')
  await x.reach('failed')
  assert.equal(x.session.state().code, 'capture_unavailable')
  // A start refused is not said as a connection that would not be taken yet.
  for (const [busy, ready, stopped, code] of [[true, true, false, 'startNotNow'], [false, true, true, 'turned_off']]) {
    Object.assign(x.fake, { busy })
    Object.assign(x.fake.state, { ready, stopped })
    x.session.start({ consent: true })
    await until(() => x.phase() === 'failed' && x.session.state().code === code, code)
  }
  assert.deepEqual(x.fake.problems, [])
})

test('paused in Deban, sound missing and a recording not saved are all passed on', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.say('A', 'one')
  x.fake.pauseInDeban()
  await until(() => x.session.state().meeting.inDeban, 'paused in Deban')
  await x.session.act('resume')
  await pause(20)
  assert.equal(x.session.state().meeting.state, 'paused')
  x.fake.set({ state: 'recording', reason: null, missing: ['computer', 'other'] })
  await until(() => x.session.state().meeting.missing?.join() === 'computer', 'missing sound')
  x.fake.set({ recordingFailed: true, todos: [{ text: 'write it up', uid: 1 }], summary: [{ text: 's', uid: null }] })
  await x.session.act('end')
  await x.reach('ended')
  const { meeting } = x.session.state()
  assert.deepEqual([meeting.complete, meeting.recordingFailed, meeting.missing], [true, true, ['computer']])
  // This one says nothing of a running copy, like a Deban from before there was such a word.
  assert.deepEqual([meeting.recordingInCopy, meeting.recordingCopyPartial], [false, false])
  assert.deepEqual(meeting.todos, [{ text: 'write it up', uid: 1 }])
  assert.equal(x.session.state().lines.length, 1)
})

test('revoked in Deban: the key is forgotten and the next start pairs again', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.revoke()
  await x.reach('idle')
  assert.equal(x.session.state().note, 'revoked')
  assert.equal(x.secrets.size, 0)
  x.session.start({ consent: true })
  await until(() => x.fake.asking(), 'pairing again')
  assert.equal(x.secrets.size, 0)
})

test('Deban gone in the middle: said so, and nothing is called ended', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  await x.fake.close()
  await x.reach('lost')
  assert.equal(x.bar.at(-1).text, `连不上 ${BUILD.names.zh}`)
})

test('after Orca restarts the plugin, a meeting still running is picked up', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.say('A', 'still going')
  x.session.stop()
  const again = createSession(x.host, x.system)
  t.after(() => again.stop())
  await again.resume()
  await until(() => again.state().phase === 'meeting' && again.state().lines.length === 1, 'picked up')
  assert.equal(x.opened.length, 0)
})

test('somebody else on the port: nothing on the first press; pressed again, Deban is told once more', async (t) => {
  let genuine = false
  const x = await setUp(t, { isDeban: async () => genuine })
  await x.session.start({ consent: true }).finished
  assert.equal(x.phase(), 'untrusted')
  assert.equal(x.opened.length, 0)
  const pressed = x.session.start({ consent: true })
  await pressed.finished
  assert.equal(x.opened.length, 1)
  assert.equal(x.phase(), 'untrusted')
  assert.deepEqual(readdirSync(x.folder), [])
  assert.deepEqual(x.fake.requests.filter((request) => request !== 'GET /v1/hello'), [])
})

test('without Deban: the download is named first, fetched on the click, and the start goes on', async (t) => {
  let x
  x = await setUp(t, {
    find: async () => (x.installer.there ? { path: x.installer.path, version: '1.0.5' } : null)
  })
  x.installer.offered = { version: '1.0.5', bytes: 271e6, modelBytes: 486e6, host: 'github.com' }
  await x.session.start({ consent: true }).finished
  assert.equal(x.phase(), 'noApp')
  assert.deepEqual(x.session.state().offer, x.installer.offered)
  assert.equal(x.installer.there, false)
  x.session.download({})
  await until(() => x.fake.asking(), 'the pairing question after the download')
  await assert.rejects(x.session.clear(), { code: 'busy' })
  x.fake.approve()
  // The download's click was no consent to record: connected, and no meeting is asked for.
  await x.reach('idle')
  assert.equal(x.session.state().downloaded, true)
  assert.ok(!x.fake.requests.includes('POST /v1/meeting/start'))
})

test('a download can be cancelled, is offered only for this plugin’s own copy, and clearing waits for Deban to quit', async (t) => {
  let x
  let found = { path: '/Applications/Deban.app', version: '1.0.4' }
  x = await setUp(t, { find: async () => found })
  x.installer.offered = { version: '1.0.5', bytes: 2e6, modelBytes: 486e6, host: 'github.com' }
  // The person's own old copy is theirs to update: nothing is offered beside it.
  await x.session.start({ consent: true }).finished
  assert.equal(x.phase(), 'oldApp')
  assert.equal(x.session.state().offer, null)
  x.session.download({})
  assert.equal(x.phase(), 'oldApp')
  // The downloaded one, grown old, is fetched anew only on a click.
  found = { path: x.installer.path, version: '1.0.4' }
  await x.session.start({ consent: true }).finished
  assert.deepEqual(x.session.state().offer, x.installer.offered)
  x.session.download({})
  await until(() => x.phase() === 'downloading', 'downloading')
  await x.session.act('cancel')
  assert.equal(x.phase(), 'idle')
  await pause(60)
  assert.equal(x.phase(), 'idle')
  assert.equal(x.installer.there, false)
  // Another Deban holds the port: the person is told to quit it.
  await assert.rejects(x.session.clear(), { code: 'app_open' })
  await x.fake.close()
  x.installer.there = true
  // Asked twice: first what there is, then, agreed to, the removing.
  // What it was to download is told apart from what it takes once installed.
  assert.deepEqual(await x.session.clear(), { confirm: { appBytes: 3e8, modelBytes: 4e8, models: true, download: 2e6 } })
  assert.equal(x.installer.there, true)
  assert.deepEqual(await x.session.clear({ confirmed: true, models: true }), { removedModels: true })
  assert.equal(x.session.state().note, 'clearedAll')
  assert.equal(x.session.state().downloaded, false)
})

test('while the plugin is on, the connected Deban hears from it, and nothing else does', async (t) => {
  let real = true
  const x = await setUp(t, { isDeban: async () => real, beatEvery: 20 })
  const asked = () => x.fake.requests.filter((request) => request === 'GET /v1/status').length
  // Never connected: not a word, and nothing is opened.
  await x.session.beat()
  assert.deepEqual([x.fake.requests.length, x.opened.length], [0, 0])
  await toMeeting(x)
  x.fake.end()
  await x.reach('ended')
  const before = asked()
  x.session.keepAlive()
  await until(() => asked() >= before + 3, 'three beats')
  x.session.stop()
  await pause(60)
  const stopped = asked()
  await pause(60)
  assert.equal(asked(), stopped)
  // Something else on the port is told nothing.
  real = false
  await x.session.beat()
  assert.equal(asked(), stopped)
  // Revoked in Deban: the key is let go, and no more is sent.
  real = true
  x.fake.revoke()
  await x.session.beat()
  assert.equal(x.secrets.size, 0)
  assert.equal(x.opened.length, 0)
})

test('looking for a meeting out of reach never opens Deban, also when it has gone', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.state.impostor = true
  await x.reach('lost')
  await x.fake.close()
  await x.session.beat()
  await pause(150)
  assert.deepEqual(x.opened, [])
  await x.reach('lost')
  // The person's own retry still opens it.
  x.session.start({ consent: true })
  await until(() => x.opened.length === 1, 'opened on the click')
})
