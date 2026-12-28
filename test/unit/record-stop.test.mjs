// A recording that stops during a meeting because the disk is nearly full, while the words are still
// written: what the panel and the status bar say, during the meeting and after it. Deban is stood in
// for; its two fields for this are left out, as by an older Deban, unless a test sets them.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { APP } from '../../src/lib/app-name.js'
import { translator } from '../../src/lib/i18n.js'
import { createRecord } from '../../src/record-view.js'
import { sent as real } from './sent.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
// Waited for by the clock, not by a count of turns: the page asks again only every five seconds after
// an empty answer (record-view.js, SLOW_TICKS), and a busy machine is slower than that.
const PATIENCE = 20_000
async function until(check, what) {
  const from = Date.now()
  while (!(await check())) {
    if (Date.now() - from > PATIENCE) assert.fail(`never: ${what}`)
    await pause()
  }
}

async function setUp(t) {
  const work = mkdtempSync(join(tmpdir(), 'record-stop-test-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const secrets = new Map()
  const bar = []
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
  const system = {
    installer: { path: '/downloaded/Deban.app', offer: () => null, present: async () => false, running: async () => false },
    port: fake.port, machine: () => '',
    find: async () => ({ path: '/Applications/Deban.app', version: '1.0.5' }),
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
    rmSync(work, { recursive: true, force: true })
  })
  const session = make()
  const meeting = () => session.state().meeting
  return { fake, bar, session, make, meeting }
}

async function toMeeting(x) {
  x.session.start({ consent: true, language: 'zh', fresh: true })
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.fake.waitingToStart(), 'the start question')
  await until(() => x.session.state().phase === 'waiting' && x.fake.waitingToStart(), 'waiting')
  x.fake.confirm()
  await until(() => x.session.state().phase === 'meeting', 'meeting')
}

const AT = new Date(2026, 0, 5, 9, 7).getTime() / 1000

// A stand-in for the DOM, enough for the page.
const h = (tag, props = {}, ...children) => ({ tag, ...props, children: children.flat(), append() {}, replaceChildren() {} })
const find = (node, ok) => {
  if (Array.isArray(node)) return node.map((each) => find(each, ok)).find(Boolean)
  if (!node || typeof node !== 'object') return null
  return ok(node) ? node : find(node.children, ok)
}
const byId = (node, id) => find(node, (each) => each.id === id)
const words = (node) => {
  if (Array.isArray(node)) return node.map(words).join('')
  if (node === null || node === undefined || node === false) return ''
  if (typeof node !== 'object') return String(node)
  return node.children ? words(node.children) : (node.textContent ?? '')
}

async function drawn(t, state, language = 'zh') {
  globalThis.window = {
    orca: {
      plugin: {
        request: async (name) =>
          name === 'record.state' ? { ok: true, rev: 0, from: 0, lines: [], ...real(state) } : { ok: true, workspaces: [], meetings: [] }
      }
    }
  }
  const page = createRecord({ h, t: translator(language), language: () => language, render: () => {}, leave: () => {}, address: '', handOff: () => {} })
  t.after(() => page.close())
  page.open()
  await pause(10)
  return page.page()
}

const base = { id: 'a'.repeat(32), total: 0, title: 'W', missing: [], todos: [] }
const running = (t, more, language) =>
  drawn(t, { phase: 'meeting', meeting: { ...base, state: 'recording', recordingFailed: false, ...more } }, language)
const ended = (t, more, language) =>
  drawn(t, { phase: 'ended', meeting: { ...base, state: 'final', complete: true, recordingFailed: false, ...more } }, language)

test('stopped during the meeting: what Deban says reaches the panel, and the status bar no longer says recording', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  assert.deepEqual([x.meeting().recordingSaved, x.meeting().recordingStoppedAt], [null, null])
  x.fake.set({ recordingFailed: true, saved: 'part', stoppedAt: AT })
  await until(() => x.meeting().recordingStoppedAt === AT, 'the stop')
  assert.equal(x.meeting().recordingSaved, 'part')
  await until(() => x.bar.at(-1).text === '⚠ 录音已停', `the status bar, at ${x.bar.at(-1).text}`)
  assert.equal(x.bar.at(-1).tone, 'warning')
  await x.session.act('pause')
  await until(() => x.bar.at(-1).text === '❚❚ 已暂停', 'paused')
})

