// The app on the computer is called one thing, set in one place: worker/deban/build.mjs.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const NAME = 'Zed Recorder'
// Where the words keep a name of their own whatever the app is called: the plugin's name and the
// maker's, and the record's opening lines, which are frozen.
const KEPT = ['recIntro', 'recIntroLive', 'live_untrusted']

async function words(t, edit) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'appname-test-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  cpSync(join(root, 'src'), join(work, 'src'), { recursive: true })
  cpSync(join(root, 'worker'), join(work, 'worker'), { recursive: true })
  writeFileSync(join(work, 'package.json'), '{"type":"module"}')
  const file = join(work, 'worker', 'deban', 'build.mjs')
  writeFileSync(file, edit(readFileSync(file, 'utf8')))
  return import(pathToFileURL(join(work, 'src', 'lib', 'i18n.js')).href)
}
// (a list stands in for whatever a sentence is given)
const said = (value) => (typeof value === 'function' ? String(value(['1'], ['2'], ['3'])) : String(value))

test('another name in that one place is the name everywhere the app is meant', async (t) => {
  const released = /^const RELEASE_NAME = '.*'$/m
  const { STRINGS } = await words(t, (source) => {
    assert.match(source, released)
    return source.replace(released, "const RELEASE_NAME = 'Zed Recorder'")
  })
  for (const [language, table] of Object.entries(STRINGS)) {
    const still = Object.keys(table).filter((key) => !KEPT.includes(key) && said(table[key]).includes('Deban'))
    assert.deepEqual(still, [], `${language}: these name the app without the setting`)
    for (const key of ['new_openApp', 'live_note_disconnected']) assert.ok(said(table[key]).includes(NAME), `${language} ${key}`)
  }
})
