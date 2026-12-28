// What the browser tests share: the built panel and the plugin's real worker behind it, a stand-in
// for Deban Meeting, and headless Chrome. No program is started, no sound is captured, no real Deban
// is reached and nothing of this computer's Deban is read: all that touches the machine is stood in for.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startHost } from '../../dev/serve.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { startFakeDeban } from '../fake-deban.mjs'
import { launchChrome, openPage } from './chrome.mjs'

// What a screen reader is told and what the buttons say, as marketing wrote them
// (TEXTS-short.md). Written out here and not taken from the panel, so that a change of the panel's
// words is noticed.
export const NAMES = {
  en: { download: 'Download', allow: 'Allow', computer: 'Computer sound', consent: 'All agreed, start', saves: 'Save sound', pause: 'Pause', resume: 'Resume', end: 'End meeting', paused: 'Paused', processing: 'Processing', copyAll: 'Copy all', copyN: (n) => `Copy ${n}`, copied: 'Copied', reveal: 'Show sound file', more: 'More', noAudio: 'Has everyone agreed to be recorded?', computerMissing: 'Computer sound not recorded', stopped: 'Sound stopped, text goes on', reach: 'Can’t reach', unsaved: 'Text not saved, don’t shut down', question: 'Has everyone agreed to be recorded?', settings: 'Open settings', details: 'Details' },
  zh: { consent: '都同意，开始', question: '大家都同意录音了吗？', saves: '保存声音', pause: '暂停', end: '结束会议', copyAll: '复制全部', more: '更多' },
  'zh-Hant': { consent: '都同意，開始', question: '大家都同意錄音了嗎？', saves: '儲存聲音', pause: '暫停', end: '結束會議', copyAll: '複製全部', more: '更多' },
  ja: { consent: '全員同意、開始', question: '全員が録音に同意しましたか？', saves: '音声を保存', pause: '一時停止', end: '会議を終了', copyAll: 'すべてコピー', more: 'その他' }
}

export const FEATURES = ['consent', 'disconnect', 'setup', 'locale', 'saved_audio', 'past_meetings', 'pauses']
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** `installed`: a Deban is there already. `ai`: an AI service was set up in it. */
export async function begin({ installed = true, width = 350, locale = 'en-US' } = {}) {
  // `version`: of the Deban that is there; `offered`: of the one the plugin would download.
  const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
  if (shots) mkdirSync(shots, { recursive: true })
  const work = mkdtempSync(join(tmpdir(), 'panel-page-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  const own = '/downloaded/Deban.app'
  const world = { installed, version: '1.0.5', offered: '1.0.5', running: false, up: false, ai: false, progress: null, finish: null, opened: [], shown: [] }
  const quick = (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 50)))
  const host = await startHost({
    recording: {
      port: fake.port,
      machine: () => '',
      find: async () => (world.installed ? { path: own, version: world.version } : null),
      listening: async () => world.up,
      open: async (path, pairName) => {
        world.up = true
        world.opened.push(path)
        if (pairName) fake.state.launched = pairName
      },
      show: async (path) => world.shown.push(path),
      isDeban: async () => true,
      prepare: () => prepareSecret(folder),
      pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep: quick }),
      sleep: quick,
      tick: 100,
      aiSet: async () => world.ai,
      kill: () => {
        throw new Error('nothing is to be ended by a test')
      },
      installer: {
        path: own,
        offer: () => ({ version: world.offered, bytes: 271_731_938, modelBytes: 486_000_000, host: 'github.com' }),
        present: async () => world.installed,
        running: async () => world.running,
        processes: async () => [],
        openedByPerson: async () => null,
        unwritten: async () => null,
        sizes: async () => ({ appBytes: 312e6, modelBytes: 486e6, models: true }),
        clear: async () => ({ removedModels: false }),
        // Held until the test lets it finish.
        download: ({ progress, before }) =>
          new Promise((resolve, reject) => {
            world.progress = progress
            world.finish = () => {
              Promise.resolve(before?.()).then(() => {
                Object.assign(world, { installed: true, version: world.offered })
                resolve()
              }, reject)
            }
          })
      }
    }
  })
  Object.assign(fake.state, { features: FEATURES, savesAudio: false, setup: { permissions: { microphone: 'granted', computer: 'granted' }, names: [] } })

  const chrome = await launchChrome()
  const page = await openPage(chrome)
  await page.size(width, 800, 2)
  // What a press on a copy button put on the clipboard.
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__copied = null; addEventListener('copy', (e) => (window.__copied = e.clipboardData.getData('text/plain')))`
  })
  await page.goto(`${host.panelUrl}?scheme=light&locale=${locale}`)

  const at = (selector) => `document.querySelector(${JSON.stringify(selector)})`
  const until = (expression) => page.waitFor(expression, 20000)
  let passed = 0
  const t = {
    page, fake, world, host,
    at,
    until,
    has: (selector) => until(at(selector)),
    gone: (selector) => until(`!${at(selector)}`),
    text: (selector) => page.evaluate(`${at(selector)}?.textContent ?? null`),
    says: (selector, words) => until(`${at(selector)}?.textContent.includes(${JSON.stringify(words)})`),
    /** The selector of the control a screen reader calls `name`. */
    named: (name) => `[aria-label="${name}"]`,
    posted: async (path, body) => {
      const found = () => fake.state.posted.some(([p, b]) => p === path && JSON.stringify(b) === JSON.stringify(body))
      for (let i = 0; i < 200 && !found(); i++) await sleep(50)
      assert.ok(found(), `${path} ${JSON.stringify(body)} was not sent: ${JSON.stringify(fake.state.posted)}`)
    },
    asked: (request) => fake.requests.filter((each) => each === request).length,
    noSideways: async (where) => {
      const over = await page.evaluate(`Math.max(0, ...[document.documentElement, ...document.querySelectorAll('.scroll, .live, .lines, .bar, .foot, .card, .btn, .issue')].map((n) => n.scrollWidth - n.clientWidth))`)
      assert.ok(over <= 0, `${where}: ${over}px wider than the panel`)
    },
    shot: async (name) => {
      if (shots) writeFileSync(join(shots, `${name}.png`), await page.screenshot())
    },
    // `goOn`: a fault of the panel already reported. It still fails the run, and the rest is tried.
    async step(name, run, { goOn = false } = {}) {
      try {
        await run()
        passed += 1
        console.log(`ok   ${name}`)
      } catch (error) {
        console.log(`FAIL ${name}`)
        if (goOn) {
          console.log(`     ${String(error.message).split('\n')[0]}`)
          process.exitCode = 1
          return
        }
        if (shots) await t.shot(`fail-${passed}`).catch(() => {})
        console.log((await page.evaluate(`document.body.innerText`).catch(() => '')).slice(0, 600))
        throw error
      }
    },
    async done() {
      assert.deepEqual(fake.problems, [])
      assert.deepEqual(page.problems, [])
      console.log(`${passed} steps passed.`)
    },
    async close() {
      await chrome.close()
      await host.close()
      await fake.close()
      rmSync(work, { recursive: true, force: true })
    }
  }
  return t
}
