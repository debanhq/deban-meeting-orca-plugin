// Second round, record @ 843d853. Each M*/N* states what should happen; a failure is a finding.
// Copy to test/unit/ and run: node --test test/unit/recheck.test.mjs
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { makeTrial } from '../../scripts/make-trial.mjs'
import { translator } from '../../src/lib/i18n.js'
import { APP } from '../../src/lib/app-name.js'
import { createRecord } from '../../src/record-view.js'
import { createInstaller, runBoth } from '../../worker/deban/install.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { startFakeDeban } from '../fake-deban.mjs'
import { sent as real } from './sent.mjs'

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
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'recheck-test-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  return work
}

// A stand-in for the DOM, enough for the two views.
const h = (tag, props = {}, ...children) => ({ tag, ...props, children: children.flat(), append() {}, replaceChildren() {} })
const find = (node, ok) => {
  if (Array.isArray(node)) return node.map((each) => find(each, ok)).find(Boolean)
  if (!node || typeof node !== 'object') return null
  return ok(node) ? node : find(node.children, ok)
}
const byId = (node, id) => find(node, (each) => each.id === id)

test('M1 the trial copy holds every file its manifest names, so that Orca takes it', (t) => {
  const out = join(temporary(t), 'trial')
  makeTrial(out)
  const manifest = JSON.parse(readFileSync(join(out, 'orca-plugin.json'), 'utf8'))
  const missing = (manifest.screenshots ?? []).map((shot) => shot.path).filter((file) => !existsSync(join(out, file)))
  assert.deepEqual(missing, [])
})

test('N1 the words quoted from the transcript are shown as they were said', () => {
  const said = '我们先做测试 明天发布'
  const shown = translator('zh')('restsOn', said, 'A', '00:00:01')
  assert.ok(shown.includes(said), shown)
})

// The recording page with the plugin's process stood in for.
function recordPage(answers) {
  globalThis.window = { orca: { plugin: { request: async (name, input) => answers(name, input) } } }
  return createRecord({ h, t: translator('en'), language: () => 'en', render: () => {}, leave: () => {}, address: '', handOff: () => {}, settle: 0 })
}
const idle = (more = {}) => real({ ok: true, phase: 'idle', rev: 0, from: 0, lines: [], ...more })

test('N4 the box for deleting the speech model starts unticked every time', async (t) => {
  const offer = { confirm: { appBytes: 1, modelBytes: 1, models: true } }
  const page = recordPage((name, input) => {
    if (name === 'record.clear' && !input.confirmed) return idle({ downloaded: true, ...offer })
    if (name === 'record.clear') return idle({ downloaded: true })
    if (name === 'record.state') return idle({ downloaded: true })
    return { ok: true, workspaces: [], meetings: [] }
  })
  t.after(() => page.close())
  // Clearing is offered in the home page’s menu, and asked about on the page.
  page.watch()
  await pause()
  const clear = () => page.home().menu.find((entry) => entry.id === 'live-clear').run()
  const box = (id) => byId(page.home().notes, id)
  clear()
  await pause()
  box('live-clear-models').onchange({ target: { checked: true } })
  box('live-clear-yes').onclick()
  await pause()
  clear()
  await pause()
  assert.equal(box('live-clear-models').checked, false)
})

async function setUp(t) {
  const work = temporary(t)
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const secrets = new Map()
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
  const installer = { path: '/downloaded/Deban.app', offer: () => null, present: async () => true, running: async () => false }
  const system = {
    installer, port: fake.port, machine: () => '',
    find: async () => ({ path: installer.path, version: '1.0.5' }),
    open: async () => {}, isDeban: async () => true,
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
    sessions.forEach((each) => each.stop())
    await fake.close()
  })
  fake.state.quittable = true
  return { fake, make, session: make() }
}
async function toEnd(x, before) {
  x.session.start({ consent: true, language: 'en', fresh: true })
  await until(() => x.fake.asking(), 'pairing')
  x.fake.approve()
  await until(() => x.fake.waitingToStart(), 'start question')
  await until(() => x.session.state().phase === 'waiting' && x.fake.waitingToStart(), 'waiting')
  x.fake.confirm()
  await until(() => x.session.state().phase === 'meeting', 'meeting')
  before?.()
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
}

test('N5 quitting is still offered after Orca has started the plugin again', async (t) => {
  const x = await setUp(t)
  await toEnd(x)
  assert.equal(x.session.state().quit, true)
  x.session.stop()
  const again = x.make()
  await again.resume()
  await again.beat()
  assert.equal(again.state().quit, true)
})

test('N6 "Deban is quitting" goes away when Deban stays after all', async (t) => {
  const x = await setUp(t)
  await toEnd(x)
  await x.session.act('quit')
  assert.equal(x.session.state().quitting, true)
  // The person opens Deban: it takes the quit back, and says it cannot be quit from here.
  x.fake.state.quittable = false
  await x.session.beat()
  assert.equal(x.session.state().quitting, false)
})

// The downloaded app as if in place, and lsof as given.
async function installed(t, root, lsof) {
  const { mkdirSync } = await import('node:fs')
  const app = join(root, 'app', 'Deban.app')
  mkdirSync(app, { recursive: true })
  return { app, installer: createInstaller({ root, models: join(root, 'models'), others: () => [], run: () => lsof(app) }) }
}

test('N7 a running Deban is seen also when lsof ends with a complaint', async (t) => {
  const x = await installed(t, temporary(t), (app) =>
    runBoth('/bin/sh', ['-c', 'printf "p1\\nn%s\\n" "$0"; exit 1', `${app}/Contents/MacOS/Deban`]))
  assert.equal(await x.installer.running(), true)
})

