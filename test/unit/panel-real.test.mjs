// The panel drawn from what the plugin's real process says, with Deban stood in for: no state here
// is made up by the test. The microphone left unset, a recording still to be written, and the page
// loaded again during a meeting.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { translator } from '../../src/lib/i18n.js'
import { kindOf } from '../../src/lib/short.js'
import { createRecord } from '../../src/record-view.js'
import { createInstaller, MODEL_FILES, SPEECH_MODEL } from '../../worker/deban/install.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { createMeetings } from '../../worker/meetings.mjs'
import { recordHandlers } from '../../worker/index.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const t = translator('zh')
const OWN = '/downloaded/Deban.app'
const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))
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
// A stand-in for the DOM, enough for the page: the captions are added to a list that is there.
const h = (tag, props = {}, ...children) => {
  const node = { tag, ...props, children: children.flat(Infinity) }
  // As a page does it: a node already there is moved.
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

// The plugin's process and the page it answers. `waiting` is a Deban that waits for an earlier run
// to finish writing a recording, and has not opened its port for it.
// `settle` is how long a press that comes with a page is not taken for a yes: none, but where that is tested.
async function plugin(context, { own = true, waiting = false, installer = null, system = {}, settle = 0 } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'panel-mic-test-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const kept = new Map()
  const bar = { text: '' }
  const host = {
    call: async (method, params) => {
      if (method === 'secrets.get' || method === 'storage.get') return { value: kept.get(params.key) ?? null }
      if (method === 'secrets.set' || method === 'storage.set') return kept.set(params.key, structuredClone(params.value)), { ok: true }
      if (method === 'secrets.delete') return kept.delete(params.key), { ok: true }
      if (method === 'statusBar.update') return (bar.text = params.visible ? params.text : ''), { ok: true }
      throw new Error(`not stood in for: ${method}`)
    }
  }
  Object.assign(fake.state, {
    features: ['consent', 'disconnect', 'setup'],
    setup: { permissions: { microphone: 'notAsked', computer: 'unknown' }, names: ['A'] },
    microphone: 'notAsked'
  })
  const noted = createMeetings(host)
  // Nothing listens where the person only wants the downloads gone.
  if (waiting || installer) await fake.close()
  const session = createSession(host, {
    meetings: noted, aiSet: async () => false, port: fake.port, machine: () => '', tick: 20,
    find: async () => ({ path: own ? OWN : '/Applications/Deban.app', version: '1.0.5' }),
    installer: installer ?? { path: OWN, offer: () => null, present: async () => own, running: async () => false, waiting: async () => waiting },
    open: async () => {}, isDeban: async () => true,
    prepare: () => prepareSecret(folder),
    pair: (prepared, show, locale) => pairWith(prepared, { port: fake.port, show, locale, sleep: () => pause() }),
    sleep: () => pause(),
    ...system
  })
  const api = recordHandlers(session, { host, meetings: noted })
  globalThis.window = { orca: { plugin: { request: async (name, input) => (api[name] ? api[name](input) : { ok: true, workspaces: [], meetings: [] }) } } }
  const pages = []
  const handed = []
  const load = (enter) => {
    const page = createRecord({ h, t, language: () => 'zh', render: () => {}, leave: () => {}, address: '', copy: (text) => (handed.push(text), true), enter, settle })
    pages.push(page)
    return page
  }
  const page = load()
  context.after(async () => {
    for (const each of pages) each.close()
    session.stop()
    if (!waiting && !installer) await fake.close()
    rmSync(work, { recursive: true, force: true })
  })
  const at = (id) => find(page.page(), id)
  return { fake, session, page, load, at, handed, bar, kept }
}

async function inMeeting(context, own, system) {
  const x = await plugin(context, { own, system })
  const { fake, session, page, at } = x
  page.open()
  await until(() => at('live-consent'), 'the start page')
  await at('live-consent').onclick()
  await until(() => fake.asking(), 'the pairing question')
  fake.approve()
  await until(() => at('live-pause'), 'the meeting, started with the microphone not asked about')
  assert.equal(session.state().own, own)
  return x
}

for (const own of [true, false]) {
  const who = own ? 'the fetched recorder' : 'an app that was there'

  test(`recording with the microphone unset, ${who}: the button asks, waits, and leads to the settings if not given`, async (context) => {
    const x = await inMeeting(context, own)
    assert.ok(words(x.at('live-mic')).includes(t('new_micUnset')))
    assert.equal(words(x.at('live-mic-allow')), t('app_allow'))
    await x.at('live-mic-allow').onclick()
    await until(() => x.fake.state.posted.some(([path, body]) => path === '/v1/setup/permission' && body.which === 'microphone'), 'Deban asked')
    assert.equal(words(x.at('live-mic-waiting')), t('s_waitingAllow'))
    assert.ok(!x.at('live-mic-allow'))
    x.fake.state.setup = { ...x.fake.state.setup, permissions: { microphone: 'denied', computer: 'unknown' } }
    await until(() => x.at('live-mic-settings'), 'the way to the settings')
    assert.ok(!x.at('live-mic-waiting'))
    await x.at('live-mic-settings').onclick()
    await until(() => x.fake.state.posted.some(([path]) => path === '/v1/setup/settings'), 'the settings')
  })

  test(`recording with the microphone unset, ${who}: given, the sentence goes`, async (context) => {
    const x = await inMeeting(context, own)
    await x.at('live-mic-allow').onclick()
    x.fake.state.setup = { ...x.fake.state.setup, permissions: { microphone: 'granted', computer: 'unknown' } }
    await until(() => !x.at('live-mic'), 'the sentence taken away')
    assert.ok(x.at('live-pause'))
  })
}

test('the start page says it too, after a meeting and with nothing of the first-time setup', async (context) => {
  const x = await inMeeting(context, true)
  x.fake.end()
  // The page asks once a second: put away only once it has seen the end.
  await until(() => x.at('live-new'), 'the page of the ended meeting')
  x.page.putAway()
  await until(() => x.at('live-consent'), 'the start page')
  assert.ok(words(x.at('live-mic')).includes(t('new_micUnset')) && x.at('live-mic-allow'))
})

test('a recording still to be written: said so, tried again, and nothing that would end or clear it', async (context) => {
  const x = await plugin(context, { waiting: true })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.at('live-problem'), 'what went wrong')
  assert.equal(x.session.state().code, 'held')
  assert.ok(words(x.at('live-problem')).includes(t('fault_held')), words(x.page.page()))
  assert.ok(x.at('live-start'), 'try again')
  for (const id of ['live-restart', 'live-clear', 'live-download', 'live-show']) assert.ok(!x.at(id), id)
})

test('the page loaded again during a meeting goes back to it, once', async (context) => {
  const x = await inMeeting(context, true)
  x.page.close()
  let entered = 0
  const again = x.load(() => {
    entered += 1
    again.open()
  })
  again.watch()
  await until(() => find(again.page(), 'live-pause'), 'the recording page')
  assert.equal(entered, 1)
  // Sent home by the person: left there.
  again.watch()
  await pause(2500)
  assert.equal(entered, 1)
})

// The question before clearing, with the plugin's real installer on folders of its own.
for (const [who, why] of [['a Deban of the person’s own here', 'app'], ['Spotlight off', 'unknown'], ['the app used by the person', 'used'],
  ['models from before the download', 'before'], ['the plugin alone', '']]) {
  test(`clearing, ${who}: the box for the models ${why ? 'cannot be chosen, and why is said' : 'can be chosen'}`, async (context) => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), 'panel-clear-test-')))
    context.after(() => rmSync(work, { recursive: true, force: true }))
    const root = join(work, 'support')
    const models = join(work, 'models')
    mkdirSync(join(root, 'app', 'Deban.app'), { recursive: true })
    mkdirSync(join(models, SPEECH_MODEL), { recursive: true })
    for (const name of MODEL_FILES[SPEECH_MODEL]) writeFileSync(join(models, SPEECH_MODEL, name), 'x'.repeat(1_000_000))
    if (why !== 'before') writeFileSync(join(root, 'models-are-ours'), JSON.stringify({ models: [SPEECH_MODEL] }))
    if (why === 'used') writeFileSync(join(work, 'consent.json'), '{}')
    const installer = createInstaller({
      root, models, others: () => [],
      run: async (program, args) => {
        if (program !== '/usr/bin/mdfind' || why === 'unknown') return ''
        if (args[0].includes('com.apple.Safari')) return '/Applications/Safari.app\n'
        return why === 'app' ? '/Users/somebody/Deban.app\n' : ''
      }
    })
    const x = await plugin(context, { installer })
    await x.session.resume() // as when Orca starts the plugin: it sees what it downloaded
    // The home page: its menu has the way to clear, and the question stands among its notes.
    const onHome = (id) => find(x.page.home().notes, id)
    x.page.watch()
    await until(() => x.page.home().menu.some((each) => each.id === 'live-clear'), 'the way to clear')
    x.page.home().menu.find((each) => each.id === 'live-clear').run()
    await until(() => onHome('live-clear-confirm'), 'the question')
    // Where the models cannot go there is no box to tick.
    assert.equal(!onHome('live-clear-models'), Boolean(why))
    // Why, or what cannot be looked for where it can be ticked, is under “Details”.
    const long = words(onHome('live-clear-why-details'))
    if (why) assert.ok(long.includes(t(`live_clear_keeps_${why}`)), long)
    assert.equal(long.includes(t('live_clear_elsewhere')), !why, long)
    await onHome('live-clear-yes').onclick()
    await until(() => !existsSync(join(root, 'app')), 'the downloaded app gone')
    // The box was not ticked: nothing of the models went in any case.
    assert.ok(existsSync(join(models, SPEECH_MODEL, 'model.bin')))
  })
}

