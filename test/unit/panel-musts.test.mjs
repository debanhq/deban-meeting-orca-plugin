// Five things the page of the one plugin must do before it can be released. The plugin's process is
// stood in for: what it says is given, what the panel sends it is kept.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STRINGS, translator } from '../../src/lib/i18n.js'
import { createRecord } from '../../src/record-view.js'
import { sent as real } from './sent.mjs'

// A stand-in for the DOM, enough for the page.
const h = (tag, props = {}, ...children) => ({ tag, ...props, children: children.flat(), append() {}, replaceChildren() {} })
const words = (node) => {
  if (Array.isArray(node)) return node.map(words).join('')
  if (node === null || node === undefined || node === false) return ''
  if (typeof node !== 'object') return String(node)
  return node.children ? words(node.children) : (node.textContent ?? '')
}
const find = (node, id) => {
  if (Array.isArray(node)) return node.map((each) => find(each, id)).find(Boolean)
  if (!node || typeof node !== 'object') return null
  return node.id === id ? node : find(node.children, id)
}
const pause = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))

const base = { id: 'a'.repeat(32), total: 0, title: 'W', missing: [], todos: [] }
const t = translator('zh')

async function shown(context, state) {
  const sent = []
  const answers = { state }
  globalThis.window = {
    orca: {
      plugin: {
        request: async (name, input) => {
          sent.push([name, input])
          if (['record.state', 'record.start', 'record.act'].includes(name)) return { ok: true, rev: 0, from: 0, lines: [], own: true, ...real(answers.state) }
          return { ok: true, workspaces: [], meetings: [] }
        }
      }
    }
  }
  const page = createRecord({ h, t, language: () => 'zh', render: () => {}, leave: () => {}, address: '', handOff: () => {}, settle: 0 })
  context.after(() => page.close())
  page.open()
  await pause()
  const press = async (id) => {
    const button = find(page.page(), id)
    assert.ok(button, `no ${id} in: ${words(page.page())}`)
    await button.onclick()
    await pause()
  }
  return { sent, answers, press, text: () => words(page.page()), at: (id) => find(page.page(), id) }
}
const of = (x, name) => x.sent.filter(([at]) => at === name).map(([, input]) => input)

test('1. the start button sends the consent, and nothing else does', async (context) => {
  const x = await shown(context, { phase: 'idle' })
  assert.equal(words(x.at('live-consent')), t('consent_start'))
  await x.press('live-consent')
  assert.equal(of(x, 'record.start')[0].consent, true)
  for (const state of [{ phase: 'untrusted' }, { phase: 'failed', code: 'taken' }, { phase: 'noApp', least: '1.0.5' }]) {
    const other = await shown(context, state)
    await other.press('live-start')
    assert.ok(of(other, 'record.start').length === 1 && !('consent' in of(other, 'record.start')[0]), state.phase)
  }
})

test('2. a recording held in memory is called not written yet, never not saved', async (context) => {
  const lost = ['live_rec_none', 'live_rec_before_none', 'live_unsaved', 'live_unsaved_own'].map((key) => t(key))
  for (const phase of ['meeting', 'finishing', 'ended']) {
    for (const own of [true, false]) {
      const x = await shown(context, {
        phase, own,
        meeting: { ...base, state: phase === 'meeting' ? 'recording' : 'final', complete: true, recordingHeld: true, recordingSaved: 'none', recordingFailed: true, recordingStoppedAt: 1e9 }
      })
      const text = x.text()
      assert.ok(text.includes(t(own ? 'live_rec_held_own' : 'live_rec_held')), `${phase}: ${text}`)
      assert.ok(text.includes('不要关机'), phase)
      for (const sentence of lost) assert.ok(!text.includes(sentence), `${phase}: ${sentence}`)
    }
  }
})

test('3. each of the two permissions is asked for by its own button, the microphone also where it is unknown', async (context) => {
  const setup = (microphone, computer) => ({ phase: 'setup', setup: { ready: false, permissions: { microphone, computer }, models: { state: 'ready' } } })
  for (const [microphone, computer, button, which] of [
    ['notAsked', 'notAsked', 'allow-microphone', 'microphone'],
    ['notAsked', 'notAsked', 'allow-computer', 'computer'],
    ['unknown', 'unknown', 'allow-microphone', 'microphone']
  ]) {
    const x = await shown(context, setup(microphone, computer))
    await x.press(button)
    assert.deepEqual(of(x, 'record.act').map(({ action, which }) => [action, which]), [['permission', which]], `${microphone} ${computer}`)
  }
})