test('N8 a running Deban is seen under a home folder named in other than ASCII', async (t) => {
  // What lsof prints when no locale is set, as for a program started by an app: seen on macOS.
  const escaped = (text) => [...Buffer.from(text)].map((b) => (b < 128 ? String.fromCharCode(b) : `\\x${b.toString(16)}`)).join('')
  const x = await installed(t, join(temporary(t), '用户'), async (app) => `p1\nn${escaped(app)}/Contents/MacOS/Deban\n`)
  assert.equal(await x.installer.running(), true)
})

async function drawn(t, state) {
  const page = recordPage((name) => (name === 'record.state' ? idle(state) : { ok: true, workspaces: [], meetings: [] }))
  t.after(() => page.close())
  page.open()
  await pause()
  return page.page()
}

test('while lines are unwritten the panel says so, and not that the meeting is being finished', async (t) => {
  const meeting = { id: 'a'.repeat(32), total: 0, state: 'finishing', missing: [] }
  const plain = await drawn(t, { phase: 'finishing', meeting })
  assert.ok(byId(plain, 'live-status') && !byId(plain, 'live-unsaved-lines'))
  const held = await drawn(t, { phase: 'finishing', meeting: { ...meeting, linesUnsaved: true } })
  assert.ok(byId(held, 'live-unsaved-lines') && !byId(held, 'live-status'))
  const running = await drawn(t, { phase: 'meeting', meeting: { ...meeting, state: 'recording', linesUnsaved: true } })
  assert.ok(byId(running, 'live-unsaved-lines'))
})

test('a speech model that will not load has no button to fetch it again', async (t) => {
  const load = await drawn(t, { phase: 'models', why: 'load' })
  assert.ok(byId(load, 'live-problem') && byId(load, 'live-show') && byId(load, 'live-cancel') && !byId(load, 'live-models'))
  // With the recorder the plugin fetched for itself, nobody is sent to a window: it is started again.
  const own = await drawn(t, { phase: 'models', why: 'load', own: true, problem: 'model_load' })
  assert.ok(byId(own, 'live-retry') && byId(own, 'live-report') && !byId(own, 'live-show') && !byId(own, 'live-models'))
  const failed = await drawn(t, { phase: 'models', why: 'failed' })
  assert.ok(byId(failed, 'live-models') && byId(failed, 'live-cancel'))
})

test('no page of a meeting has a button that quits Deban', async (t) => {
  const meeting = { id: 'a'.repeat(32), total: 0, state: 'recording', missing: [], linesUnsaved: true }
  const running = await drawn(t, { phase: 'meeting', quit: true, meeting })
  assert.ok(byId(running, 'live-end') && !byId(running, 'live-quit'))
  const ended = await drawn(t, { phase: 'ended', quit: true, meeting: { ...meeting, state: 'incomplete', reason: 'error', complete: false, todos: [] } })
  assert.ok(byId(ended, 'live-unsaved-lines') && !byId(ended, 'live-quit'))
  const written = await drawn(t, { phase: 'meeting', quit: true, meeting: { ...meeting, linesUnsaved: false } })
  assert.ok(byId(written, 'live-end') && !byId(written, 'live-quit'))
})

test('a recording whose running copy is there is not called unsaved: Deban’s own sentence is shown', async (t) => {
  const base = { id: 'a'.repeat(32), total: 0, state: 'final', reason: null, complete: true, missing: [], todos: [], recordingFailed: true }
  const said = async (more) => find(byId(await drawn(t, { phase: 'ended', meeting: { ...base, ...more } }), 'live-unsaved'), (each) => each.class === 'long')
  const text = (node) => node.children.map((each) => (typeof each === 'string' ? each : (each.textContent ?? text(each)))).join('')
  const without = text(await said({}))
  assert.match(without, /couldn’t be saved/)
  assert.equal(text(await said({ recordingInCopy: false })), without)
  assert.equal(text(await said({ recordingInCopy: true })),
    `Meeting recordings that couldn’t be recovered: 1. The backups are kept. Check your free disk space. ${APP.en} will try again at the next start.`)
  assert.equal(text(await said({ recordingInCopy: true, recordingCopyPartial: true })),
    `This meeting’s recording is incomplete. The backup has only the first part; ${APP.en} will try to recover it at the next start. Check your free disk space.`)
  // In Chinese and Japanese too, word for word as in its window.
  assert.deepEqual(['zh', 'ja'].map((language) => [translator(language)('live_in_copy'), translator(language)('live_copy_part')]), [
    ['有 1 场会议的录音没能恢复，备份还在。请检查磁盘空间，下次启动时会再试。', '这场会议的录音没有录全，备份里只有前面一部分，下次启动时会试着恢复。请检查磁盘空间。'],
    ['1 件の会議の録音を復元できませんでした。バックアップは残っています。ディスクの空き容量を確認してください。次の起動時にもう一度試します。',
      'この会議の録音は一部が欠けています。バックアップには最初の部分だけが残っていて、次の起動時に復元を試みます。ディスクの空き容量を確認してください。']
  ])
})

test('what Deban says of its running copy reaches the panel', async (t) => {
  const x = await setUp(t)
  await toEnd(x, () => x.fake.set({ recordingFailed: true, inCopy: true, copyPart: true }))
  const { recordingFailed, recordingInCopy, recordingCopyPartial } = x.session.state().meeting
  assert.deepEqual([recordingFailed, recordingInCopy, recordingCopyPartial], [true, true, true])
})