// The names beside the words, in the order the page has them: what each says and how it is drawn.
const chips = (node) => {
  if (Array.isArray(node)) return node.flatMap(chips)
  if (!node || typeof node !== 'object') return []
  return String(node.class ?? '').split(' ')[0] === 'spk' ? [[words(node), node.class]] : chips(node.children)
}

// As Deban sends it (CONNECTOR-API.md, section 5): a microphone line that may not be the person's
// own has `unsure`, is not `self`, and its `speaker` is a fixed word in the language Deban speaks,
// which for the fetched copy is the panel's. The panel gives no name of its own.
test('a line that is not sure to be the person’s own is said so, in the captions, the to-do and the record', async (context) => {
  const x = await inMeeting(context, true)
  x.fake.say('A', '这句是我说的。', { self: true })
  const doubtful = x.fake.say('不确定是谁', '周五之前把说明写好。', { unsure: true })
  x.fake.say('发言人1', '好的。')
  await until(() => chips(x.page.page()).length === 3, 'the captions')
  const [me, unsure, other] = chips(x.page.page())
  assert.deepEqual(me, ['A', 'spk me'])
  assert.deepEqual(unsure, ['不确定是谁', 'spk unsure'])
  // The first color of the others is not used up by it.
  assert.deepEqual(other, ['发言人1', 'spk c0'])

  x.fake.set({ todos: [{ text: '写好说明', uid: doubtful }] })
  x.fake.end()
  await until(() => x.at('todo-check-0'), 'the to-do')
  assert.deepEqual(chips(x.at('todo-0')), [['不确定是谁', 'spk unsure']])
  x.at('todo-check-0').onchange({ target: { checked: true } })
  await x.at('copy-all').onclick()
  const record = x.handed[0]
  assert.match(record, /周五之前把说明写好。/)
  assert.doesNotMatch(record, /(\[|\] )我/)
})

// The recorder the plugin fetched leaves about ten minutes after the panel was last used. Here that
// is two seconds: the plugin's next greeting stays unsaid, and nothing answers until the plugin opens
// it again. A meeting is over, and its page is up.
const REST = 2000
async function asleep(context) {
  const recorder = { gone: false, opened: 0 }
  const x = await inMeeting(context, true, {
    restAfter: REST,
    listening: async () => !recorder.gone,
    open: async () => {
      recorder.opened += 1
      await pause(recorder.slow ?? 0)
      recorder.gone = false
    }
  })
  x.fake.state.quittable = true
  x.fake.say('发言人1', '周五之前把说明写好。')
  await until(() => x.session.state().lines.length === 1, 'a line')
  x.fake.end()
  await until(() => x.session.state().phase === 'ended', 'ended')
  await x.session.beat()
  await until(() => x.at('live-new'), 'the page of the ended meeting')
  const rest = async () => {
    await pause(REST + 100)
    await x.session.beat()
    recorder.gone = true
  }
  // The first meeting in the list, under its day.
  const first = (node) => (String(node?.id).startsWith('recent-') ? node : node?.children?.map(first).find(Boolean))
  const row = () => first(x.page.home().recent)
  // Long enough for a start begun in passing to have replaced what is shown.
  const settled = () => pause(1500)
  const alarm = () => ['live-problem', 'live-fault'].filter((id) => x.at(id))
  return { ...x, recorder, rest, row, settled, alarm }
}

test('asleep: the home page keeps the titles it has shown, and says nothing is wrong', async (context) => {
  const x = await asleep(context)
  x.page.putAway()
  x.page.watch()
  await until(() => words(x.page.home().recent).includes('Weekly sync'), 'the title')
  await x.rest()
  x.page.watch()
  await x.settled()
  assert.ok(words(x.page.home().recent).includes('Weekly sync'), words(x.page.home().recent))
  assert.equal(words(x.page.home().notes), '')
  assert.equal(x.recorder.opened, 0)
})

test('asleep: an earlier meeting that is pressed is opened and stays', async (context) => {
  const x = await asleep(context)
  x.page.putAway()
  x.page.watch()
  await until(() => words(x.page.home().recent).includes('Weekly sync'), 'the title')
  await x.rest()
  const row = x.row()
  x.page.open()
  row.onclick()
  await until(() => words(x.page.page()).includes('周五之前把说明写好。') && x.recorder.opened === 1, 'the meeting and the recorder')
  await x.settled()
  assert.ok(words(x.page.page()).includes('周五之前把说明写好。'), words(x.page.page()))
  assert.deepEqual(x.alarm(), [])
  assert.equal(x.recorder.opened, 1)
})

test('asleep: back on the page of an ended meeting, it is still there, and the recorder is started behind it', async (context) => {
  const x = await asleep(context)
  await x.rest()
  x.page.open()
  await until(() => x.at('live-new') && words(x.page.page()).includes('周五之前把说明写好。') && x.recorder.opened === 1, 'the meeting and the recorder')
  await x.settled()
  assert.ok(x.at('live-new') && words(x.page.page()).includes('周五之前把说明写好。'), words(x.page.page()))
  assert.deepEqual(x.alarm(), [])
  assert.equal(x.recorder.opened, 1)
})

test('asleep: the start page after an ended meeting, and a start pressed at once is not lost', async (context) => {
  const x = await asleep(context)
  x.page.putAway()
  await x.rest()
  x.page.open()
  assert.ok(x.at('live-consent'), words(x.page.page()))
  await x.at('live-consent').onclick()
  await until(() => x.at('live-pause'), `the new meeting, at ${words(x.page.page())}`)
  await x.settled()
  assert.ok(x.at('live-pause'))
})

test('asleep: a start pressed at once from idle is not overtaken by the waking', async (context) => {
  const x = await asleep(context)
  x.session.start({ language: 'zh', fresh: true })
  await until(() => x.session.state().phase === 'idle', 'idle')
  await x.rest()
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.at('live-pause'), `the new meeting, at ${words(x.page.page())}`)
  await x.settled()
  assert.ok(x.at('live-pause'))
})

test('asleep: the start page from idle, started again with no word of a fault', async (context) => {
  const x = await asleep(context)
  x.session.start({ language: 'zh', fresh: true })
  await until(() => x.session.state().phase === 'idle', 'idle')
  await x.rest()
  x.page.open()
  const seen = new Set()
  // Watched for two seconds, and until the start page and the recorder are there.
  const there = () => x.at('live-consent') && x.recorder.opened === 1
  for (const from = Date.now(); Date.now() - from < 2000 || (!there() && Date.now() - from < PATIENCE); ) {
    for (const id of ['live-problem', 'live-fault']) if (x.at(id)) seen.add(`${id}: ${words(x.at(id))}`)
    await pause()
  }
  assert.deepEqual([...seen], [])
  assert.ok(x.at('live-consent'), words(x.page.page()))
  assert.equal(x.recorder.opened, 1)
})

// A first click that has to wait for the model, and what the panel does meanwhile. Orca keeps a panel
// behind another tab running, but no frame comes to it and it does not have the keyboard.
const sight = (context) => {
  let seen = true
  globalThis.requestAnimationFrame = (frame) => seen && setTimeout(frame, 1)
  globalThis.document = { hasFocus: () => seen, getElementById: () => null, get visibilityState() { return seen ? 'visible' : 'hidden' } }
  context.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.document
  })
  return { hide: () => (seen = false), show: () => (seen = true) }
}
async function waitingForModel(context, system) {
  const view = sight(context)
  const x = await plugin(context, { system })
  Object.assign(x.fake.state, {
    ready: false, models: { state: 'loading', done: 0, total: 9 },
    setup: { permissions: { microphone: 'granted', computer: 'granted' }, names: ['A'] }, microphone: 'granted'
  })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('live-cancel') && words(x.page.page()).includes(t('live_opening')), 'held')
  const read = () => Object.assign(x.fake.state, { ready: true, models: { state: 'ready', done: 9, total: 9 } })
  const asked = () => x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length
  return { ...x, view, read, asked }
}
const SAID = '还没开始录音，请再点一次。'