test('4. nobody with the fetched recorder is sent to its window to look, or to agree before each meeting', async (context) => {
  const SENT_THERE = [/(到|看)[^。]*窗口里(看|确认|查看)|窗口里确认/, /window[^.]*(confirm|to see)|(check|go to|see) the [^.]*window/i, /ウィンドウ(で|を)[^。]*(確認|ご覧)/]
  const meeting = (more) => ({ ...base, state: 'final', complete: true, ...more })
  const states = [
    { phase: 'idle' },
    { phase: 'waiting' },
    { phase: 'waiting', answerIn: 'panel' },
    { phase: 'ended', meeting: meeting({ recordingFailed: true }) },
    { phase: 'ended', meeting: meeting({ recordingFailed: true, recordingSaved: 'none' }) },
    { phase: 'ended', meeting: meeting({ linesUnsaved: true, computerSilent: true, missing: ['computer', 'microphone'] }) },
    { phase: 'meeting', meeting: meeting({ state: 'recording', recordingFailed: true }) }
  ]
  for (const state of states) {
    const x = await shown(context, state)
    for (const shape of SENT_THERE) assert.doesNotMatch(x.text(), shape, JSON.stringify(state))
    assert.equal(x.at('live-show'), undefined, JSON.stringify(state))
  }
  // The sentence from before the consent moved into the panel is gone.
  for (const language of ['zh', 'ja', 'en']) assert.ok(!('live_intro' in STRINGS[language]))
  // One who had the app is still told where to look.
  const other = await shown(context, { phase: 'ended', own: false, meeting: meeting({ recordingFailed: true }) })
  assert.ok(other.text().includes(t('live_unsaved')))
})

test('5. why it could not start is said by the reason given, with a way to try again', async (context) => {
  const REASONS = {
    data_too_new: 'new_reasonNewer', data_error: 'new_reasonOpen', backup_space: 'new_reasonBackupSpace',
    backup_failed: 'new_reasonBackup', model_load: 'live_models_load', unknown: 'new_reasonUnknown'
  }
  for (const phase of ['startFailed', 'models']) {
    for (const [problem, key] of Object.entries(REASONS)) {
      const x = await shown(context, { phase, problem, needBytes: 2e9 })
      assert.ok(x.text().includes(t(key, '2.0 GB')), `${phase} ${problem}: ${x.text()}`)
      await x.press('live-retry')
      assert.deepEqual(of(x, 'record.act').map(({ action }) => action), ['restart'], `${phase} ${problem}`)
    }
    // A model not whole is fetched again instead.
    const x = await shown(context, { phase, problem: 'model_download' })
    await x.press('live-models')
    assert.deepEqual(of(x, 'record.act').map(({ action }) => action), ['models'])
  }
  // Damaged data is not mended by trying again: the design gives the details to send, and no retry.
  const damaged = await shown(context, { phase: 'startFailed', problem: 'data_damaged' })
  assert.ok(damaged.text().includes(t('new_reasonDamaged')) && damaged.at('live-report-get') && !damaged.at('live-retry'))
  // Somebody's own app is not restarted: the waiting is given up and it is started as before.
  const theirs = await shown(context, { phase: 'startFailed', problem: 'unknown', own: false })
  await theirs.press('live-retry')
  assert.deepEqual([of(theirs, 'record.act').map(({ action }) => action), of(theirs, 'record.start').length], [['cancel'], 1])
})

test('still silent after two tries is not put down to a muted video, and says each person’s way on', () => {
  const MAY_BE_NOTHING = /可以不用管|ignore this|無視してかまいません/
  for (const language of ['zh', 'ja', 'en']) {
    const harmless = Object.entries(STRINGS[language]).filter(([, value]) => MAY_BE_NOTHING.test(String(value))).map(([key]) => key)
    assert.deepEqual(harmless, ['sound_computer_maybe'], language)
  }
  assert.ok(t('new_stillSilent').endsWith('已经打开的话，会后重新启动录音程序。'))
  assert.ok(t('new_stillSilent_theirs').endsWith('已经打开的话，会后退出 Deban Meeting 桌面版再打开。'))
})

test('start failed: every reason has the details to send, and all but damaged data a try again', async (context) => {
  for (const problem of ['data_too_new', 'data_damaged', 'data_error', 'backup_space', 'backup_failed', 'model_load', 'unknown']) {
    const x = await shown(context, { phase: 'startFailed', problem })
    assert.ok(x.at('live-report-get'), problem)
    assert.equal(Boolean(x.at('live-retry')), problem !== 'data_damaged', problem)
  }
})

