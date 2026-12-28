// A page drawn again gives the keyboard back to the button with the same id. So a button that does
// something with a consequence shares its id with no button that does anything else: Enter meant for
// "try again" must never start a recording, end one, or delete anything.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { translator } from '../../src/lib/i18n.js'
import { createRecord } from '../../src/record-view.js'
import { sent as real } from './sent.mjs'

const h = (tag, props = {}, ...children) => ({ tag, ...props, children: children.flat(Infinity), append() {}, replaceChildren() {} })
const buttons = (node, found = []) => {
  if (Array.isArray(node)) node.forEach((each) => buttons(each, found))
  else if (node && typeof node === 'object') {
    if (node.tag === 'button' && node.id && node.onclick) found.push(node)
    buttons(node.children, found)
  }
  return found
}
const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
const t = translator('zh')

const id = 'a'.repeat(32)
const meeting = (more) => ({ id, title: 'W', total: 0, missing: [], todos: [], state: 'final', complete: true, ...more })
const offer = { bytes: 1e8, modelBytes: 1e8, host: 'github.com' }
const STATES = [
  { phase: 'idle' },
  { phase: 'idle', leftover: { id, startedAt: 1 } },
  { phase: 'idle', note: 'revoked' },
  { phase: 'idle', problem: 'backup_failed' },
  { phase: 'noApp', least: '1.0.5', offer },
  { phase: 'oldApp', version: '1.0.4', least: '1.0.5', offer: null },
  { phase: 'untrusted' },
  ...['noAnswer', 'pairDenied', 'taken', 'turned_off', 'already_connected', 'offline'].map((code) => ({ phase: 'failed', code })),
  { phase: 'startFailed', problem: 'unknown' },
  { phase: 'startFailed' },
  { phase: 'models', problem: 'model_download' },
  { phase: 'models', problem: 'model_load' },
  { phase: 'lost', code: 'noAnswer', meeting: { id, total: 0 } },
  { phase: 'meeting', meeting: meeting({ state: 'recording' }) },
  { phase: 'meeting', meeting: meeting({ state: 'paused' }) },
  { phase: 'ended', meeting: meeting({ computerSilent: true }) },
  { phase: 'setup', setup: { ready: false, permissions: { microphone: 'notAsked', computer: 'notAsked' }, names: null, models: { state: 'waiting' } } }
].flatMap((state) => [{ ...state, own: true, connected: true, downloaded: true }, { ...state, own: false, connected: true }])

// What a press sends that cannot be taken back, or that records.
const weighs = (name, input) =>
  (name === 'record.start' && input.consent === true) || name === 'record.download' || (name === 'record.clear' && input.confirmed === true)
  || (name === 'record.act' && (['end', 'disconnect', 'models'].includes(input.action) || (input.action === 'restart' && input.confirmed === true)))
const READS = ['record.meetings', 'record.state', 'record.level']

async function open(state) {
  const sent = []
  globalThis.window = {
    orca: {
      plugin: {
        request: async (name, input) => {
          sent.push([name, input])
          if (name.startsWith('record.') && name !== 'record.meetings' && name !== 'record.level') return { ok: true, rev: 0, from: 0, lines: [], ...real(state) }
          return { ok: true, workspaces: [], meetings: [] }
        }
      }
    }
  }
  const page = createRecord({ h, t, language: () => 'zh', render: () => {}, leave: () => {}, address: '', handOff: () => {}, settle: 0 })
  page.open()
  await pause()
  return { page, sent, drawn: () => buttons([page.page(), page.home().notes, page.home().menu.map((item) => ({ tag: 'button', id: item.id, onclick: item.run }))]) }
}

test('no button with a consequence shares its id with one that does something else', async () => {
  const does = new Map()
  for (const state of STATES) {
    const first = await open(state)
    const ids = [...new Set(first.drawn().map((button) => button.id))]
    first.page.close()
    for (const each of ids) {
      const x = await open(state)
      const before = x.sent.length
      await x.drawn().find((button) => button.id === each).onclick()
      await pause()
      const made = x.sent.slice(before).filter(([name]) => !READS.includes(name))
      const what = made.length ? made.map(([name, input]) => `${name} ${input.action ?? ''}${input.consent ? ' consent' : ''}${input.confirmed ? ' confirmed' : ''}`).join() : 'nothing sent'
      const heavy = made.some(([name, input]) => weighs(name, input))
      if (!does.has(each)) does.set(each, new Map())
      does.get(each).set(what, heavy)
      x.page.close()
    }
  }
  const shared = [...does].filter(([, acts]) => acts.size > 1 && [...acts.values()].some(Boolean)).map(([each, acts]) => `${each}: ${[...acts.keys()].join(' | ')}`)
  assert.deepEqual(shared, [])
  // The start of a recording has an id of its own.
  assert.deepEqual([...does].filter(([, acts]) => [...acts.keys()].some((what) => what.includes('consent'))).map(([each]) => each), ['live-consent'])
})
