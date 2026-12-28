// What must hold once a release is made: no text still waits for a number.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { placeholders } from '../../scripts/check-release.mjs'
import { BUILDS } from '../../worker/deban/build.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

test('the release check names every placeholder, and passes once all are filled in', (t) => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'release-test-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  for (const part of ['README.md', 'docs/details.md', 'orca-plugin.json']) cpSync(join(root, part), join(work, part), { recursive: true })
  const edit = (file, to) => writeFileSync(join(work, file), to(readFileSync(join(work, file), 'utf8')))
  for (const file of ['README.md', 'docs/details.md']) edit(file, (text) => text.replace(/\{[^{}\n]*\}/g, '1'))
  edit('orca-plugin.json', (text) => text.replace(/\{total\}/g, '1'))
  assert.deepEqual(placeholders(work), [])
  edit('docs/details.md', (text) => `${text}\nabout {app} MB\n`)
  edit('orca-plugin.json', (text) => text.replace('"description": "', '"description": "{total} '))
  assert.deepEqual(placeholders(work), ['docs/details.md: {app}', 'orca-plugin.json: {total}'])
})

// The day a download is written into the build is the day the plugin can be released.
test('a build that names a download has no text left to fill in', () => {
  if (BUILDS.release.release.sha256) assert.deepEqual(placeholders(root), [])
})