// The whole sentence of a card, which stands under its few words.
const long = (card) => words(find(card, (each) => each.class === 'long'))

test('stopped during the meeting: the page says at what time, and that the words are still written', async (t) => {
  const page = await running(t, { recordingStoppedAt: AT, recordingSaved: 'part', recordingFailed: true })
  assert.equal(long(byId(page, 'live-off')), '录音已在 09:07 停止，文字还在记。')
  // Not the sentence of a recording that was lost.
  assert.ok(!byId(page, 'live-unsaved'))
  const writing = await running(t, { recordingStoppedAt: AT, recordingSaved: null })
  assert.equal(long(byId(writing, 'live-off')), '录音已在 09:07 停止，文字还在记。')
  const nothing = await running(t, { recordingStoppedAt: AT, recordingSaved: 'none', recordingFailed: true })
  assert.equal(long(byId(nothing, 'live-unsaved')), '停止之前的录音没有存下。')
  const paused = await running(t, { state: 'paused', recordingStoppedAt: AT, recordingSaved: 'part' })
  assert.match(words(byId(paused, 'live-status')), /已暂停/)
  assert.equal(long(byId(paused, 'live-stopped')), '录音已在 09:07 停止，文字还在记。')
  for (const [language, sentence] of [
    ['en', 'Recording stopped at 09:07. The words are still being written down.'],
    ['ja', '録音は 09:07 に停止しました。文字起こしは続いています。']
  ]) {
    const other = await running(t, { recordingStoppedAt: AT, recordingSaved: 'part' }, language)
    assert.equal(long(byId(other, 'live-off')), sentence)
  }
})

test('a meeting that was never recorded says so from its start to its end', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.set({ recordingFailed: true, saved: 'none', stoppedAt: null })
  await until(() => x.meeting().recordingSaved === 'none', 'none')
  await until(() => x.bar.at(-1).text === '⚠ 没有录音', `the status bar, at ${x.bar.at(-1).text}`)
  const during = await running(t, { recordingSaved: 'none', recordingStoppedAt: null, recordingFailed: true })
  assert.equal(long(byId(during, 'live-off')), '磁盘空间不够，这场没有录音，文字还在记。')
  assert.ok(!byId(during, 'live-unsaved'))
  const after = await ended(t, { recordingSaved: 'none', recordingStoppedAt: null, recordingFailed: true })
  assert.equal(long(byId(after, 'live-unsaved')), '这场会议的录音没有存下。')
})

test('after the meeting: only a part, or nothing', async (t) => {
  const part = await ended(t, { recordingSaved: 'part', recordingStoppedAt: AT, recordingFailed: true })
  assert.equal(long(byId(part, 'live-unsaved')), '录音在 09:07 停止，只存下了这之前的部分。')
  // The first part alone came back after a quit: there is no time to name.
  const untimed = await ended(t, { recordingSaved: 'part', recordingStoppedAt: null, recordingFailed: true })
  assert.equal(long(byId(untimed, 'live-unsaved')), '这场会议的录音只存下了一部分。')
  const none = await ended(t, { recordingSaved: 'none', recordingStoppedAt: AT, recordingFailed: true })
  assert.equal(long(byId(none, 'live-unsaved')), '这场会议的录音没有存下。')
  // While Deban still has the running copy, what its window says is said.
  const copy = await ended(t, { recordingSaved: 'none', recordingFailed: true, recordingInCopy: true, recordingCopyPartial: true })
  assert.equal(long(byId(copy, 'live-unsaved')), translator('zh')('live_copy_part'))
  const full = await ended(t, { recordingSaved: 'full', recordingStoppedAt: null })
  assert.ok(!byId(full, 'live-unsaved'))
  const waiting = await ended(t, { recordingSaved: null, recordingStoppedAt: AT })
  // With an app of their own to quit, they are told not to; with the plugin's recorder there is none.
  assert.equal(long(byId(waiting, 'live-unsaved')), `停止之前的录音还没写好。如果磁盘空间不够，请腾出一些。写好之前不要退出 ${APP.zh} 桌面版，也不要关机。`)
  const own = await drawn(t, { phase: 'ended', own: true, meeting: { ...base, state: 'final', complete: true, recordingSaved: null, recordingStoppedAt: AT } })
  assert.equal(long(byId(own, 'live-unsaved')), '停止之前的录音还没写好。如果磁盘空间不够，请腾出一些。写好之前不要关机。')
  const unasked = await ended(t, { recordingSaved: null, recordingStoppedAt: null })
  assert.ok(!byId(unasked, 'live-unsaved'))
})

