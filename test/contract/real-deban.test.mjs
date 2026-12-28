// What the page is told, against the real Deban service: nothing here makes up a field. Written for
// the panel that records, reads and copies; tried against Deban 5739f6d.
//   DEBAN_REPO=<a Deban source tree with its .venv> node --test test/contract/real-deban.test.mjs
// The tree has to have what CONNECTOR-API.md section 14 lists, Traditional Chinese too (v105-104, c749f07).
// Skipped without DEBAN_REPO. The service runs over temporary folders on a free port, with no
// speech model and no sound; the Mac app's lines are written by the test down the same pipe, and
// what was heard, and what an AI made of it, is put into the service's database, as the service would.
// Nothing of the account is read or written: the plugin's own look for an AI connection is stood in
// for, and no window is opened. The Finder is never opened: the service's one way of showing a file
// only says which it was asked to show.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { translator } from '../../src/lib/i18n.js'
import { createRecord } from '../../src/record-view.js'
import { connected } from '../../worker/deban/client.mjs'
import { prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { recordHandlers } from '../../worker/index.mjs'

const REPO = process.env.DEBAN_REPO
const OWN = '/downloaded/Deban.app'
const START = `
import sys
import threading
from app.pipeline import pipeline
from app import connector as door, server
pipeline.boot = lambda: None
pipeline.ready = True
pipeline.asr.engine = object()
# Nothing is heard, and a meeting that ends still waits for this to have been through what there is.
threading.Thread(target=pipeline._asr_worker, daemon=True).start()
server.DESKTOP_NATIVE_AUDIO = True
# A meeting can be started: nothing is listened to.
server.desktop_capture = type('Silent', (), {'__getattr__': lambda self, name: lambda *a, **k: None})()
door.connector.port = int(sys.argv[1])
door.PAIR_DIR = sys.argv[2]
door.own_copy = lambda: True
door.show_in_finder = lambda path: (print('@shown ' + path.name, flush=True), True)[1]
import main
main.main()
`

// A pause that is over: its length where it began and ended within one minute, else the two times.
const PAUSED = /暂停 (\d+ 秒|\d\d:\d\d–\d\d:\d\d)/
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) if (await check()) return
  assert.fail(`never: ${what}`)
}
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
const listens = (port) =>
  new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1', () => (socket.destroy(), resolve(true)))
    socket.on('error', () => resolve(false))
  })

// The plugin's process over a real Deban service of its own, started when the plugin opens it.
async function real(t, env = {}, { aiSet = false } = {}) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'deban-contract-')))
  const pairs = join(work, 'pair')
  for (const folder of ['pair', 'data', 'home']) mkdirSync(join(work, folder), { mode: 0o700 })
  const [port, page] = [await freePort(), await freePort()]
  let service
  let said = ''
  const running = () => Boolean(service) && service.exitCode === null
  const cleared = []
  const tell = (line) => service.stdin.write(`${line}\n`)
  const open = async (_path, pairName) => {
    if (running()) return
    service = spawn(join(REPO, '.venv/bin/python'), ['-c', START, String(port), pairs], {
      cwd: REPO,
      env: {
        ...process.env, HOME: join(work, 'home'), XDG_DATA_HOME: '', MC_DATA_DIR: join(work, 'data'), MC_PORT: String(page),
        MC_PARENT_PIPE: '1', MC_OPEN_CODE_STDIN: '1', MC_SHELL_WINDOW: '1', MC_ORCA: '1', MC_ORCA_PAIR: pairName ?? '', HF_HUB_OFFLINE: '1', ...env
      },
      stdio: ['pipe', 'pipe', 'ignore']
    })
    const started = service
    service.stdout.on('data', (data) => {
      said += data
      // Told to leave, the Mac app closes the pipe, and the service goes.
      if (/@deban quit\b/.test(data)) started.stdin.end()
    })
    for (let i = 0; i < 3; i++) tell('0'.repeat(64))
    tell('sound microphone=notAsked computer=unknown')
  }
  const secrets = new Map()
  const stored = new Map()
  const host = {
    call: async (method, params) => {
      if (method === 'secrets.get') return { value: secrets.get(params.key) ?? null }
      if (method === 'secrets.set') return secrets.set(params.key, params.value), { ok: true }
      if (method === 'secrets.delete') return secrets.delete(params.key), { ok: true }
      if (method === 'storage.get') return { value: stored.get(params.key) ?? null }
      if (method === 'storage.set') return stored.set(params.key, structuredClone(params.value)), { ok: true }
      return { ok: true }
    }
  }
  const session = createSession(host, {
    installer: {
      path: OWN, offer: () => null, present: async () => true, running: async () => running(), processes: async () => [],
      openedByPerson: async () => 0, unwritten: async () => '', waiting: async () => false, sizes: async () => ({ app: 1 }),
      clear: async (what) => (cleared.push(what), { removedModels: false })
    },
    show: async () => {}, aiSet: async () => aiSet,
    port, machine: () => '', find: async () => ({ path: OWN, version: '1.0.5' }), open, isDeban: async () => true,
    listening: () => listens(port), prepare: () => prepareSecret(pairs), sleep: () => pause(100)
  })
  // As the page does: a yes goes with the language the page shows. '' is a page that shows none.
  const start = session.start
  session.start = (input) => start(input?.consent ? { ...input, meetingLanguage: input.meetingLanguage ?? session.state().meetingLanguage } : input)
  t.after(async () => {
    session.stop()
    if (running()) {
      service.stdin.end()
      // With a meeting going on it does not leave for being asked to.
      await Promise.race([new Promise((resolve) => service.once('exit', resolve)), pause(10_000).then(() => service.kill('SIGKILL'))])
    }
    rmSync(work, { recursive: true, force: true })
  })

  // The plugin's own way of asking the service, to read what it answers as it is.
  const ask = (path) => {
    const { id, key } = JSON.parse(secrets.get('deban-connection'))
    return connected({ port, id, key: Buffer.from(key, 'hex') })('GET', path)
  }
  const meetings = () => {
    const db = new DatabaseSync(join(work, 'data', 'database.sqlite'))
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM meetings').get()
    db.close()
    return n
  }
  return { work, session, host, tell, ask, said: () => said, stored, secrets, running, cleared, meetings }
}