test('start pressed, the panel out of sight, the model read in six seconds later: the meeting starts', async (context) => {
  const x = await waitingForModel(context)
  x.view.hide()
  await pause(6000)
  x.read()
  await until(() => x.session.state().phase === 'meeting', 'the meeting')
  assert.ok(!x.at('live-unstarted'))
  assert.notEqual(x.bar.text, '⚠ 这次录音没开始')
})

test('past the limit with the panel out of sight: no meeting, and it is said until looked at', async (context) => {
  // Long enough for the panel to have drawn the waiting page first: it looks once a second.
  const x = await waitingForModel(context, { holdFor: 2500 })
  x.view.hide()
  await until(() => x.bar.text === '⚠ 这次录音没开始', 'the status bar')
  x.read()
  await pause(2500)
  assert.equal(x.asked(), 0)
  assert.equal(x.bar.text, '⚠ 这次录音没开始', 'nobody has looked')
  assert.ok(words(x.at('live-unstarted')).includes(SAID), words(x.page.page()))
  x.view.show()
  await until(() => x.bar.text === '', 'put away once looked at')
  assert.ok(x.at('live-unstarted'), 'the page still says it')
  await x.at('live-consent').onclick()
  await until(() => x.at('live-pause'), 'the meeting')
  assert.ok(!x.at('live-unstarted'))
})

test('the panel loaded again while a click waits: it is let go and said', async (context) => {
  const x = await waitingForModel(context)
  // Gone without a word, as a page that is loaded again.
  const { request } = window.orca.plugin
  window.orca.plugin.request = async () => new Promise(() => {})
  x.page.close()
  window.orca.plugin.request = request
  const again = x.load()
  x.view.hide()
  again.watch()
  await until(() => x.bar.text === '⚠ 这次录音没开始', 'the status bar')
  x.read()
  await pause(300)
  assert.equal(x.asked(), 0)
  // Said where there is a start to press, not on the list.
  assert.ok(!words(again.home().notes).includes(SAID), words(again.home().notes))
  again.open()
  await until(() => words(again.page()).includes(SAID), words(again.page()))
})

test('back to the list while a click waits: no meeting, said on the panel only', async (context) => {
  const x = await waitingForModel(context)
  x.page.watch()
  x.read()
  await pause(300)
  assert.equal(x.asked(), 0)
  assert.equal(x.bar.text, '')
  assert.ok(!words(x.page.home().notes).includes(SAID), words(x.page.home().notes))
  x.page.open()
  await until(() => words(x.page.page()).includes(SAID), words(x.page.page()))
  assert.ok(x.at('live-consent'), 'on the start page')
})

test('cancel while a click waits: no meeting, said on the panel only', async (context) => {
  const x = await waitingForModel(context)
  await x.at('live-cancel').onclick()
  await until(() => x.at('live-unstarted'), 'said')
  assert.ok(words(x.at('live-unstarted')).includes(SAID))
  x.read()
  await pause(300)
  assert.equal(x.asked(), 0)
  assert.equal(x.bar.text, '')
})

test('asleep: start pressed while the recorder is still coming back from opening the page: the meeting starts', async (context) => {
  const x = await asleep(context)
  x.session.start({ language: 'zh', fresh: true })
  await until(() => x.session.state().phase === 'idle', 'idle')
  await x.rest()
  x.recorder.slow = 800
  x.page.open()
  await until(() => x.recorder.opened === 1, 'opening behind the page')
  await x.at('live-consent').onclick()
  await until(() => x.at('live-pause'), `the new meeting, at ${words(x.page.page())}`)
  assert.ok(!x.at('live-unstarted'))
})

const UNSURE = '不确定有没有开始录音。请点开菜单栏里 Deban Meeting 的图标，看看写的是什么。'

// Pressed, and Deban takes the request and is not heard from again about it.
async function neverAnswered(context, when, system) {
  const x = await plugin(context, { system })
  Object.assign(x.fake.state, {
    setup: { permissions: { microphone: 'granted', computer: 'granted' }, names: ['A'] }, microphone: 'granted'
  })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  x.fake.state.cut = (method, path) => (path === '/v1/meeting/start' ? when : null)
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('live-doubt'), `the doubt, at ${words(x.page.page())}`)
  x.fake.state.cut = null
  const asked = () => x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length
  return { ...x, asked }
}

test('no answer to the request: the page says it is not clear, and never that it has not started', async (context) => {
  const x = await neverAnswered(context, 'after')
  assert.ok(words(x.at('live-doubt')).includes(UNSURE), words(x.page.page()))
  assert.ok(!x.at('live-unstarted'))
  assert.ok(!words(x.page.page()).includes('还没开始录音'))
  assert.equal(x.bar.text, '⚠ 不确定在不在录音')
  assert.ok(words(x.page.home().notes).includes(UNSURE), 'on the list too')
  await x.at('live-doubt-again').onclick()
  await until(() => x.at('live-pause'), `the meeting, at ${words(x.page.page())}`)
  assert.ok(!x.at('live-doubt') && !x.at('live-unstarted'))
  assert.match(x.bar.text, /^● /)
  assert.equal(x.asked(), 1)
})

test('no answer and no meeting to be found: reconnecting keeps the doubt, start pressed again settles it', async (context) => {
  const x = await neverAnswered(context, 'before', { startWithin: 50 })
  await pause(150)
  await x.at('live-doubt-again').onclick()
  await pause(1500)
  assert.ok(x.at('live-doubt'), words(x.page.page()))
  assert.ok(!x.at('live-unstarted'))
  assert.equal(x.bar.text, '⚠ 不确定在不在录音')
  await x.at('live-consent').onclick()
  await until(() => x.at('live-pause'), `the meeting, at ${words(x.page.page())}`)
  assert.ok(!x.at('live-doubt') && !x.at('live-unstarted'))
  assert.equal(x.asked(), 2)
  assert.equal(x.fake.meetings.size, 1)
})

test('no answer, and start pressed again: the meeting there is shown, no second one is asked for', async (context) => {
  const x = await neverAnswered(context, 'after')
  await x.at('live-consent').onclick()
  await until(() => x.at('live-pause'), `the meeting, at ${words(x.page.page())}`)
  assert.ok(!x.at('live-doubt') && !x.at('live-unstarted'))
  assert.equal(x.asked(), 1)
})

test('while the request is on its way there is no cancel to press', async (context) => {
  const x = await waitingForModel(context)
  assert.ok(x.at('live-cancel'), 'while the model is read there is')
  x.fake.state.slow = (method, path) => (path === '/v1/meeting/start' ? 2500 : 0)
  x.read()
  await until(() => x.asked() === 1, 'asked')
  // The page looks once a second: what it shows while the answer is out.
  await pause(1300)
  assert.ok(!x.at('live-cancel'), words(x.page.page()))
  await until(() => x.at('live-pause'), 'the meeting')
})


// A meeting with both sounds, and Deban's one sentence saying the computer's is being connected again.
async function lost(context, microphone = 'granted') {
  const x = await plugin(context)
  Object.assign(x.fake.state, {
    microphone, setup: { permissions: { microphone, computer: 'granted' }, names: ['A'] },
    // Deban 1.0.5 always answers, with nothing to say until there is something.
  })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('live-pause'), 'the meeting')
  x.fake.state.sound = {
    meeting: x.fake.state.current, notice: 'computer_lost', computer: { heard: 'no' },
    ...(microphone === 'granted' ? { microphone: { level: 0.2, heard: 'yes' } } : {})
  }
  await until(() => x.at('live-sound'), 'the sentence about the sound')
  return x
}

test('paused from the panel or from Deban: nothing is recorded, the microphone stays, and no word of recording', async (context) => {
  for (const from of ['panel', 'deban']) {
    const x = await lost(context)
    if (from === 'panel') await x.at('live-pause').onclick()
    else x.fake.pauseInDeban()
    await until(() => x.at('live-status')?.title === t('live_paused'), `paused, at ${words(x.page.page())}`)
    // “Only your microphone is being recorded” would say the opposite.
    assert.ok(!x.at('live-sound') && !x.at('live-silent'), words(x.page.page()))
    await until(() => x.bar.text.startsWith('❚❚ 已暂停'), x.bar.text)
    x.fake.set({ state: 'recording', reason: undefined })
    await until(() => x.at('live-status')?.title !== t('live_paused'), 'going on again')
    await until(() => x.at('live-sound'), 'the sentence about the sound again')
  }
})