test('a fault the Deban without a window names is said on the page, once', async (context) => {
  const running = (more) => ({ ...base, state: 'recording', ...more })
  for (const fault of ['mic', 'computer', 'room', 'still', 'held', 'lines', 'lost', 'cut', 'ended', 'away']) {
    const x = await shown(context, { phase: 'meeting', meeting: running(), fault })
    assert.ok(words(x.at('live-fault')).includes(t(`fault_${fault}`)), fault)
  }
  const home = await shown(context, { phase: 'idle', fault: 'start' })
  assert.ok(words(home.at('live-fault')).includes(t('fault_start')), words(home.at('live-fault')))
  for (const [fault, state] of [
    ['start', { phase: 'startFailed', problem: 'unknown' }],
    ['mic', { phase: 'meeting', meeting: running({ missing: ['microphone'] }) }],
    ['computer', { phase: 'meeting', meeting: running({ computerSilent: true }) }],
    ['room', { phase: 'meeting', meeting: running({ recordingStoppedAt: 1e9 }) }],
    ['held', { phase: 'meeting', meeting: running({ recordingHeld: true }) }],
    ['lines', { phase: 'meeting', meeting: running({ linesUnsaved: true }) }],
    ['lost', { phase: 'meeting', meeting: running({ recordingFailed: true }) }]
  ]) {
    const x = await shown(context, { ...state, fault })
    assert.equal(x.at('live-fault'), undefined, fault)
  }
  const odd = await shown(context, { phase: 'idle', fault: '<b>' })
  assert.equal(odd.at('live-fault'), undefined)
})

test('the microphone left unset does not keep a meeting from starting, and is said with its button', async (context) => {
  const setup = (microphone) => ({ ready: true, permissions: { microphone, computer: 'unknown' }, models: { state: 'ready' } })
  for (const state of [{ phase: 'setup', setup: setup('notAsked') }, { phase: 'idle', microphone: 'notAsked' }]) {
    const x = await shown(context, state)
    assert.ok(x.text().includes(t('new_micUnset')), x.text())
    assert.ok(x.at('live-consent') && !x.at('live-consent').disabled)
    await x.press('live-mic-allow')
    assert.deepEqual(of(x, 'record.act').map(({ action, which }) => [action, which]), [['permission', 'microphone']])
  }
  const denied = await shown(context, { phase: 'idle', microphone: 'denied' })
  await denied.press('live-mic-settings')
  assert.deepEqual(of(denied, 'record.act').map(({ action, which }) => [action, which]), [['settings', 'microphone']])
  const granted = await shown(context, { phase: 'idle', microphone: 'granted' })
  assert.equal(granted.at('live-mic'), undefined)
})

test('connected to another plugin: the restart is asked about before it is sent with a yes', async (context) => {
  const x = await shown(context, { phase: 'failed', code: 'already_connected' })
  await x.press('live-restart')
  assert.ok(x.at('restart-confirm') && of(x, 'record.act').length === 0)
  await x.press('restart-yes')
  assert.deepEqual(of(x, 'record.act').map(({ action, confirmed }) => [action, confirmed]), [['restart', true]])
})

test('a start that failed is said on the start page too, with its try again', async (context) => {
  const x = await shown(context, { phase: 'idle', problem: 'backup_failed', fault: 'start' })
  assert.ok(x.text().includes(t('new_reasonBackup')))
  assert.ok(x.at('live-consent') && x.at('live-report-get'))
  // Said once, and nothing to cancel.
  assert.equal(x.at('live-fault'), undefined)
  assert.equal(x.at('live-cancel'), undefined)
  await x.press('live-retry')
  assert.deepEqual(of(x, 'record.act').map(({ action }) => action), ['restart'])
})

test('“is the meeting still going?” is asked as it is, with where to answer it', async (context) => {
  const x = await shown(context, { phase: 'meeting', fault: 'still', meeting: { ...base, state: 'recording' } })
  const card = words(x.at('live-fault'))
  assert.ok(card.includes(t('sh_i_still')) && card.includes(t('live_waiting')), card)
  assert.ok(!card.includes(t('sh_h_other')), card)
  await x.press('live-still-open')
  assert.deepEqual(of(x, 'record.act').map(({ action }) => action), ['show'])
})

test('refused during a paused meeting: it cannot be deleted now, and the meeting is to be ended first', async (context) => {
  const x = await shown(context, { phase: 'meeting', actionFailed: 'busy', meeting: { ...base, state: 'paused' } })
  const card = words(x.at('live-problem'))
  assert.ok(card.includes(t('sh_h_delete')) && card.includes(t('sh_endFirst')), card)
  assert.ok(!card.includes(t('sh_h_running')), card)
})