test('a recording written after the meeting, once there is room, is what the panel says then', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.set({ saved: null, stoppedAt: AT })
  await until(() => x.meeting().recordingStoppedAt === AT, 'the stop')
  const id = x.meeting().id
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  assert.deepEqual([x.meeting().recordingSaved, x.meeting().recordingFailed], [null, false])
  x.fake.set({ saved: 'part', recordingFailed: true }, id)
  await until(() => x.meeting().recordingSaved === 'part', 'written')
  assert.equal(x.meeting().recordingFailed, true)
})

test('said lost, then written after all: the panel is told', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.set({ saved: 'none', stoppedAt: AT, recordingFailed: true })
  await until(() => x.meeting().recordingSaved === 'none', 'none')
  const id = x.meeting().id
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  x.fake.set({ saved: 'full', stoppedAt: null, recordingFailed: false }, id)
  await until(() => x.meeting().recordingSaved === 'full', 'written')
  assert.equal(x.meeting().recordingFailed, false)
})

test('the plugin gone after the stop, and started again: the meeting is picked up as stopped', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.set({ saved: 'part', stoppedAt: AT, recordingFailed: true })
  await until(() => x.meeting().recordingStoppedAt === AT, 'the stop')
  x.session.stop()
  const again = x.make()
  await again.resume()
  await until(() => again.state().meeting?.recordingStoppedAt === AT, 'picked up')
  assert.equal(again.state().phase, 'meeting')
  await until(() => /录音已停|stopped/.test(x.bar.at(-1).text ?? ''), `the status bar, at ${x.bar.at(-1).text}`)
})

test('a Deban from before these two fields is shown as before', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  x.fake.set({ recordingFailed: true })
  await until(() => x.meeting().recordingFailed, 'failed')
  assert.deepEqual([x.meeting().recordingSaved, x.meeting().recordingStoppedAt], [null, null])
  await until(() => x.bar.at(-1).text.startsWith('● 录音中'), 'recording')
  const during = await running(t, { recordingFailed: true })
  assert.match(words(byId(during, 'live-status')), /^录音中/)
  assert.equal(long(byId(during, 'live-unsaved')), translator('zh')('live_unsaved'))
  const after = await ended(t, { recordingFailed: true })
  assert.equal(long(byId(after, 'live-unsaved')), translator('zh')('live_unsaved'))
})

test('no room to begin: said in words, with how much to free', async (t) => {
  const x = await setUp(t)
  x.session.start({ consent: true, language: 'zh', fresh: true })
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.fake.waitingToStart(), 'the start question')
  x.fake.refuse('failed', 'disk_full')
  await until(() => x.session.state().phase === 'failed', 'failed')
  assert.equal(x.session.state().code, 'disk_full')
  const page = await drawn(t, { phase: 'failed', code: 'disk_full' })
  assert.equal(long(byId(page, 'live-problem')), '磁盘空间不够，会议没能开始。请腾出磁盘空间，至少要有 500 MB 可用，重试。')
  for (const language of ['en', 'ja']) {
    assert.match(long(byId(await drawn(t, { phase: 'failed', code: 'disk_full' }, language), 'live-problem')), /500 MB/)
  }
})

test('a recording still held in memory is passed on, and the meeting looked at until it is written', async (t) => {
  const x = await setUp(t)
  await toMeeting(x)
  const id = x.meeting().id
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  assert.deepEqual([x.meeting().recordingHeld, x.meeting().recordingFromCopy], [false, false])
  // Full only when the meeting ends: nothing stopped, so there is no time to go by.
  const y = await setUp(t)
  await toMeeting(y)
  y.fake.set({ saved: 'none', stoppedAt: null, held: true, recordingFailed: true })
  const meetingId = y.meeting().id
  y.fake.end()
  await until(() => y.session.state().phase === 'ended' && y.meeting().recordingHeld, 'held')
  y.fake.set({ saved: 'part', stoppedAt: AT, held: false, fromCopy: true }, meetingId)
  await until(() => y.meeting().recordingSaved === 'part', 'written')
  assert.deepEqual([y.meeting().recordingHeld, y.meeting().recordingFromCopy], [false, true])
  assert.ok(id)
})