test('paused in a meeting without the microphone: nothing is said of a microphone', async (context) => {
  const x = await lost(context, 'denied')
  x.fake.set({ missing: ['microphone'] })
  x.fake.pauseInDeban()
  await until(() => x.at('live-status')?.title === t('live_paused'), words(x.page.page()))
  assert.ok(!x.at('live-sound') && !x.at('live-silent'), words(x.page.page()))
})

test('paused, resumed and ended from Deban: the list page and the status bar follow within two seconds', async (context) => {
  const x = await inMeeting(context, true, {})
  x.page.watch()
  const card = () => words(x.page.home().label)
  const within = async (check, what) => {
    const from = Date.now()
    await until(check, `${what}: ${card()} / ${x.bar.text}`)
    assert.ok(Date.now() - from < 2000, `${what}: ${Date.now() - from} ms`)
  }
  await within(() => card().includes('录音中'), 'recording')
  x.fake.pauseInDeban()
  await within(() => card().includes('已暂停') && x.bar.text.startsWith('❚❚'), 'paused')
  x.fake.set({ state: 'recording', reason: undefined })
  await within(() => card().includes('录音中') && x.bar.text.startsWith('●'), 'resumed')
  x.fake.end({ state: 'finishing' })
  await within(() => !card().includes('录音中') && x.bar.text === '收尾中…', 'finishing')
})

test('Deban not answering: the page and the list say they cannot tell, not that it records', async (context) => {
  // Long enough for the page, which looks once a second, to be drawn between the doubt and the loss.
  const x = await plugin(context, { system: { lookTimeout: 1000, quietAfter: 500, sleep: (ms) => pause(Math.min(ms, 100)) } })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('live-pause'), 'the meeting')
  const stuck = (method, path) => method === 'GET' && path.startsWith('/v1/meeting/')
  x.fake.state.hang = stuck
  await until(() => x.at('live-quiet'), `the doubt, at ${words(x.page.page())}`)
  assert.ok(words(x.at('live-quiet')).includes('暂时连不上 Deban Meeting，不确定还在不在录音。'), words(x.at('live-quiet')))
  assert.ok(!words(x.page.page()).includes('录音中'), words(x.page.page()))
  assert.ok(!x.at('meter-computer') && !x.at('meter-microphone'))
  assert.equal(x.at('live-status').title, t('sh_e_maybe'))
  x.page.watch()
  const card = () => words(x.page.home().label)
  await until(() => card().includes('暂时连不上'), card())
  assert.ok(!card().includes('录音中'), card())
  assert.ok(!words(x.page.home().pill).includes('未在会议中'), words(x.page.home().pill))
  // And when it is out of reach altogether, the list still does not say there is no meeting.
  await until(() => x.session.state().phase === 'lost', 'out of reach')
  assert.equal(x.session.state().phase, 'lost')
  await pause(1200)
  assert.ok(card().includes('暂时连不上'), card())
  assert.ok(!words(x.page.home().pill).includes('未在会议中'), words(x.page.home().pill))
  x.fake.state.hang = null
  await until(() => card().includes('录音中'), `back: ${card()}`)
})

test('the list says, beside recording, what is not coming in, in the words of the recording page', async (context) => {
  const x = await inMeeting(context, true, {})
  const sound = (computer) => (x.fake.state.sound = {
    meeting: x.fake.state.current, notice: computer === 'no' ? 'computer_silent' : null,
    computer: { level: 0.2, heard: computer }, microphone: { level: 0.2, heard: 'yes' }
  })
  const card = () => words(x.page.home().label)
  sound('no')
  x.page.watch()
  await until(() => card().includes(t('sh_a_maybe')), card())
  assert.ok(card().includes('录音中'), card())
  assert.ok(!card().includes(t('sh_b_silent')), card())
  sound('yes')
  await until(() => !card().includes(t('sh_a_maybe')), 'the sentence gone')
  assert.ok(!card().includes(t('sh_a_maybe')), card())
})

test('the note about a yes not used is on the start page only: not on the list, not on an earlier meeting', async (context) => {
  const x = await waitingForModel(context)
  await x.at('live-cancel').onclick()
  await until(() => x.at('live-unstarted'), 'on the start page')
  x.page.watch()
  await pause(1200)
  assert.ok(!words(x.page.home().notes).includes(SAID), words(x.page.home().notes))
})

test('“start another meeting” goes straight to the start page, and the yes is still to be pressed', async (context) => {
  const x = await inMeeting(context, true, {})
  x.fake.end()
  await until(() => x.at('live-new'), 'the ended meeting')
  const asked = () => x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length
  const before = asked()
  x.at('live-new').onclick()
  assert.ok(x.at('live-consent'), words(x.page.page()))
  await pause(300)
  assert.equal(asked(), before, 'nothing is started without the yes')
})

test('delete shows at once that it is deleting, and cannot be pressed again', async (context) => {
  let release
  const held = new Promise((resolve) => (release = resolve))
  let removed = 0
  const installer = { path: OWN, offer: () => ({ bytes: 272e6 }), present: async () => true, running: async () => false, waiting: async () => false,
    sizes: async () => ({ appBytes: 944e6, modelBytes: 486e6, models: true }), clear: async () => (await held, (removed += 1), { removedModels: false }) }
  const x = await plugin(context, { system: { installer, listening: async () => false } })
  // As when Orca starts the plugin: what was downloaded is looked at.
  await x.session.resume()
  x.page.watch()
  await until(() => x.page.home().menu.some((each) => each.id === 'live-clear'), 'the menu')
  await x.page.home().menu.find((each) => each.id === 'live-clear').run()
  const at = (id) => find(x.page.home().notes, id)
  await until(() => at('live-clear-yes'), 'asked first')
  assert.ok(words(x.page.home().notes).includes(t('live_clear_confirm')), words(x.page.home().notes))
  at('live-clear-yes').onclick()
  await until(() => words(at('live-clear-yes')) === t('live_clearing'), words(x.page.home().notes))
  assert.equal(at('live-clear-yes').disabled, true)
  assert.ok(!at('live-clear-no'))
  release()
  await until(() => !at('live-clear-yes') && removed === 1, 'gone')
})

test('downloaded in full, it says it is checking and installing, with nothing to cancel', async (context) => {
  let finish
  const held = new Promise((resolve) => (finish = resolve))
  let there = false
  const installer = { path: OWN, offer: () => ({ version: '1.0.5', bytes: 272e6, modelBytes: 486e6, host: 'github.com' }), present: async () => there,
    running: async () => false, waiting: async () => false, download: async ({ progress }) => (progress(272e6, 272e6), await held, (there = true)) }
  const x = await plugin(context, { system: { installer, find: async () => (there ? { path: OWN, version: '1.0.5' } : null) } })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.at('live-offer'), words(x.page.page()))
  assert.ok(words(x.page.page()).includes(t('s_first', 758)), words(x.page.page()))
  x.session.download({ language: 'zh' })
  await until(() => words(x.page.page()).includes(t('s_preparing')), words(x.page.page()))
  assert.ok(!x.at('live-cancel'), words(x.page.page()))
  finish()
})

// What the recorder takes since 1.0.5 (CONNECTOR-API.md, section 14), each only where it says so.
const NEWER = ['consent', 'disconnect', 'setup', 'locale', 'saved_audio', 'past_meetings', 'pauses']
const posted = (fake, path) => fake.state.posted.filter(([at]) => at === path).map(([, body]) => body)

async function newer(context, { own = true, set = {} } = {}) {
  const x = await plugin(context, { own })
  Object.assign(x.fake.state, { features: NEWER, microphone: 'granted', ...set })
  const meeting = async () => {
    x.page.open()
    await until(() => x.at('live-consent'), 'the start page')
    await x.at('live-consent').onclick()
    await until(() => x.fake.asking() || x.at('live-pause'), 'the question or the meeting')
    if (x.fake.asking()) x.fake.approve()
    await until(() => x.at('live-pause'), 'the meeting')
  }
  return { ...x, meeting }
}