test('connecting to the real Deban records nothing, and the page is told what it says of the sound', { skip: !REPO }, async (t) => {
  const { session, tell, said, meetings } = await real(t)
  // As the page's "look at earlier meetings": no yes is given with it.
  session.start({ language: 'zh', fresh: true })
  await until(() => session.state().connected === true && session.state().phase === 'idle', `connected, at ${JSON.stringify(session.state())}`)
  assert.equal(session.state().own, true)
  assert.equal(session.state().microphone, 'notAsked')
  assert.equal(meetings(), 0)
  await session.act('permission', { which: 'microphone' })
  await until(() => said().includes('@deban sound-ask-microphone'), 'the Mac app is told to ask')
  tell('sound microphone=granted computer=unknown')
  await until(() => session.state().microphone === 'granted', `granted, at ${session.state().microphone}`)
  assert.equal(session.state().phase, 'idle')
})

test('with the computer’s sound never asked about, the real Deban is set up first and no meeting begins', { skip: !REPO }, async (t) => {
  const { session, tell, said, meetings } = await real(t)
  session.start({ language: 'zh', fresh: true })
  await until(() => session.state().phase === 'idle' && session.state().connected, 'connected')
  tell('sound microphone=notAsked computer=notAsked')
  session.start({ language: 'zh', consent: true, fresh: true })
  await until(() => session.state().phase === 'setup', `setup, at ${JSON.stringify(session.state())}`)
  assert.equal(session.state().setup.permissions.computer, 'notAsked')
  await session.act('permission', { which: 'computer' })
  await until(() => said().includes('@deban sound-ask-computer'), 'the Mac app is told to ask')
  // While the question is up, "unknown" is not yet an answer: the app says what was chosen.
  await until(() => session.state().setup?.permissions.computer === 'asking', `asked, at ${JSON.stringify(session.state().setup)}`)
  tell('sound microphone=notAsked computer=granted')
  await until(() => session.state().setup?.ready === true, 'ready')
  // The yes pressed before there was anything to record with is not used, and that is said: the page
  // that is ready asks for it again.
  assert.equal(session.state().unstarted, true)
  assert.equal(meetings(), 0)
  session.start({ language: 'zh', consent: true, fresh: true })
  await until(() => session.state().phase === 'meeting', 'a meeting, on the second yes')
  assert.equal(meetings(), 1)
  await session.act('end')
  await until(() => session.state().phase === 'ended', 'ended')
})

