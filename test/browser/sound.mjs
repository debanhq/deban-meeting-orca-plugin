// The narrowest panel and the four languages: every page of the recording at 220 px, with states made
// up here. Nothing sticks out sideways, no button lies under something, no word is missing.
//   node test/browser/sound.mjs [--shots <folder>]
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { STRINGS } from '../../src/lib/i18n.js'
import { HANT } from '../../src/lib/i18n-hant.js'
import { sent } from '../unit/sent.mjs'
import { launchChrome, openPage } from './chrome.mjs'
import { NAMES } from './helper.mjs'

const WIDTH = 220
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })
const panel = readFileSync(new URL('../../panel/index.html', import.meta.url), 'utf8')
const work = mkdtempSync(join(tmpdir(), 'narrow-page-'))

// Stands in for Orca and the plugin's process.
function fakeOrca(data) {
  window.orca = {
    locale: data.locale,
    plugin: {
      request: async (name, input) => {
        if (name === 'record.state' || name === 'record.open') {
          return { ok: true, machine: '', rev: 1, from: input?.rev === 1 ? input.from : 0, lines: data.lines.slice(input?.rev === 1 ? input.from : 0), own: true, connected: true, ...data.state }
        }
        if (name === 'record.level') return data.level
        if (name === 'record.meetings') return { ok: true, meetings: data.meetings }
        return { ok: true }
      }
    },
    shell: { openExternal: async () => {} },
    on: () => {}
  }
}

const id = 'a'.repeat(32)
const lines = Array.from({ length: 8 }, (_, at) => ({ id: at + 1, at: at * 7, speaker: at % 2 ? 'Bartholomew-Alexander' : '', self: at % 2 === 0, text: `Line ${at + 1} of an invented meeting, long enough to take two lines, with https://example.com/a-very-long-address-that-cannot-wrap`, translation: '' }))
const running = (more) => ({ phase: 'meeting', meeting: { id, title: 'Weekly', total: lines.length, state: 'recording', seconds: 3725, missing: [], ...more } })
const points = [{ text: 'A decision with words enough to need a second line in a narrow panel', uid: 1 }]
const over = (more) => ({ phase: 'ended', meeting: { id, title: 'A meeting with a rather long name that has to be cut or wrapped', startedAt: 1798450000, total: lines.length, state: 'final', complete: true, missing: [], summary: points, decisions: points, todos: [...points, { text: 'No words behind this one', uid: null }], hasAudio: true, aiSet: true, ...more } })
const heard = (notice) => ({ ok: true, id, notice, computer: { level: 0, heard: 'no' }, microphone: { level: 0.3, heard: 'yes' } })
const quiet = { ok: false }
const listed = [{ id, title: 'A meeting with a rather long name that has to be cut or wrapped', startedAt: 1798450000, duration: 3725 }]

const PAGES = [
  { name: 'home', state: { phase: 'idle' }, meetings: listed, stay: true },
  { name: 'first use', state: { phase: 'noApp', least: '1.0.5', deban: 'none', offer: { bytes: 271_731_938, modelBytes: 486_000_000, host: 'github.com' } } },
  { name: 'start', state: { phase: 'idle', savesAudio: false } },
  { name: 'permissions', state: { phase: 'setup', setup: { ready: false, permissions: { microphone: 'notAsked', computer: 'notAsked' }, models: { state: 'waiting', total: 486_000_000 } } } },
  { name: 'recording', state: running(), level: heard('computer_still_silent') },
  { name: 'stopped', state: running({ recordingStoppedAt: 1798450000, recordingSaved: 'part', recordingFailed: true, linesUnsaved: true, missing: ['computer', 'microphone'] }), level: heard('computer_denied') },
  { name: 'paused in Deban', state: running({ state: 'paused', inDeban: true }) },
  { name: 'ended', state: over(), meetings: listed, open: true },
  { name: 'ended lacking', state: over({ complete: false, reason: 'no_computer_sound', missing: ['computer'], recordingHeld: true }), meetings: listed, open: true },
  { name: 'lost', state: { phase: 'lost', code: 'noAnswer', meeting: { id, total: 0 } } },
  { name: 'connected elsewhere', state: { phase: 'failed', code: 'already_connected' } }
]
for (const each of PAGES) sent(each.state)