test('the fetched recorder is told the panel’s language; an app the person installed is not', async (context) => {
  const x = await newer(context)
  await x.meeting()
  assert.equal(x.fake.state.pairLocale, 'zh')
  assert.equal(x.fake.state.startLocale, 'zh')
  await until(() => x.fake.state.locales.includes('zh'), 'said after connecting')
  x.session.state({ language: 'ja' })
  await until(() => x.fake.state.locales.includes('ja'), 'said again when the panel changes')
  const said = x.fake.state.locales.length
  x.session.state({ language: 'ja' })
  await pause(60)
  assert.equal(x.fake.state.locales.length, said, 'and only when it changes')

  const theirs = await newer(context, { own: false })
  await theirs.meeting()
  theirs.session.state({ language: 'ja' })
  await pause(60)
  assert.equal(theirs.fake.state.pairLocale, null)
  assert.equal(theirs.fake.state.startLocale, null)
  assert.deepEqual(theirs.fake.state.locales, [])
})

test('the sound is kept or not by Deban’s own setting, changed only by the person’s press', async (context) => {
  const x = await newer(context)
  await x.meeting()
  x.fake.meetings.get(x.fake.state.current).savesAudio = false
  await until(() => x.at('live-pause'), 'the meeting')
  x.fake.end()
  await until(() => x.at('live-new'), 'the ended meeting')
  assert.ok(!x.at('live-reveal'))
  x.at('live-new').onclick()
  await until(() => x.at('start-saves'), 'the switch on the start page')
  assert.equal(x.at('start-saves').checked, false)
  assert.ok(posted(x.fake, '/v1/setup/saves_audio').every((body) => body.on === false), 'nothing but what the page showed')

  const written = posted(x.fake, '/v1/setup/saves_audio').length
  x.at('start-saves').onchange({ target: { checked: true } })
  await until(() => posted(x.fake, '/v1/setup/saves_audio').length > written, 'told')
  await until(() => x.at('start-saves')?.checked === true, 'on')
  assert.deepEqual(posted(x.fake, '/v1/setup/saves_audio').slice(written), [{ on: true }])

  x.fake.state.savesRefusal = 'not_saved'
  x.at('start-saves').onchange({ target: { checked: false } })
  await until(() => x.at('live-problem'), 'what was refused')
  assert.ok(words(x.at('live-problem')).includes(t('live_saves_notSaved')), words(x.at('live-problem')))
  assert.equal(x.at('start-saves').checked, true, 'as Deban still has it')
})

test('a saved sound file is shown by Deban in the Finder', async (context) => {
  const x = await newer(context, { set: { savesAudio: true } })
  await x.meeting()
  Object.assign(x.fake.meetings.get(x.fake.state.current), { savesAudio: true, hasAudio: true })
  const id = x.fake.state.current
  await until(() => x.at('live-pause'), 'the meeting')
  x.fake.end()
  await until(() => x.at('live-reveal'), 'the way to the file')
  assert.deepEqual(x.fake.state.revealed, [])
  await x.at('live-reveal').onclick()
  await until(() => x.fake.state.revealed.length, 'asked of Deban')
  assert.deepEqual(x.fake.state.revealed, [id])
  // Deleted in Deban since.
  x.fake.state.revealRefusal = 'no_audio'
  await x.at('live-reveal').onclick()
  await until(() => x.at('live-problem'), 'said')
  assert.ok(words(x.at('live-problem')).includes('找不到这场会议的声音文件。'), words(x.at('live-problem')))
})

test('a recorder that says nothing of saved sound gets no switch and no sentence about it', async (context) => {
  const x = await inMeeting(context, true)
  assert.ok(!x.at('live-saves-note'))
  x.fake.end()
  await until(() => x.at('live-new'), 'the ended meeting')
  assert.ok(!x.at('live-reveal'))
  x.at('live-new').onclick()
  await until(() => x.at('live-consent'), 'the start page')
  assert.ok(!x.at('start-saves'))
  assert.ok(!x.at('live-textonly'))
})

test('a pause stands between the lines, with its times, on the panel and in the file', async (context) => {
  const x = await newer(context)
  await x.meeting()
  const meeting = () => x.fake.meetings.get(x.fake.state.current)
  const texts = () => find(x.page.page(), 'live-lines').children.map((row) => (row.class.startsWith('cap pause') ? words(row) : words(row.children.at(-2) ?? row.children.at(-1))))
  const from = new Date(2026, 11, 28, 14, 2).getTime() / 1000
  const to = from + 600
  x.fake.say('A', '第一句', { at: 3 })
  await until(() => find(x.page.page(), 'live-lines'), 'the captions')
  Object.assign(meeting(), { state: 'paused', pauses: [{ at: 5, from, to: null }] })
  await until(() => find(x.page.page(), 'live-lines').children.length === 2, 'the pause')
  assert.equal(words(find(x.page.page(), 'live-lines').children[1]), '暂停 14:02')
  // Said before the pause, written during it.
  x.fake.say('A', '暂停前说的', { at: 4 })
  await until(() => find(x.page.page(), 'live-lines').children.length === 3, 'the late line')
  assert.equal(words(find(x.page.page(), 'live-lines').children[2]), '暂停 14:02')
  Object.assign(meeting(), { state: 'recording', pauses: [{ at: 5, from, to }] })
  await until(() => words(find(x.page.page(), 'live-lines').children.at(-1)) === '暂停 14:02–14:12', 'its end')
  x.fake.say('A', '接着说', { at: 8 })
  await until(() => find(x.page.page(), 'live-lines').children.length === 4, 'the line after')
  const rows = find(x.page.page(), 'live-lines').children.map(words)
  assert.match(rows[0], /第一句/)
  assert.match(rows[1], /暂停前说的/)
  assert.equal(rows[2], '暂停 14:02–14:12')
  assert.match(rows[3], /接着说/)

  x.fake.set({ todos: [] })
  x.fake.end()
  await until(() => x.at('copy-all'), 'the ended meeting')
  await x.at('copy-all').onclick()
  const record = x.handed[0]
  assert.match(record, /暂停前说的\n暂停 14:02–14:12\n\[00:00:08\]/)
})

test('after the plugin was removed, the meetings the fetched recorder kept are listed again', async (context) => {
  const older = { id: 'a'.repeat(32), title: '上周的例会', started_at: 1766900000, duration: 60, state: 'final', line_count: 7 }
  const x = await newer(context, { set: { past: { available: true, meetings: [older], more: false } } })
  await x.meeting()
  const mine = x.fake.state.current
  x.fake.end()
  await until(() => x.at('live-new'), 'the ended meeting')
  x.page.watch()
  await until(() => find(x.page.home().recent, `recent-${older.id}`), 'the older one')
  assert.match(words(find(x.page.home().recent, `recent-${older.id}`)), /上周的例会/)
  assert.equal(find(x.page.home().recent, 'recent').children.filter((row) => find(row, `recent-${mine}`)).length, 1, 'each once')
  assert.equal(x.page.home().empty, null)

  // It opens like any other, and is opened from the list, stays listed once.
  x.fake.meetings.set(older.id, {
    connection: [...x.fake.connections.keys()][0], state: 'final', title: older.title, startedAt: older.started_at,
    lines: [{ id: 901, at: 1, speaker: 'A', self: false, text: '上周说的话', translation: '' }], recordingFailed: false, missing: [], summary: [], todos: [], decisions: []
  })
  const opened = x.page.home().recent
  find(opened, `recent-${older.id}`).onclick()
  x.page.open()
  await until(() => x.at('copy-all') && /上周说的话/.test(words(x.page.page())), 'the older meeting')
})

test('the switch is there as soon as the recording page is, over the connection kept from before', async (context) => {
  const x = await newer(context, { set: { savesAudio: true } })
  await x.meeting()
  x.fake.end()
  await until(() => x.at('live-new'), 'the ended meeting')
  // Changed in Deban's own window meanwhile.
  x.fake.state.savesAudio = false
  const written = posted(x.fake, '/v1/setup/saves_audio').length
  x.at('live-new').onclick()
  x.page.open()
  await until(() => x.at('start-saves')?.checked === false, 'as it is now')
  assert.equal(posted(x.fake, '/v1/setup/saves_audio').length, written)
})

