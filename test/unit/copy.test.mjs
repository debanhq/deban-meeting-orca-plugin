// What the copy buttons put on the clipboard: plain text, the name and time first, pauses and an
// unsure speaker marked as on the page, and nothing that is for an agent.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STRINGS, translator } from '../../src/lib/i18n.js'
import { copiedText, pauseWords, withLines } from '../../src/lib/meeting-record.js'

const started = new Date(2026, 11, 28, 10, 0).getTime() / 1000
const lines = [
  { id: 1, at: 3, speaker: 'Maya', text: 'Checkout times out.' },
  { id: 2, at: 65, speaker: 'Speaker unsure', unsure: true, text: 'I will add a retry.' }
]
const meeting = { title: 'Weekly', startedAt: started, pauses: [{ at: 30, from: started + 30, to: started + 90 }] }
const todos = withLines([{ text: 'Add a retry', uid: 2 }, { text: 'Write notes', uid: null }], lines)
const summary = withLines([{ text: 'Checkout is slow', uid: 1 }], lines)
const decisions = withLines([{ text: 'Retry it', uid: 2 }], lines)
const all = { meeting, lines, summary, decisions, todos }

test('everything, in the order of the page, with the name and the time first', () => {
  const text = copiedText({ ...all, parts: ['summary', 'decisions', 'todos', 'transcript'] }, translator('en'))
  assert.equal(text, [
    'Weekly',
    '2026-12-28 10:00',
    '',
    '## Summary',
    '',
    '- Checkout is slow',
    '',
    '## Decisions',
    '',
    '- Retry it',
    '',
    '## To-dos',
    '',
    '- Add a retry',
    `  ${translator('en')('restsOn', 'I will add a retry.', 'Speaker unsure', '00:01:05')}`,
    '- Write notes',
    `  ${translator('en')('notInRecord')}`,
    '',
    '## Transcript',
    '',
    '[00:00:03] Maya: Checkout times out.',
    translator('en')('pausedBetween', '10:00', '10:01'),
    '[00:01:05] Speaker unsure: I will add a retry.',
    ''
  ].join('\n'))
})

test('one part alone is that part under the name and time', () => {
  const text = copiedText({ ...all, parts: ['decisions'] }, translator('en'))
  assert.equal(text, 'Weekly\n2026-12-28 10:00\n\n## Decisions\n\n- Retry it\n')
})

test('what is lacking is said under the time, in every language', () => {
  for (const language of Object.keys(STRINGS)) {
    const t = translator(language)
    const text = copiedText({ ...all, parts: ['transcript'], notes: [t('copy_unfinished'), t('recordMayLack')] }, t)
    assert.ok(text.startsWith(`Weekly\n2026-12-28 10:00\n${t('copy_unfinished')}\n${t('recordMayLack')}\n\n## ${t('transcriptHeading')}\n`), text)
    // Nothing that was written for an agent.
    assert.doesNotMatch(text, /meeting-record|agent/i)
  }
})

test('an item that names no line of this meeting has no words under it, and an empty one is left out', () => {
  assert.deepEqual(withLines([{ text: ' ', uid: 1 }, { text: 'a', uid: 99 }], lines), [{ text: 'a', line: null, index: 0 }])
})

test('a pause within one minute is said by how long it was', () => {
  const at = new Date(2026, 11, 29, 0, 8, 10).getTime() / 1000
  assert.equal(pauseWords({ from: at, to: at + 8 }, translator('zh')), '暂停 8 秒')
  assert.equal(pauseWords({ from: at, to: at + 0.2 }, translator('en')), 'Paused 1 s')
  assert.equal(pauseWords({ from: at, to: at + 60 }, translator('zh')), '暂停 00:08–00:09')
})
