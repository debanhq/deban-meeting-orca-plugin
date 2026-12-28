// Traditional Chinese: every sentence is there, says what the Simplified one says is filled in, and
// what is missing would be said in Simplified, never in English.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildPanel } from '../../scripts/build.mjs'
import { STRINGS, pickLanguage, translator } from '../../src/lib/i18n.js'
import { HANT } from '../../src/lib/i18n-hant.js'

// Characters only Simplified writes, frequent enough that a sentence left as it was would have one.
const SIMPLIFIED = /[这们会说过时为对录边开关么个么应该还没读写档检设备连声删载题标议记话识认简]/u

test('Orca’s value for the interface’s language: Traditional Chinese in every way it is named', () => {
  for (const tag of ['zh-Hant', 'zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant-TW', 'zh_TW', 'ZH-hant']) assert.equal(pickLanguage(tag), 'zh-Hant', tag)
  for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-HK', 'zh-Hans-TW']) assert.equal(pickLanguage(tag), 'zh', tag)
})

test('no sentence is missing, and none is there that the others do not have', () => {
  const written = Object.keys(HANT)
  assert.deepEqual(Object.keys(STRINGS.zh).filter((key) => !written.includes(key)), [])
  assert.deepEqual(written.filter((key) => !(key in STRINGS.zh)), [])
})

test('each sentence has the same places filled in as the Simplified one', () => {
  const marks = (value) => {
    if (typeof value !== 'function') return [...String(value).matchAll(/\{\w*\}/g)].map(([m]) => m).sort()
    const names = [...'⑴⑵⑶⑷'].slice(0, value.length)
    let said
    try {
      said = value(...names)
    } catch {
      said = value(...names.map((name) => [name]))
    }
    return [...new Set(said.match(/[⑴⑵⑶⑷]/g) ?? [])].sort()
  }
  for (const [key, value] of Object.entries(HANT)) {
    assert.equal(typeof value, typeof STRINGS.zh[key], key)
    if (typeof value === 'function') assert.equal(value.length, STRINGS.zh[key].length, key)
    // A sum of two places is filled with what was put in both.
    assert.deepEqual(marks(value), marks(STRINGS.zh[key]), key)
  }
})

test('it is Traditional, and nothing of the list’s own notes came with it', () => {
  const t = translator('zh-Hant')
  for (const [key, value] of Object.entries(HANT)) {
    const said = typeof value === 'function' ? value.toString() : value
    assert.doesNotMatch(said, SIMPLIFIED, key)
    assert.doesNotMatch(said, /营销|營銷|现用语|現用語/, key)
  }
  assert.equal(t('consent_start'), '都同意，開始')
  assert.match(t('live_link'), /（不會錄音）/)
})

test('the status bar’s words are there too', () => {
  const source = readFileSync(new URL('../../worker/deban/session.mjs', import.meta.url), 'utf8')
  const table = source.match(/const WORDS = \{\n([\s\S]*?)\n\}/)[1]
  const words = new Function('BUILD', `return {${table}}`)({ names: { en: 'x', zh: 'x', 'zh-Hant': 'x', ja: 'x' } })
  assert.deepEqual(Object.keys(words['zh-Hant']), Object.keys(words.zh))
})

test('the built panel has them, and its script can be read', () => {
  const panel = buildPanel()
  assert.ok(panel.includes(HANT.consent_start))
  // Two files joined into one must not declare the same name twice.
  assert.doesNotThrow(() => new Function(panel.slice(panel.indexOf('<script>') + 8, panel.lastIndexOf('</script>'))))
})
