// What the plugin directory (stablyai/orca-community-plugins) refuses a release for, as far as it can
// be told from the files. Its checker is not public: these rules are read from Orca's sources and from
// what the directory has refused. A refused release takes the whole plugin out of the directory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const ROOT = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, ROOT))
const manifest = JSON.parse(read('orca-plugin.json').toString('utf8'))
// Every file in the index, with its git mode: the release is the tagged tree.
const tracked = execFileSync('git', ['ls-files', '-s', '-z'], { cwd: ROOT })
  .toString('utf8').split('\0').filter(Boolean)
  .map((line) => ({ mode: line.slice(0, 6), path: line.slice(line.indexOf('\t') + 1) }))

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const isPng = (bytes) => bytes.subarray(0, 8).equals(PNG)
const MB = 1024 * 1024

test('no file is binary: none but a PNG picture holds a zero byte', () => {
  const binary = tracked.filter(({ path }) => {
    const bytes = read(path)
    return bytes.includes(0) && !(path.endsWith('.png') && isPng(bytes))
  })
  assert.deepEqual(binary.map((file) => file.path), [])
})

test('the tree holds only plain files, of a size and number Orca installs', () => {
  assert.deepEqual(tracked.filter(({ mode }) => mode !== '100644' && mode !== '100755'), [], 'no links, no submodules')
  const sizes = tracked.map(({ path }) => ({ path, size: read(path).length }))
  // Orca's own limits are 2,000 entries and 50 MB; no file here has a reason to pass a picture's limit.
  const folders = new Set(tracked.flatMap(({ path }) => path.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))))
  assert.ok(tracked.length + folders.size <= 2000)
  assert.ok(sizes.reduce((sum, file) => sum + file.size, 0) <= 10 * MB)
  assert.deepEqual(sizes.filter((file) => file.size > 1.5 * MB), [])
})

test('no path is one that some system cannot hold', () => {
  assert.deepEqual(tracked.filter(({ path }) => path.split('/').some((part) => /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))), [])
  assert.equal(new Set(tracked.map(({ path }) => path.toLowerCase())).size, tracked.length, 'two paths differ only in case')
})

test('the manifest and the licence are what the directory lists', () => {
  assert.equal(manifest.manifestVersion, 2)
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
  assert.equal(manifest.license, 'MIT')
  assert.ok(tracked.some(({ path }) => path === 'LICENSE'))
  // Names and ids that begin with "Orca" are kept for Orca's own plugins.
  assert.doesNotMatch(manifest.name, /^orca\b/i)
  assert.doesNotMatch(manifest.id, /^orca-/)
  // The publisher is the account that holds the repository; declaring a different one is refused.
  assert.equal(manifest.publisher, undefined)
  for (const path of [manifest.main, ...manifest.contributes.panels.map((panel) => panel.entry)]) {
    assert.ok(tracked.some((file) => file.path === path), `${path} is declared and not there`)
  }
})

test('the listing pictures are within the directory’s limits', () => {
  const shots = manifest.screenshots ?? []
  assert.ok(shots.length <= 6)
  let total = 0
  for (const { path, alt, caption } of shots) {
    assert.ok(tracked.some((file) => file.path === path), `${path} is not in the repository`)
    const bytes = read(path)
    total += bytes.length
    // PNG only, so that the size can be read here; Orca also takes JPEG and WEBP.
    assert.ok(isPng(bytes) && !bytes.includes('acTL'), `${path} is not a still PNG`)
    const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
    assert.ok(width >= 1280 && height >= 800 && width <= 4096 && height <= 4096, `${path} is ${width}×${height}`)
    assert.ok(bytes.length <= 1536 * 1024, `${path} is too large`)
    assert.ok(alt.length >= 1 && alt.length <= 160 && (caption === undefined || (caption.length >= 1 && caption.length <= 120)))
  }
  assert.ok(total <= 8 * MB)
})
