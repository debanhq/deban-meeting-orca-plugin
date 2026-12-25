import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'
import { buildPanel } from '../../scripts/build.mjs'
import { pickLanguage, STRINGS } from '../../src/lib/i18n.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const panel = read('panel/index.html')

test('the manifest asks for a panel and nothing else', () => {
  const manifest = JSON.parse(read('orca-plugin.json'))
  assert.equal(manifest.execution, 'sandboxed-ui')
  assert.equal(manifest.capabilities, undefined)
  assert.equal(manifest.main, undefined)
  assert.deepEqual(Object.keys(manifest.contributes), ['panels'])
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
    /<img|<iframe|<link|<object|<embed/, /@import/, /url\s*\(/, /\bsrc\s*=/, /orca\.(host|storage|secrets|settings|plugin)\b/
  ]
  for (const pattern of forbidden) assert.doesNotMatch(panel, pattern)
  const addresses = new Set(panel.match(/https?:\/\/[^\s'"`)]+/g))
  assert.deepEqual([...addresses].sort(), ['https://deban.app/meeting/', 'https://github.com/debanian/Deban'])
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
  const cases = { en: 'en', 'en-US': 'en', ja: 'ja', 'ja-JP': 'ja', zh: 'zh', 'zh-CN': 'zh', 'zh-Hant': 'en', 'zh-TW': 'en', de: 'en', '': 'en' }
  for (const [locale, language] of Object.entries(cases)) assert.equal(pickLanguage(locale), language, locale)
})