const LOOK = `(() => {
  const app = document.getElementById('app')
  const said = [app.innerText, ...[...app.querySelectorAll('[aria-label], [title]')].flatMap((n) => [n.getAttribute('aria-label'), n.getAttribute('title')])].filter(Boolean).join('\\n')
  const wide = Math.max(0, ...[document.documentElement, ...app.querySelectorAll('.scroll, .live, .lines, .bar, .foot, .card, .btn, .issue, .controls, .meters')].map((n) => n.scrollWidth - n.clientWidth))
  const covered = []
  for (const button of app.querySelectorAll('button')) {
    // What is folded away or in a closed menu is not on the screen.
    if (button.closest('[hidden], details:not([open])')) continue
    // Kept only so that nothing moves when it shows: the calendar's way back to today.
    if (getComputedStyle(button).visibility === 'hidden') continue
    button.scrollIntoView({ block: 'nearest' })
    const box = button.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    if (box.right > innerWidth + 1 || box.left < -1 || !button.contains(document.elementFromPoint(x, y))) covered.push(button.getAttribute('aria-label') || button.textContent)
  }
  const nameless = [...app.querySelectorAll('button')].filter((b) => !b.closest('[hidden]') && !(b.getAttribute('aria-label') || b.textContent.trim())).map((b) => b.id || b.className)
  return { said, wide, covered, nameless }
})()`

const LANGUAGES = [['en', 'en-US'], ['zh', 'zh-CN'], ['zh-Hant', 'zh-TW'], ['ja', 'ja']]
const faults = []

// Every sentence is there in every language: one left out in Traditional Chinese is said in Simplified.
for (const [name, table] of [['zh', STRINGS.zh], ['ja', STRINGS.ja], ['zh-Hant', HANT]]) {
  const missing = Object.keys(STRINGS.en).filter((key) => !(key in table))
  if (missing.length) faults.push(`${name} lacks: ${missing.join(' ')}`)
}

const chrome = await launchChrome()
let seen = 0
try {
  const page = await openPage(chrome)
  await page.size(WIDTH, 620, 2)
  for (const [language, locale] of LANGUAGES) {
    for (const each of PAGES) {
      const data = { locale, state: each.state, lines: /recording|stopped|paused|ended/.test(each.name) ? lines : [], level: each.level ?? quiet, meetings: each.meetings ?? [] }
      const file = join(work, `${language}-${each.name.replaceAll(' ', '-')}.html`)
      writeFileSync(file, `<!doctype html><meta charset="utf-8"><script>(${fakeOrca})(${JSON.stringify(data).replace(/</g, '\\u003c')})</script>${panel.replace(/^<!doctype html>/i, '')}`)
      await page.goto(pathToFileURL(file).href, `document.querySelector('#view h1') && document.documentElement.lang === ${JSON.stringify(language === 'zh' ? 'zh-CN' : language)}`)
      await new Promise((resolve) => setTimeout(resolve, 200))
      // What follows a meeting is opened from the list: the start button would begin another.
      if (each.open) await page.click(`#recent-${id}`)
      else if (!each.stay && (await page.evaluate(`Boolean(document.querySelector('#record'))`))) await page.click('#record')
      await new Promise((resolve) => setTimeout(resolve, 500))
      // A slow machine may not have drawn it all yet: the words looked for below are waited for first.
      const words = NAMES[language]
      const wanted = each.name === 'start' ? [words.question, words.consent, words.saves] : each.name === 'recording' ? [words.pause, words.end] : each.name === 'ended' ? [words.copyAll] : each.name === 'home' ? [words.more] : []
      const all = `(() => { const said = (${LOOK}).said; return ${JSON.stringify(wanted)}.every((word) => said.includes(word)) })()`
      if (wanted.length) await page.waitFor(all).catch(() => {})
      const { said, wide, covered, nameless } = await page.evaluate(LOOK)
      const where = `${language} / ${each.name}`
      if (wide > 0) faults.push(`${where}: ${wide}px wider than the panel`)
      if (covered.length) faults.push(`${where}: cut off or covered: ${covered.join(' | ')}`)
      if (nameless.length) faults.push(`${where}: a button with no name: ${nameless.join(' ')}`)
      const raw = said.match(/\b(?:live|sh|app|new|sound|fault|s|copy|report|disconnect|uns|sum)_[A-Za-z_]+\b|undefined|\[object|NaN|\{\w*\}/g)
      if (raw) faults.push(`${where}: not put into words: ${[...new Set(raw)].join(' ')}`)
      for (const word of wanted) if (!said.includes(word)) faults.push(`${where}: missing “${word}”`)
      if (shots) writeFileSync(join(shots, `${language}-${each.name.replaceAll(' ', '-')}.png`), await page.screenshot())
      seen += 1
    }
  }
  assert.deepEqual(page.problems, [])
  assert.deepEqual(faults, [], `\n${faults.join('\n')}`)
  console.log(`${seen} pages in ${LANGUAGES.length} languages at ${WIDTH}px: nothing sticks out, nothing is missing.`)
} finally {
  await chrome.close()
  rmSync(work, { recursive: true, force: true })
}
