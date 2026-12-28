import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'
import { buildPanel } from '../../scripts/build.mjs'
import { pickLanguage, STRINGS } from '../../src/lib/i18n.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const panel = read('panel/index.html')

test('the manifest asks for what recording needs and no more', () => {
  const manifest = JSON.parse(read('orca-plugin.json'))
  assert.equal(manifest.execution, 'trusted-worker')
  assert.equal(manifest.main, 'worker/index.mjs')
  // Orca refuses an install where a capability is a bare string.
  // The key of the connection, and numbers of meetings: nothing of a workspace, and no agent.
  assert.deepEqual(manifest.capabilities.map((each) => each.kind), ['secrets:own', 'storage:own'])
  assert.deepEqual(Object.keys(manifest.contributes), ['commands', 'statusBarItems', 'panels'])
})

const worker = ['index', 'meetings', 'deban/client', 'deban/pairing', 'deban/machine', 'deban/session']
const imports = (name) => [...read(`worker/${name}.mjs`).matchAll(/^import .* from '([^']+)'/gm)].map((found) => found[1])

test('the worker reaches no address but this computer’s, runs no program but three of the system’s, and logs nothing', () => {
  const external = [...new Set(worker.flatMap(imports).filter((from) => from.startsWith('node:')))].sort()
  assert.deepEqual(external, ['node:child_process', 'node:crypto', 'node:fs/promises', 'node:http', 'node:os', 'node:path'])
  // Each of the two that could reach out is in one file.
  assert.deepEqual(worker.filter((name) => imports(name).includes('node:http')), ['deban/client'])
  assert.deepEqual(worker.filter((name) => imports(name).includes('node:child_process')), ['deban/machine'])
  assert.match(read('worker/deban/client.mjs'), /host: '127\.0\.0\.1'/)
  assert.doesNotMatch(read('worker/deban/client.mjs'), /https?:\/\//)
  const programs = [...read('worker/deban/machine.mjs').matchAll(/launch\('([^']+)'/g)].map((found) => found[1])
  assert.deepEqual([...new Set(programs)].sort(), ['/usr/bin/codesign', '/usr/bin/open', '/usr/sbin/lsof'])
  for (const name of worker) {
    assert.doesNotMatch(read(`worker/${name}.mjs`), /\bfetch\s*\(|\bimport\s*\(|\brequire\s*\(|WebSocket|console\.|orca\.log/, name)
  }
})

test('the committed panel is built from the sources', () => {
  assert.equal(panel, buildPanel(), 'run `npm run build`')
})

test('the joined script compiles', () => {
  // Two modules that name a thing alike only clash once they are one script. Nothing is run.
  new Script(panel.slice(panel.indexOf('<script>') + 8, panel.lastIndexOf('</script>')))
})

test('the panel has no way to reach the network, to store data or to read markup', () => {
  const forbidden = [
    /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /EventSource/, /RTCPeerConnection/,
    /\bimport\s*\(/, /new Worker/, /serviceWorker/, /localStorage/, /sessionStorage/, /indexedDB/, /document\.cookie/,
    /innerHTML/, /outerHTML/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function/,
    /<img|<iframe|<link|<object|<embed/, /@import/, /url\s*\(/, /\bsrc\s*=/, /orca\.(host|storage|secrets|settings)\b/
  ]
  for (const pattern of forbidden) assert.doesNotMatch(panel, pattern)
  const addresses = new Set(panel.match(/https?:\/\/[^\s'"`)]+/g))
  // Orca asks before it opens one; no provider's page is linked. The download pages are for Windows.
  assert.deepEqual([...addresses].sort(), ['https://deban.app/ja/meeting/download', 'https://deban.app/meeting/', 'https://deban.app/meeting/download', 'https://deban.app/zh-hant/meeting/download', 'https://deban.app/zh/meeting/download'])
})

test('every language has every text, of the same kind', () => {
  for (const language of ['zh', 'ja']) {
    assert.deepEqual(Object.keys(STRINGS[language]).sort(), Object.keys(STRINGS.en).sort(), language)
    for (const [key, value] of Object.entries(STRINGS.en)) {
      assert.equal(typeof STRINGS[language][key], typeof value, `${language} ${key}`)
    }
  }
})

test('the language follows Orca', () => {
  const cases = { en: 'en', 'en-US': 'en', ja: 'ja', 'ja-JP': 'ja', zh: 'zh', 'zh-CN': 'zh', 'zh-Hant': 'zh-Hant', 'zh-TW': 'zh-Hant', de: 'en', '': 'en' }
  for (const [locale, language] of Object.entries(cases)) assert.equal(pickLanguage(locale), language, locale)
})

// Somebody installs by cloning: a name Windows cannot make would stop the clone there.
test('every tracked file has a name that Windows can check out', { skip: !existsSync(new URL('../../.git', import.meta.url)) }, () => {
  const names = execFileSync('git', ['ls-files', '-z'], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }).split('\0')
  assert.deepEqual(names.filter((name) => /[<>:"|?*\\\x00-\x1f\u202a-\u202e\u2066-\u2069]|[. ](\/|$)/.test(name)), [])
})