// The recorder the plugin fetched quits by itself after ten idle minutes: the usual state of things.
// `up.on` is whether it runs; the plugin's opening it starts it.
async function quiet(context, { own = true, set = {}, settle = 0 } = {}) {
  const up = { on: true, opened: 0 }
  const x = await plugin(context, { own, settle, system: { listening: async () => up.on, open: async () => ((up.on = true), (up.opened += 1)) } })
  Object.assign(x.fake.state, { features: NEWER, microphone: 'granted', ...set })
  const meeting = async () => {
    await x.at('live-consent').onclick()
    await until(() => x.fake.asking() || x.at('live-pause'), 'the question or the meeting')
    if (x.fake.asking()) x.fake.approve()
    await until(() => x.at('live-pause'), 'the meeting')
  }
  const startPage = async () => {
    if (x.at('live-new')) x.at('live-new').onclick()
    x.page.open()
    // The fetched copy has its switch from here; of an app the person installed, at least a sentence.
    await until(() => x.at('live-consent') && (!own || x.at('start-saves')), 'the start page')
  }
  const end = async () => {
    x.fake.end()
    await until(() => x.at('live-new'), 'the ended meeting')
  }
  // What Deban was asked about saving and starting, in order.
  const asked = () => x.fake.requests.filter((each) => /saves_audio|meeting\/start/.test(each))
  return { ...x, up, meeting, startPage, end, asked }
}

test('with nothing connected yet, the switch of the fetched copy is there, off', async (context) => {
  const x = await quiet(context)
  x.up.on = false
  await x.startPage()
  assert.equal(x.at('start-saves').checked, false)
  assert.equal(x.up.opened, 0, 'looking at the page starts nothing')
  // Deban's own value is on, as after an upgrade: the page said text only, so that is made so first.
  x.fake.state.savesAudio = true
  await x.meeting()
  assert.equal(x.fake.state.savesAudio, false)
  assert.deepEqual(x.asked(), ['POST /v1/setup/saves_audio', 'POST /v1/meeting/start'])
})

for (const [chosen, changed] of [[true, false], [false, true]]) {
  test(`chosen ${chosen ? 'to save' : 'not to save'} last time, changed in Deban meanwhile: what the page shows is done`, async (context) => {
    const x = await quiet(context, { set: { savesAudio: !chosen } })
    await x.startPage()
    await x.meeting()
    await x.end()
    await x.startPage()
    x.at('start-saves').onchange({ target: { checked: chosen } })
    await until(() => x.fake.state.savesAudio === chosen, 'told on the press of the switch')
    // Deban quits; its setting is changed before the plugin hears of it.
    x.up.on = false
    x.fake.state.savesAudio = changed
    await x.startPage()
    await until(() => x.at('start-saves'), 'the switch')
    await pause(80)
    assert.equal(x.at('start-saves').checked, chosen, 'the choice kept')
    const before = x.asked().length
    await x.meeting()
    assert.equal(x.fake.state.savesAudio, chosen)
    assert.deepEqual(x.asked().slice(before), ['POST /v1/setup/saves_audio', 'POST /v1/meeting/start'])
  })
}

test('the switch pressed while Deban is not running is kept, shown, and told before the meeting', async (context) => {
  const x = await quiet(context)
  x.up.on = false
  await x.startPage()
  x.at('start-saves').onchange({ target: { checked: true } })
  await until(() => x.kept.get('sound')?.on === true, 'kept')
  await until(() => x.at('start-saves'), 'the switch')
  await pause(80)
  assert.equal(x.at('start-saves').checked, true)
  assert.equal(x.up.opened, 0)
  assert.deepEqual(x.asked(), [])
  await x.meeting()
  assert.equal(x.fake.state.savesAudio, true)
  assert.deepEqual(x.asked(), ['POST /v1/setup/saves_audio', 'POST /v1/meeting/start'])
})

test('nothing is recorded where the choice cannot be written', async (context) => {
  const x = await quiet(context, { set: { savesAudio: true, savesRefusal: 'not_saved' } })
  x.up.on = false
  await x.startPage()
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('live-problem'), 'why not')
  assert.ok(words(x.at('live-problem')).includes(t('live_note_soundDisk')), words(x.at('live-problem')))
  assert.ok(x.at('live-unstarted'), 'and that nothing records')
  assert.equal(x.bar.text, '⚠ 这次录音没开始')
  assert.ok(!x.fake.requests.includes('POST /v1/meeting/start'))
})

test('nor where this Deban cannot be told; the next press goes by its own setting', async (context) => {
  // It saves sound, and cannot be told otherwise: the worst case of a choice not to.
  const x = await quiet(context, { set: { features: ['consent', 'disconnect', 'setup'], savesAudio: true } })
  x.up.on = false
  await x.startPage()
  assert.equal(x.at('start-saves').checked, false)
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('live-problem'), 'why not')
  assert.ok(words(x.at('live-problem')).includes(t('live_note_soundUnknown')), words(x.at('live-problem')))
  assert.match(words(x.at('live-problem')), /没有开始录音.*没有生效.*请先到那里看一下/)
  assert.ok(!x.at('live-unstarted'), 'not said twice')
  assert.equal(x.bar.text, '⚠ 这次录音没开始')
  assert.ok(!x.fake.requests.includes('POST /v1/meeting/start'))
  assert.ok(!x.at('start-saves'), 'the page no longer offers the choice')
  // Pressed again, it records by Deban's own setting, and nowhere is it said that only the text is kept.
  await x.meeting()
  assert.equal(x.fake.state.savesAudio, true)
  await x.end()
})

test('an app the person installed: nothing is guessed until it answers, then its own switch', async (context) => {
  const x = await quiet(context, { own: false, set: { savesAudio: true } })
  x.up.on = false
  await x.startPage()
  await pause(80)
  assert.ok(!x.at('start-saves'))
  await x.meeting()
  assert.ok(!x.fake.requests.includes('POST /v1/setup/saves_audio'), 'and nothing of it is changed')
  await x.end()
  await x.startPage()
  await until(() => x.at('start-saves')?.checked === true, 'the real switch')
  // Changed in its own window after the page was drawn: not overruled, and not recorded as shown.
  x.fake.state.savesAudio = false
  await x.at('start-saves').onchange({ target: { checked: true } })
  await until(() => x.fake.state.savesAudio === true, 'set by the press')
  x.fake.state.savesAudio = false
  const before = x.asked().length
  await x.at('live-consent').onclick()
  await until(() => x.at('live-problem'), 'said')
  assert.ok(words(x.at('live-problem')).includes(t('live_note_soundChanged')), words(x.at('live-problem')))
  assert.ok(!x.at('live-unstarted'), 'not said twice')
  assert.deepEqual(x.asked().slice(before), [])
  assert.equal(x.at('start-saves').checked, false)
  assert.equal(x.fake.state.savesAudio, false)
  await x.meeting()
})

test('a recording stopped part way is not said to be saved; how far it got is', async (context) => {
  const x = await quiet(context, { set: { savesAudio: true } })
  await x.startPage()
  await x.meeting()
  const meeting = x.fake.meetings.get(x.fake.state.current)
  Object.assign(meeting, { savesAudio: true, saved: null })
  await until(() => x.at('live-pause'), 'being saved')
  const at = new Date(2026, 11, 28, 14, 5).getTime() / 1000
  Object.assign(meeting, { stoppedAt: at })
  await until(() => x.at('live-off') && /14:05/.test(words(x.at('live-off'))), 'stopped')
  assert.ok(words(x.at('live-off')).includes(t('live_rec_stopped', '14:05')), words(x.at('live-off')))
  meeting.saved = 'part'
  await x.end()
  assert.match(words(x.page.page()), new RegExp(t('live_rec_part_at', '14:05')))
})

test('the earlier meetings are listed by a button that connects and records nothing', async (context) => {
  const older = { id: 'b'.repeat(32), title: '上周的例会', started_at: 1766900000, duration: 60, state: 'final', line_count: 7 }
  const x = await quiet(context, { set: { past: { available: true, meetings: [older], more: false } } })
  x.up.on = false
  x.page.watch()
  const home = () => x.page.home()
  await until(() => find(home().empty, 'live-link'), 'the button')
  assert.ok(!words(home().empty).includes('还没有会议记录'))
  assert.equal(words(find(home().empty, 'live-link')), t('live_link'))
  await pause(80)
  assert.equal(x.up.opened, 0, 'only when pressed')
  assert.equal(x.fake.asking(), null)

  find(home().empty, 'live-link').onclick()
  await until(() => x.fake.asking() && find(home().notes, 'live-digits'), 'the question, with its number on the list page')
  assert.equal(words(find(home().notes, 'live-digits')), x.fake.asking())
  x.fake.approve()
  await until(() => find(home().recent, `recent-${older.id}`), 'listed, still on the list page')
  assert.equal(home().empty, null)
  assert.equal(x.up.opened, 1)
  assert.deepEqual(x.asked(), [], 'nothing was asked to record, and no setting touched')
  assert.equal(x.fake.state.current, null)
})