test('no meeting begins without the yes, and one does with it', { skip: !REPO }, async (t) => {
  const { session, ask, meetings } = await real(t)
  session.start({ language: 'zh', fresh: true })
  await until(() => session.state().connected === true && session.state().phase === 'idle', 'connected')
  session.start({ language: 'zh', fresh: true })
  await pause(1500)
  assert.equal(session.state().phase, 'idle')
  assert.equal((await ask('/v1/status')).meeting, null)
  assert.equal(meetings(), 0)
  session.start({ language: 'zh', consent: true, fresh: true })
  await until(() => session.state().phase === 'meeting', `a meeting, at ${JSON.stringify(session.state())}`)
  assert.equal(meetings(), 1)
  await session.act('end')
  await until(() => session.state().phase === 'ended', 'ended')
})

// A meeting of the plugin's with the consent given, and what was heard put into the service's
// database: a line known to be the person's, one that may not be, and another voice's.
async function heard(t, env, language = 'zh', opts = {}) {
  const x = await real(t, env, opts)
  const { work, session } = x
  session.start({ language, fresh: true })
  await until(() => session.state().connected === true && session.state().phase === 'idle', `connected, at ${JSON.stringify(session.state())}`)
  // On the start page, where the consent is given.
  session.start({ language, consent: true, fresh: true })
  await until(() => session.state().phase === 'meeting', `a meeting, at ${JSON.stringify(session.state())}`)

  const db = new DatabaseSync(join(work, 'data', 'database.sqlite'))
  t.after(() => db.close())
  const row = db.prepare('SELECT id FROM meetings ORDER BY id DESC LIMIT 1').get()
  const put = db.prepare('INSERT INTO utterances(meeting_id, speaker_id, unsure, start_time, end_time, ts, text, lang) VALUES (?,?,?,?,?,?,?,?)')
  const say = (speaker, unsure, at, text) => Number(put.run(row.id, speaker, unsure, at, at + 1, Date.now() / 1000, text, 'zh').lastInsertRowid)
  say(-1, 0, 1, '这句认得出是我。')
  const doubtful = say(0, 1, 3, '周五之前把说明写好。')
  say(1, 0, 5, '好的。')
  await until(() => session.state().lines.length === 3, `three lines, at ${JSON.stringify(session.state().lines)}`)
  return { ...x, db, meeting: row.id, doubtful }
}

// What section 5 of CONNECTOR-API.md lists for a meeting and for a line. `computer_silent` has its
// own entry under the list, and `lang` is given where it is known (the same document, further down).
const MEETING = ['id', 'state', 'reason', 'complete', 'recording_failed', 'recording_saved', 'recording_stopped_at', 'recording_from_copy', 'recording_held',
  'recording_in_copy', 'recording_copy_partial', 'unsaved_lines', 'missing_audio', 'title', 'started_at', 'duration', 'line_count', 'lines', 'more', 'alerts',
  'summary', 'todos', 'decisions', 'computer_silent', 'pauses', 'saves_audio', 'has_audio']
const LINE = ['id', 'at', 'speaker', 'self', 'text', 'translation', 'lang']
const asListed = (answer) => {
  // `fault` is said by the copy that shows no window, when something is wrong (section 13).
  // `title_by`, who named the meeting, came with 1.0.6; the panel does not read it yet.
  assert.deepEqual(Object.keys(answer).filter((key) => key !== 'fault' && key !== 'title_by').sort(), [...MEETING].sort())
  for (const line of answer.lines) assert.deepEqual(Object.keys(line).sort(), [...LINE, ...(line.unsure === undefined ? [] : ['unsure'])].sort())
}

// A stand-in for the DOM, enough for the page: the captions are added to a list that is there.
const h = (tag, props = {}, ...children) => {
  const node = { tag, ...props, children: children.flat(Infinity) }
  node.append = (...more) => {
    node.children = node.children.filter((each) => typeof each !== 'object' || !more.includes(each))
    node.children.push(...more)
  }
  node.replaceChildren = (...more) => (node.children = more)
  return node
}
const find = (node, id) => {
  if (Array.isArray(node)) return node.map((each) => find(each, id)).find(Boolean)
  if (!node || typeof node !== 'object') return null
  return node.id === id ? node : find(node.children, id)
}
const words = (node) => {
  if (Array.isArray(node)) return node.map(words).join('')
  if (node === null || node === undefined || node === false) return ''
  return typeof node !== 'object' ? String(node) : words(node.children)
}
const chips = (node) => {
  if (Array.isArray(node)) return node.flatMap(chips)
  if (!node || typeof node !== 'object') return []
  return String(node.class ?? '').split(' ')[0] === 'spk' ? [[words(node), node.class]] : chips(node.children)
}

