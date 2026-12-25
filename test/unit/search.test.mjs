import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportText, NAMED } from '../../dev/make-fixtures.mjs'
import { parseExport } from '../../src/lib/export-parser.js'
import { indexMeeting, searchMeetings } from '../../src/lib/search.js'

const index = ['新产品发布准备会.md', '週次定例（営業）.md', 'Vendor review.md'].map((name) =>
  indexMeeting(parseExport(exportText(NAMED[name])))
)
const titles = (query) => searchMeetings(index, query).map((r) => r.meeting.title)

test('finds Chinese, Japanese and English substrings', () => {
  assert.deepEqual(titles('价格页'), ['新产品发布准备会'])
  assert.deepEqual(titles('取引先'), ['週次定例（営業）'])
  assert.deepEqual(titles('RENEWAL'), ['Vendor review'])
  assert.deepEqual(titles('nothing like this'), [])
  assert.equal(titles('  ').length, 3)
})

test('full-width and half-width forms match each other', () => {
  assert.deepEqual(titles('（営業）'), titles('(営業)'))
  assert.deepEqual(titles('Ｖｅｎｄｏｒ'), ['Vendor review'])
})

test('every word must be somewhere in the meeting', () => {
  assert.deepEqual(titles('vendor june'), ['Vendor review'])
  assert.deepEqual(titles('vendor 价格'), [])
})

test('each result says where its words were found', () => {
  const [result] = searchMeetings(index, 'january 20 works')
  assert.ok(result.hits.some((hit) => hit.kind === 'transcript' && hit.words.includes('january')))
  const [two] = searchMeetings(index, 'vendor　june')
  assert.deepEqual(two.hits.map((hit) => [hit.kind, hit.words]), [['title', ['vendor']], ['decisions', ['june']]])
})