test('a new question denied: the recording page is opened, which says so', async (context) => {
  let entered = 0
  const x = await quiet(context)
  x.up.on = false
  const page = x.load(() => (entered += 1))
  page.watch()
  await until(() => find(page.home().empty, 'live-link'), 'the button')
  find(page.home().empty, 'live-link').onclick()
  await until(() => x.fake.asking(), 'the question')
  x.fake.deny()
  await until(() => entered === 1, 'taken to where it is said')
  assert.deepEqual(x.asked(), [])
})

test('an empty list says there is nothing only once Deban was read and had none', async (context) => {
  const x = await quiet(context, { set: { past: { available: true, meetings: [], more: false } } })
  x.up.on = false
  x.page.watch()
  const home = () => x.page.home()
  assert.equal(home().empty, null, 'nothing is said before there is an answer')
  await until(() => find(home().empty, 'live-link'), 'not connected')
  find(home().empty, 'live-link').onclick()
  await until(() => x.fake.asking(), 'the question')
  x.fake.approve()
  await until(() => find(home().empty, 'live-none') && !find(home().empty, 'live-link'), 'read, and there are none')
})

test('an app the person installed lists no earlier meetings: none are offered, only the picture of none', async (context) => {
  const x = await quiet(context, { own: false })
  x.up.on = false
  x.page.watch()
  const home = () => x.page.home()
  await until(() => find(home().empty, 'live-none'), 'not connected')
  assert.ok(!find(home().empty, 'live-link'))
  assert.equal(x.up.opened, 0)
  // Connected for a meeting, and that one gone from the plugin's list: still none is offered.
  await x.startPage()
  await x.meeting()
  await x.end()
  x.kept.delete('meetings')
  x.page.watch()
  await until(() => find(home().empty, 'live-none'), 'connected, and they cannot be listed')
  assert.ok(!find(home().empty, 'live-link'))
})

test('with no recorder on the computer there is nothing to connect to, and no button for it', async (context) => {
  const x = await plugin(context, { system: { find: async () => null, listening: async () => false } })
  x.page.watch()
  await until(() => find(x.page.home().empty, 'live-none'), 'the picture')
  assert.ok(!find(x.page.home().empty, 'live-link'))
})

test('Traditional Chinese is sent to the recorder only where it says it takes it', async (context) => {
  for (const [features, said] of [[NEWER, 'zh'], [[...NEWER, 'locale_zh_hant'], 'zh-Hant']]) {
    const x = await newer(context, { set: { features } })
    x.session.state({ language: 'zh-Hant' })
    x.session.start({ language: 'zh-Hant', consent: true, saves: false, fresh: true })
    await until(() => x.fake.asking(), 'the pairing question')
    // Before Deban has said what it takes, the window that asks is in Simplified.
    assert.equal(x.fake.state.pairLocale, 'zh')
    x.fake.approve()
    await until(() => x.session.state().phase === 'meeting', 'the meeting')
    await until(() => x.fake.state.locales.at(-1) === said, `said as ${said}`)
    assert.equal(x.fake.state.startLocale, said)
  }
})

test('one start at a time: a second yes with the switch the other way, or from another panel, changes nothing', async (context) => {
  for (const second of [{ saves: false, load: 'a' }, { saves: true, load: 'b' }]) {
    const x = await quiet(context, { set: { savesAudio: false } })
    await x.startPage()
    await x.meeting()
    await x.end()
    const before = x.asked().length
    const writes = () => posted(x.fake, '/v1/setup/saves_audio').length
    const written = writes()
    let once = true
    x.fake.state.slow = (method, path) => (path === '/v1/setup/saves_audio' && once ? ((once = false), 300) : 0)
    x.session.start({ consent: true, fresh: true, saves: true, load: 'a' })
    await until(() => writes() > written || x.asked().length > before, 'Deban being told')
    x.session.start({ consent: true, fresh: true, ...second })
    assert.equal(x.session.state().savesAudio, true, 'what the first yes was pressed over')
    await until(() => x.session.state().phase === 'meeting', 'the meeting')
    assert.equal(x.fake.state.savesAudio, true)
    assert.deepEqual(x.asked().slice(before), ['POST /v1/setup/saves_audio', 'POST /v1/meeting/start'])
  }
})

test('a press that comes with the start page, or is the second of a double click, is not a yes: by every way there', async (context) => {
  const x = await quiet(context, { settle: 600, set: { savesAudio: false } })
  const yes = []
  const answer = window.orca.plugin.request
  window.orca.plugin.request = (name, input) => {
    if (name === 'record.start' && input?.consent) yes.push(input)
    return answer(name, input)
  }
  const ready = (at) => at('live-consent') && !at('live-consent').disabled
  /** The start page has just come: nothing pressed as it came, or twice, is taken. */
  const notTaken = async (way, at = x.at) => {
    await until(() => ready(at), way)
    const before = yes.length
    at('live-consent').onclick({ detail: 1 })
    at('live-consent').onclick()
    await pause(700)
    at('live-consent').onclick({ detail: 2 })
    await pause(60)
    assert.equal(yes.length, before, way)
  }
  // Pressed by itself, with the page long there: that is a yes.
  const press = async () => {
    const before = yes.length
    x.at('live-consent').onclick({ detail: 1 })
    await pause(30)
    assert.equal(yes.length, before + 1, 'taken')
  }
  const meeting = async () => {
    await press()
    await until(() => x.fake.asking() || x.at('live-pause'), 'the question or the meeting')
    if (x.fake.asking()) x.fake.approve()
    await until(() => x.at('live-pause'), 'the meeting')
  }

  x.page.open()
  await notTaken('from the list page')
  await meeting()
  await x.end()
  x.at('live-new').onclick()
  await notTaken('“start another”, from an ended meeting')

  // A start that fails, and the two ways back from it.
  x.fake.state.stopped = true
  await press()
  await until(() => x.at('live-new') && x.at('live-start'), 'the page of the failure')
  x.at('live-new').onclick()
  await notTaken('“start another”, from a failure')
  await press()
  await until(() => x.at('live-start'), 'failed again')
  x.fake.state.stopped = false
  await x.at('live-start').onclick()
  await notTaken('“try again”')

  // Cancelled while the model is read.
  Object.assign(x.fake.state, { ready: false, models: { state: 'loading', done: 0, total: 9 } })
  await press()
  await until(() => x.at('live-cancel') && x.at('live-consent'), 'being begun')
  Object.assign(x.fake.state, { ready: true, models: { state: 'ready', done: 9, total: 9 } })
  x.fake.state.ready = false
  await x.at('live-cancel').onclick()
  await notTaken('cancel')

  // The page left and come back to, and the panel loaded again.
  x.page.watch()
  x.page.open()
  await notTaken('back from the list')
  const again = x.load()
  again.open()
  await notTaken('loaded again', (id) => find(again.page(), id))
  again.close()

  // The first-use page, once there is nothing left to do on it.
  Object.assign(x.fake.state, { ready: true, models: { state: 'ready', done: 9, total: 9 }, setup: { permissions: { microphone: 'granted', computer: 'notAsked' }, names: ['A'] } })
  x.page.open()
  await until(() => ready(x.at), 'the start page')
  await pause(700)
  await press()
  await until(() => x.at('allow-computer'), 'the first-use page')
  x.fake.state.setup = { permissions: { microphone: 'granted', computer: 'granted' }, names: ['A'] }
  await notTaken('the first-use page')
})

test('the person’s own meeting going on in Deban: this start is said to have failed, not that nothing records', async (context) => {
  const x = await quiet(context)
  await x.startPage()
  await x.meeting()
  await x.end()
  await x.startPage()
  x.fake.busy = true
  await x.at('live-consent').onclick()
  await until(() => x.at('live-problem'), 'why')
  assert.ok(words(x.at('live-problem')).includes(t('live_fail_startNotNow')), words(x.at('live-problem')))
  assert.match(words(x.at('live-problem')), /这次没开始录音.*可能已经有一场会在进行/)
  assert.ok(x.at('live-show'), 'the way to look')
  await until(() => x.bar.text === '⚠ 这次录音没开始', 'the status bar')
  // Still on that page: it stays.
  await pause(100)
  assert.equal(x.bar.text, '⚠ 这次录音没开始')
  x.page.watch()
  await until(() => x.bar.text === '', 'gone with the page left')

  // And with the page left in place, the next start that succeeds takes it away.
  x.page.open()
  await until(() => x.at('live-new'), 'the failure still')
  x.at('live-new').onclick()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.bar.text === '⚠ 这次录音没开始', 'again')
  x.fake.busy = false
  await until(() => x.at('live-new'), 'the failure page')
  x.at('live-new').onclick()
  await until(() => x.at('live-consent'), 'the start page again')
  await x.meeting()
  await until(() => x.bar.text.includes('录音中'), 'recording')
})

