import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportText } from '../../dev/make-fixtures.mjs'
import { decodeBytes, LIMITS, readChosen } from '../../src/lib/reading.js'

const meeting = (title, date = '2026-01-01 10:00') => exportText({ title, date })

function entry(path, content, extra = {}) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  return {
    path,
    file: { size: bytes.length, lastModified: 1, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), ...extra }
  }
}

test('names why a file cannot be read', () => {
  assert.deepEqual(decodeBytes(new Uint8Array()), { reason: 'empty' })
  assert.deepEqual(decodeBytes(new Uint8Array([0x43, 0xe9, 0x21])), { reason: 'encoding', line: 1 })
  assert.deepEqual(decodeBytes(new Uint8Array([0x41, 0, 0x42])), { reason: 'binary', line: 1 })
  assert.deepEqual(decodeBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])), { text: 'A' })
  assert.deepEqual(decodeBytes(new Uint8Array([0xff, 0xfe, 0x41, 0])), { text: 'A' })
})

test('lists exports, counts the others and names the unreadable', async () => {
  const result = await readChosen([
    entry('folder/one.md', meeting('One', '2026-01-01 10:00')),
    entry('folder/sub/two.MD', meeting('Two', '2026-02-01 10:00')),
    entry('folder/readme.md', '# Readme'),
    entry('folder/photo.png', 'x'),
    entry('folder/.DS_Store', 'x'),
    entry('folder/.hidden/three.md', meeting('Three')),
    entry('folder/empty.md', ''),
    entry('folder/gone.md', 'x', { arrayBuffer: async () => Promise.reject(new Error('NotFoundError')) }),
    { path: 'folder/dropped', file: null },
    { path: 'folder/dropped.md', file: null },
    { path: 'stuck', file: null, folder: true }
  ])
  assert.deepEqual(result.meetings.map((m) => m.title), ['Two', 'One'])
  assert.deepEqual(result.others.map((other) => [other.path, other.reason]), [
    ['folder/dropped', 'notMarkdown'],
    ['folder/photo.png', 'notMarkdown'],
    ['folder/readme.md', 'noDate']
  ])
  assert.deepEqual(result.unreadable.map((u) => [u.path, u.reason]), [
    ['stuck', 'folder'],
    ['folder/dropped.md', 'read'],
    ['folder/empty.md', 'empty'],
    ['folder/gone.md', 'read']
  ])
})

test('says what was left out when a limit is reached', async () => {
  const entries = ['a', 'b', 'c'].map((name) => entry(`f/${name}.md`, meeting(name)))
  const byCount = await readChosen(entries, { limits: { ...LIMITS, files: 2 } })
  assert.equal(byCount.meetings.length, 2)
  assert.equal(byCount.overCount, 1)
  const size = entries[0].file.size
  const bySize = await readChosen(entries, { limits: { ...LIMITS, fileBytes: size, totalBytes: size * 2 } })
  assert.deepEqual(bySize.unreadable.map((u) => u.reason), ['overTotal'])
  const tooLarge = await readChosen(entries, { limits: { ...LIMITS, fileBytes: 5 } })
  assert.deepEqual(tooLarge.unreadable.map((u) => u.reason), ['tooLarge', 'tooLarge', 'tooLarge'])
})

test('two identical files keep separate identities', async () => {
  const result = await readChosen([entry('a.md', meeting('Same')), entry('a.md', meeting('Same'))])
  assert.equal(new Set(result.meetings.map((m) => m.id)).size, 2)
})

test('a newer choice replaces an older one still being read', async () => {
  assert.equal(await readChosen([entry('a.md', meeting('A'))], { isStale: () => true }), null)
})

test('a date that cannot be read does not go to the top', async () => {
  const result = await readChosen([
    entry('a.md', meeting('Impossible', '2026-13-45 99:99')),
    entry('b.md', meeting('Old', '2020-01-01 10:00')),
    entry('c.md', meeting('New', '2026-01-01 10:00'))
  ])
  assert.deepEqual(result.meetings.map((m) => m.title), ['New', 'Old', 'Impossible'])
  assert.equal(result.meetings[0].path, 'c.md')
})