// The app speaks Japanese here and the page Chinese: told the page's language, the fetched copy gives
// every name in it.
/** The recording page over the real service, with what it copied. */
function drawn(t, x) {
  const api = recordHandlers(x.session, { host: x.host })
  globalThis.window = { orca: { plugin: { request: async (name, input) => (api[name] ? api[name](input ?? {}) : { ok: true, workspaces: [], meetings: [] }) } } }
  const copied = []
  const page = createRecord({ h, t: translator('zh'), language: () => 'zh', render: () => {}, leave: () => {}, address: '', enter: () => {}, copy: (text) => (copied.push(text), true), settle: 0 })
  t.after(() => page.close())
  return { page, at: (id) => find(page.page(), id), copied, api }
}

// The app speaks Japanese here and the page Chinese: told the page's language, the fetched copy gives
// every name in it.
test('after the meeting: the real Deban’s summary, decisions and to-dos, a line nobody is sure of, and what is copied', { skip: !REPO }, async (t) => {
  const x = await heard(t, { MC_UI_LANG: 'ja' })
  const { session, db, ask, meeting, doubtful } = x
  const uuid = session.state().meeting.id

  const going = await ask(`/v1/meeting/${uuid}`)
  asListed(going)
  assert.deepEqual(going.lines.map((line) => [line.self, line.unsure ?? null, line.speaker]),
    [[true, null, '我'], [false, true, '不确定是谁'], [false, null, '发言人1']])

  const { page, at, copied } = drawn(t, x)
  page.open()
  await until(() => chips(page.page()).length === 3, 'the captions')
  assert.deepEqual(chips(page.page()), [['我', 'spk me'], ['不确定是谁', 'spk unsure'], ['发言人1', 'spk c0']])

  await session.act('end')
  await until(() => session.state().phase === 'ended', `ended, at ${session.state().phase}`)
  // As the service keeps them, each with the line it rests on.
  db.prepare('UPDATE meetings SET summary=?, decisions=?, todos=? WHERE id=?').run(
    JSON.stringify([{ text: '总结的一句', uid: doubtful }]), JSON.stringify([{ text: '决定的一句', uid: doubtful }]),
    JSON.stringify([{ text: '写好说明', uid: doubtful }, { text: '发给大家', uid: null }]), meeting)
  session.review(uuid)
  await until(() => at('todo-check-0'), `the to-do, at ${JSON.stringify(session.state())}`)
  const over = await ask(`/v1/meeting/${uuid}`)
  asListed(over)
  assert.deepEqual([over.state, over.complete], ['final', true])
  // Numbered among the other side's voices, a line that is nobody's takes no number.
  assert.deepEqual(over.lines.map((line) => line.speaker), ['我', '不确定是谁', '发言人1'])
  assert.match(words(at('summary')), /总结的一句/)
  assert.match(words(at('decisions')), /决定的一句/)
  assert.match(words(at('todo-0')), /写好说明.*周五之前把说明写好。/)
  assert.deepEqual(chips(at('todo-0')), [['不确定是谁', 'spk unsure']])
  // A to-do with no line behind it says so.
  assert.doesNotMatch(words(at('todo-1')), /周五之前/)

  at('copy-all').onclick()
  for (const part of ['总结的一句', '决定的一句', '写好说明', '发给大家', '这句认得出是我。', '周五之前把说明写好。', '好的。']) assert.ok(copied[0].includes(part), `${part} in ${copied[0]}`)
  assert.ok(copied[0].includes('不确定是谁'))
  assert.doesNotMatch(copied[0], /話者不明|不确定是谁[:：] *这句认得出/)

  at('todo-check-0').onchange({ target: { checked: true } })
  at('copy-all').onclick()
  assert.ok(copied[1].includes('写好说明'), copied[1])
  for (const part of ['总结的一句', '决定的一句', '发给大家', '好的。']) assert.ok(!copied[1].includes(part), `${part} is not ticked: ${copied[1]}`)
})

