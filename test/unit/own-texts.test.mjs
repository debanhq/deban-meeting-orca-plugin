// Somebody who installed only the plugin has no window of Deban's to quit: no sentence shown to them
// says to quit it and open it again. `_theirs` sentences are for those who had the app already.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STRINGS, translator } from '../../src/lib/i18n.js'
import { createRecord } from '../../src/record-view.js'
import { sent as real } from './sent.mjs'

const QUIT_AND_OPEN = [
  /quit\b[^.]*\b(open it( again)?|reopen)|reopen/i,
  /退出[^。；]*?(再|重新)(打开|开启|启动)/,
  /(終了|閉じ)[^。]*?(開き直|もう一度開|再度開)/
]
const saysSo = (text) => QUIT_AND_OPEN.some((shape) => shape.test(text))
const LANGUAGES = ['zh', 'ja', 'en']

test('no sentence but the ones for an app that was there says to quit it and open it again', () => {
  for (const language of LANGUAGES) {
    const wrong = Object.entries(STRINGS[language])
      // The one case where quitting it is right: the person opened the fetched copy themselves, and
      // it is not replaced while their window has it.
      .filter(([key, value]) => !key.endsWith('_theirs') && !['live_note_updateOpened', 'sh_i_quit'].includes(key) && saysSo(String(value)))
      .map(([key]) => key)
    assert.deepEqual(wrong, [], language)
    // The check sees such a sentence where there is one.
    for (const key of ['sound_computer_deaf_theirs', 'sound_computer_denied_theirs', 'live_fail_already_connected_theirs']) {
      assert.ok(saysSo(String(STRINGS[language][key])), `${language} ${key}`)
    }
  }
})

test('every sentence for an app that was there has another for the recorder the plugin fetched', () => {
  for (const language of LANGUAGES) {
    for (const key of Object.keys(STRINGS[language]).filter((each) => each.endsWith('_theirs'))) {
      assert.ok(key.slice(0, -'_theirs'.length) in STRINGS[language], `${language} ${key}`)
    }
  }
})

test('the button a sentence names is the one on the panel', () => {
  for (const language of LANGUAGES) {
    const t = translator(language)
    for (const key of ['sound_computer_deaf', 'sound_computer_denied', 'sound_computer_denied_alone']) {
      assert.ok(t(key).includes(`${language === 'ja' ? '「' : '“'}${t('new_restart')}${language === 'ja' ? '」' : '”'}`), `${language} ${key}`)
    }
  }
})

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
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// By the clock: a busy machine comes to the page's turns late.
async function until(check, what) {
  const from = Date.now()
  while (!check()) {
    if (Date.now() - from > 20_000) assert.fail(`never: ${what}`)
    await pause(10)
  }
}

const base = { id: 'a'.repeat(32), total: 0, title: 'W', missing: [], todos: [] }
const meeting = { phase: 'meeting', meeting: { ...base, state: 'recording' } }
const ended = (more) => ({ phase: 'ended', meeting: { ...base, state: 'final', complete: true, ...more } })

async function shown(t, answers) {
  let asked = false
  globalThis.window = {
    orca: {
      plugin: {
        request: async (name) =>
          name === 'record.state' ? { ok: true, rev: 0, from: 0, lines: [], ...real(answers.state) }
            : name === 'record.level' ? ((asked = true), answers.level ?? { ok: false })
              : { ok: true, workspaces: [], meetings: [] }
      }
    }
  }
  const page = createRecord({ h, t: translator('zh'), language: () => 'zh', render: () => {}, leave: () => {}, address: '', handOff: () => {} })
  t.after(() => page.close())
  page.open()
  // With a sound answer to give, the page has to have asked for it: it does so only at its next turn.
  if (answers.level) await until(() => asked, 'asked about the sound')
  await pause(20)
  return page
}

const NOTICES = ['lid_closed', 'computer_waiting', 'computer_denied', 'computer_deaf', 'computer_stuck', 'computer_lost',
  'mic_missing', 'computer_silent', 'computer_still_silent', 'computer_maybe_silent', 'computer_unsure', 'mic_silent',
  'computer_not_heard', 'not_recognised', 'no_voice']
const sound = (notice, microphone = 'yes') => ({ ok: true, id: base.id, notice, computer: { heard: 'no' }, microphone: { heard: microphone } })

test('during a meeting, no notice tells the plugin’s own person to quit and open again', async (t) => {
  for (const notice of NOTICES) {
    for (const microphone of ['yes', 'no']) {
      const page = await shown(t, { state: { ...meeting, own: true }, level: sound(notice, microphone) })
      const text = words(page.page())
      assert.ok(!saysSo(text), `${notice}: ${text}`)
      page.close()
    }
  }
})

test('the other person is told their own way', async (t) => {
  const page = await shown(t, { state: { ...meeting, own: false }, level: sound('computer_deaf') })
  assert.ok(words(page.page()).includes(translator('zh')('sound_computer_deaf_theirs')))
})

test('no other state tells the plugin’s own person to quit and open again', async (t) => {
  const codes = Object.keys(STRINGS.zh).filter((key) => key.startsWith('live_fail_') && !key.endsWith('_theirs')).map((key) => key.slice(10))
  const problems = ['data_too_new', 'data_damaged', 'data_error', 'backup_space', 'backup_failed', 'model_download', 'model_load', 'unknown']
  const states = [
    ...codes.map((code) => ({ phase: 'failed', code })),
    ...problems.flatMap((problem) => ['startFailed', 'models'].map((phase) => ({ phase, problem }))),
    ...['windows', 'linux', 'intel', 'oldMac'].map((why) => ({ phase: 'unsupported', why })),
    ...['revoked', 'disconnected', 'disconnected_recording', 'gone', 'notStarted', 'ownMeeting'].map((note) => ({ phase: 'idle', note })),
    ...['running', 'busy', 'finishing', 'unsaved', 'app_open', 'disconnect', 'other'].map((actionFailed) => ({ phase: 'idle', actionFailed })),
    { phase: 'lost', code: 'noAnswer', meeting: { id: base.id, total: 0 } },
    ended({ recordingHeld: true }),
    ended({ linesUnsaved: true, computerSilent: true, missing: ['computer', 'microphone'] })
  ]
  for (const state of states) {
    const page = await shown(t, { state: { ...state, own: true } })
    const text = words(page.page())
    assert.ok(!saysSo(text), `${JSON.stringify(state)}: ${text}`)
    page.close()
  }
})

test('the restart button a notice promised is there after the meeting', async (t) => {
  const answers = { state: { ...meeting, own: true }, level: sound('computer_deaf') }
  const page = await shown(t, answers)
  answers.state = { ...ended(), own: true, rev: 1 }
  await until(() => find(page.page(), 'live-restart'), 'the restart button')
})