// An unanswered request leaves the fetched recorder running with nothing connected to it.
test('clearing after a request nobody allowed says that the recorder is not reached, never that it records', async (context) => {
  let running = false
  const installer = { path: OWN, offer: () => null, present: async () => true, running: async () => running, waiting: async () => false,
    sizes: async () => assert.fail('asked further'), clear: async () => assert.fail('cleared') }
  const x = await plugin(context, { system: { installer, listening: async () => running } })
  await x.session.resume()
  running = true
  x.page.watch()
  await until(() => x.page.home().menu.some((each) => each.id === 'live-clear'), 'the menu')
  await x.page.home().menu.find((each) => each.id === 'live-clear').run()
  const said = () => words(find(x.page.home().notes, 'live-problem') ?? '')
  await until(() => said(), 'why not')
  assert.ok(said().includes(t('live_fail_noAnswer')), said())
  assert.ok(!said().includes(t('live_fail_running')), said())
})

test('a request that was not allowed is said on the home page too, with the way to try again', async (context) => {
  let entered = 0
  const x = await plugin(context)
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.deny()
  await until(() => x.session.state().phase === 'failed', 'denied')
  const home = x.load(() => (entered += 1))
  home.watch()
  const note = () => find(home.home().notes, 'live-home-allow')
  await until(() => note(), 'said at home')
  assert.ok(words(note()).includes(t('sh_e_allow')))
  await find(note(), 'live-home-retry').onclick()
  await until(() => x.fake.asking(), 'asked again')
  assert.equal(entered, 1)
})

test('“End” shows the meeting being finished at once, and goes back and says so where it did not end', async (context) => {
  const x = await inMeeting(context, true)
  x.fake.state.slow = (method, path) => (path.endsWith('/end') ? 400 : 0)
  x.fake.state.endRefusal = 'failed'
  const pressed = x.at('live-end').onclick()
  assert.ok(!x.at('live-end') && !x.at('live-pause'), words(x.page.page()))
  assert.ok(words(x.page.page()).includes(t('live_finishing')), words(x.page.page()))
  await pressed
  await until(() => x.at('live-end'), 'back')
  assert.ok(words(x.at('live-problem')).includes(t('live_act_failed')), words(x.page.page()))
  x.fake.state.endRefusal = ''
  const again = x.at('live-end').onclick()
  assert.ok(!x.at('live-end'))
  await again
  await until(() => x.at('live-new'), 'ended')
})

test('opened with no recorder and no meeting: straight to the download, with no way back to nothing', async (context) => {
  const installer = { path: OWN, offer: () => ({ version: '1.0.5', bytes: 272e6, modelBytes: 486e6, host: 'github.com' }), present: async () => false,
    running: async () => false, waiting: async () => false }
  const x = await plugin(context, { system: { installer, find: async () => null, listening: async () => false } })
  let entered = 0
  const page = x.load(() => {
    entered += 1
    page.open()
  })
  page.watch()
  await until(() => find(page.page(), 'live-get'), 'the download page')
  assert.equal(entered, 1)
  assert.ok(!find(page.page(), 'back'), words(page.page()))
  find(page.page(), 'live-sources').onclick()
  const sources = words(find(page.page(), 'live-source-list'))
  assert.ok(sources.includes('github.com') && sources.includes('huggingface.co'), sources)
  assert.equal(words(find(page.page(), 'live-start')), t('s_findAgain'))
})

test('the permission page names the app as the system’s box does, and writes nothing while the box is up', async (context) => {
  for (const [path, named] of [[OWN, 'Deban'], ['/Applications/Deban Meeting.app', '']]) {
    const x = await plugin(context, { system: { find: async () => ({ path, version: '1.0.5' }) } })
    x.fake.state.ready = false
    x.fake.state.setup = { permissions: { microphone: 'notAsked', computer: 'notAsked' }, names: [] }
    x.fake.state.models = { state: 'ready', done: 9, total: 9 }
    x.page.open()
    await until(() => x.at('live-consent'), 'the start page')
    await x.at('live-consent').onclick()
    await until(() => x.fake.asking(), 'the pairing question')
    x.fake.approve()
    await until(() => x.at('allow-computer'), words(x.page.page()))
    assert.equal(words(x.at('system-name') ?? ''), named ? t('new_systemName', named) : '')
    x.fake.state.setup = { permissions: { microphone: 'notAsked', computer: 'asking' }, names: [] }
    await until(() => x.at('asking-computer'), 'the box is up')
    assert.equal(words(x.at('asking-computer')), t('s_waitingAllow'))
  }
})

test('the computer’s sound refused at the first asking: the permission page stays, with the way to the settings', async (context) => {
  const x = await plugin(context)
  const setup = (computer) => ({ permissions: { microphone: 'granted', computer }, names: [] })
  Object.assign(x.fake.state, { setup: setup('notAsked'), microphone: 'granted' })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('allow-computer'), words(x.page.page()))
  x.fake.state.setup = setup('denied')
  await until(() => x.at('denied-computer'), words(x.page.page()))
  await pause(100)
  assert.ok(!x.at('live-consent'), 'not on to the page a meeting is begun on')
  assert.ok(words(x.at('denied-computer')).includes(t('sh_a_missing')))
  assert.equal(x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length, 0)
  const looks = () => posted(x.fake, '/v1/setup/permission').filter((body) => body.which === 'computer').length
  assert.equal(looks(), 0, 'nothing is tried before the settings are opened')
  await x.at('settings-computer').onclick()
  await until(() => looks() === 1, 'Deban made to look again')
  x.fake.state.setup = setup('granted')
  await until(() => x.at('live-consent'), 'on, once it is allowed')
  assert.equal(x.fake.requests.filter((each) => each === 'POST /v1/meeting/start').length, 0, 'and the yes is pressed anew')
})

test('clearing during a meeting says that it records, not that nothing was started', async (context) => {
  const x = await inMeeting(context, true)
  x.page.watch()
  await assert.rejects(x.session.clear(), { code: 'running' })
  const answer = await globalThis.window.orca.plugin.request('record.clear', {})
  assert.equal(answer.actionFailed, 'running')
  assert.equal(kindOf('live_fail_running').short, 'sh_h_running')
  assert.equal(kindOf('live_fail_busy').short, 'sh_h_delete')
})

test('where something may be recording, no short sentence says that nothing is', () => {
  for (const [language, may] of [['zh', '可能还在录'], ['zh-Hant', '可能還在錄'], ['ja', '録音中かも'], ['en', 'may still be recording']]) {
    const say = translator(language)
    for (const key of ['live_fail_startNotNow', 'live_note_ownMeeting']) assert.ok(say(kindOf(key).short).includes(may), `${language} ${say(kindOf(key).short)}`)
  }
  for (const key of ['sh_f_busy', 'sh_f_switch']) assert.doesNotMatch(translator('en')(key), /not recording/i)
})

test('a meeting with not a word in it says that no speech was heard, and not that there is no summary', async (context) => {
  const x = await plugin(context, { system: { aiSet: async () => true } })
  x.page.open()
  await until(() => x.at('live-consent'), 'the start page')
  await x.at('live-consent').onclick()
  await until(() => x.fake.asking(), 'the pairing question')
  x.fake.approve()
  await until(() => x.at('live-end'), 'the meeting')
  x.fake.end()
  await until(() => x.at('after-no-speech'), words(x.page.page()))
  assert.equal(words(x.at('after-no-speech')), t('s_noSpeech'))
  assert.ok(!x.at('after-none'))
})

test('clearing during a paused meeting is not refused as recording', async (context) => {
  const x = await inMeeting(context, true)
  await x.at('live-pause').onclick()
  await until(() => x.session.state().meeting?.state === 'paused', 'paused')
  await assert.rejects(x.session.clear(), { code: 'busy' })
})

test('a language picked on the page is not sent once the page shows none: the next yes records', async (context) => {
  const x = await plugin(context)
  const { fake, page, at, kept } = x
  // Kept from a Deban that took a language; the one there now does not.
  kept.set('language', { takes: true, language: 'ja' })
  page.open()
  await until(() => at('tongue-zh'), 'the three buttons, as last heard')
  at('tongue-zh').onclick()
  await at('live-consent').onclick()
  await until(() => fake.asking(), 'the pairing question')
  fake.approve()
  await until(() => at('start-language-app') && !at('tongue-zh') && at('live-consent'), 'no buttons, the line that opens the app')
  assert.ok(!fake.requests.includes('POST /v1/meeting/start'))
  await at('live-consent').onclick()
  await until(() => at('live-pause'), 'a meeting, on the next yes')
  assert.equal(fake.state.startLanguage, null)
})