test('a meeting the AI made nothing of: said only where an AI is set up', { skip: !REPO }, async (t) => {
  for (const aiSet of [true, false]) {
    await t.test(aiSet ? 'set up' : 'not set up', async (one) => {
      const x = await heard(one, {}, 'zh', { aiSet })
      const { page, at } = drawn(one, x)
      const uuid = x.session.state().meeting.id
      await x.session.act('end')
      await until(() => x.session.state().phase === 'ended', 'ended')
      page.open()
      x.session.review(uuid)
      await until(() => at('script'), `the transcript, at ${JSON.stringify(x.session.state())}`)
      assert.equal(Boolean(at('after-none')), aiSet)
      assert.ok(!at('summary') && !at('decisions') && !at('todos'))
    })
  }
})

test('who said it is named by the real Deban in the language of the panel, also after it changes', { skip: !REPO }, async (t) => {
  for (const [language, me, word] of [['zh', '我', '不确定是谁'], ['zh-Hant', '我', '不確定是誰'], ['ja', '自分', '話者不明'], ['en', 'Me', 'Speaker unsure']]) {
    await t.test(language, async (one) => {
      const { session, ask } = await heard(one, { MC_UI_LANG: 'zh-Hant' }, language)
      const [mine, line] = (await ask(`/v1/meeting/${session.state().meeting.id}`)).lines
      assert.equal(mine.speaker, me)
      assert.deepEqual([line.self, line.unsure, line.speaker], [false, true, word])
    })
  }
  await t.test('changed', async (one) => {
    const { session, ask } = await heard(one, {}, 'zh')
    session.state({ language: 'ja' })
    await until(async () => (await ask(`/v1/meeting/${session.state().meeting.id}`)).lines[0].speaker === '自分', 'named in Japanese')
  })
})

test('the real Deban’s switch for saved sound, its pauses, its sound file and its earlier meetings', { skip: !REPO }, async (t) => {
  const x = await heard(t, {})
  const { session, ask, db, meeting, work, stored, said } = x
  const uuid = session.state().meeting.id
  const { page, at, copied, api } = drawn(t, x)
  page.open()
  await until(() => at('live-pause'), 'the meeting')

  // Fixed for this meeting when it began; the switch speaks of the next one.
  assert.equal(session.state().meeting.savesAudio, false)
  await session.act('saves_audio', { on: true })
  assert.equal(session.state().savesAudio, true)
  assert.equal((await ask('/v1/status')).saves_audio, true)
  assert.equal((await ask(`/v1/meeting/${uuid}`)).saves_audio, false)

  await at('live-pause').onclick()
  await until(() => session.state().meeting.state === 'paused', 'paused')
  await until(() => at('live-lines') && /暂停 \d\d:\d\d/.test(words(at('live-lines'))), 'the pause on the page')
  await until(() => at('live-resume'), 'the way on')
  await at('live-resume').onclick()
  await until(() => session.state().meeting.state === 'recording', 'on again')
  await until(() => PAUSED.test(words(at('live-lines'))), 'its end')
  const [pause_] = (await ask(`/v1/meeting/${uuid}`)).pauses
  assert.deepEqual(Object.keys(pause_).sort(), ['at', 'from', 'to'])
  assert.ok(pause_.to >= pause_.from)

  await at('live-end').onclick()
  await until(() => session.state().phase === 'ended', `ended, at ${session.state().phase}`)
  // No file: nothing to show, and asking says so without opening anything.
  assert.equal(session.state().meeting.hasAudio, false)
  await until(() => at('copy-all'), 'the ended page')
  assert.ok(!at('live-reveal'))
  await assert.rejects(() => session.act('reveal'), (error) => error.code === 'no_audio')
  assert.doesNotMatch(said(), /@shown/)
  // What is copied has the pause in it, between the lines.
  at('copy-all').onclick()
  assert.match(copied[0], PAUSED)
  mkdirSync(join(work, 'data', 'audio'), { recursive: true })
  const sound = join(work, 'data', 'audio', 'contract.wav')
  writeFileSync(sound, 'not really sound')
  db.prepare('UPDATE meetings SET audio_path=? WHERE id=?').run(sound, meeting)
  session.review(uuid)
  await until(() => at('live-reveal'), `the way to the file, at ${JSON.stringify(session.state().meeting)}`)
  await at('live-reveal').onclick()
  await until(() => said().includes('@shown contract.wav'), 'asked of Deban')

  // As after the plugin was removed and installed again: its own list is gone.
  stored.delete('meetings')
  const listed = await api['record.meetings']({})
  assert.equal(listed.complete, true)
  assert.deepEqual(listed.meetings.map((entry) => entry.id), [uuid])
  assert.equal(listed.meetings[0].lineCount, 3)
  assert.ok(listed.meetings[0].title && listed.meetings[0].startedAt)

  // What the page showed when the yes was pressed is made so first: Deban has it on, the page said off.
  assert.equal((await ask('/v1/status')).saves_audio, true)
  session.start({ language: 'zh', consent: true, saves: false, fresh: true })
  await until(() => session.state().phase === 'meeting', `the next meeting, at ${JSON.stringify(session.state())}`)
  assert.equal((await ask('/v1/status')).saves_audio, false)
  assert.equal((await ask(`/v1/meeting/${session.state().meeting.id}`)).saves_audio, false)
  await session.act('end')
  await until(() => session.state().phase === 'ended', 'ended again')
})

test('disconnecting ends the key in the real Deban, and connecting again asks in its window', { skip: !REPO }, async (t) => {
  const { session, ask, secrets } = await real(t)
  session.start({ language: 'zh', fresh: true })
  await until(() => session.state().connected === true && session.state().phase === 'idle', 'connected')
  const kept = secrets.get('deban-connection')
  await session.act('disconnect')
  assert.deepEqual([session.state().phase, session.state().note, session.state().connected], ['idle', 'disconnected', false])
  assert.equal(secrets.get('deban-connection'), undefined)
  secrets.set('deban-connection', kept)
  await assert.rejects(() => ask('/v1/status'), (error) => error.code === 'not_authorised')
  secrets.delete('deban-connection')
  session.start({ language: 'zh', fresh: true })
  await until(() => session.state().phase === 'pairing' && /^\d{4}$/.test(session.state().code), `asked in the window, at ${JSON.stringify(session.state())}`)
})

test('clearing the download: not during a meeting, asked first, and the real Deban is gone before anything is removed', { skip: !REPO }, async (t) => {
  const { session, running, cleared } = await real(t)
  session.start({ language: 'zh', fresh: true })
  await until(() => session.state().connected === true && session.state().phase === 'idle', 'connected')
  session.start({ language: 'zh', consent: true, fresh: true })
  await until(() => session.state().phase === 'meeting', 'a meeting')
  await assert.rejects(() => session.clear({ confirmed: true }), (error) => error.code === 'running')
  await session.act('end')
  await until(() => session.state().phase === 'ended', 'ended')
  let asked
  await until(async () => (asked = await session.clear({}).catch(() => null))?.confirm, 'what there is to remove')
  assert.deepEqual([asked.confirm.app, cleared.length, running()], [1, 0, true])
  await session.clear({ confirmed: true })
  assert.deepEqual([cleared.length, running(), session.state().phase, session.state().note], [1, false, 'idle', 'cleared'])
})

// Deban 1.0.6 and later: left out on an older tree, which does not say the word.
test('the real Deban takes the meeting’s language with the start, remembers it, and says it back', { skip: !REPO }, async (t) => {
  const { session, ask, meetings } = await real(t)
  session.start({ language: 'zh', fresh: true })
  await until(() => session.state().connected === true && session.state().phase === 'idle', 'connected')
  if (!(await ask('/v1/status')).features.includes('meeting_language')) return t.skip('this Deban takes no meeting language')
  assert.equal(typeof session.state().meetingLanguage, 'string')
  session.start({ language: 'zh', consent: true, fresh: true, meetingLanguage: 'ja' })
  await until(() => session.state().phase === 'meeting', `a meeting, at ${JSON.stringify(session.state())}`)
  assert.equal(meetings(), 1)
  assert.equal(session.state().meetingLanguage, 'ja')
  assert.equal((await ask('/v1/status')).meeting_language, 'ja')
  await session.act('end')
  await until(() => session.state().phase === 'ended', 'ended')
  // A yes that carries no language starts nothing; the page shows what was remembered, and that goes.
  session.start({ language: 'zh', consent: true, fresh: true, meetingLanguage: '' })
  await until(() => session.state().note === 'checkLanguage', 'the note')
  assert.equal(meetings(), 1)
  assert.equal(session.state().meetingLanguage, 'ja')
  session.start({ language: 'zh', consent: true, fresh: true, meetingLanguage: session.state().meetingLanguage })
  await until(() => session.state().phase === 'meeting', 'a second meeting')
  assert.equal((await ask('/v1/status')).meeting_language, 'ja')
  await session.act('end')
  await until(() => session.state().phase === 'ended', 'ended again')
})
