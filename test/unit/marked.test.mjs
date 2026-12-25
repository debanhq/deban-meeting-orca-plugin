import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportText, markedExports, markedText, RESTYLED, rewriteProperties } from '../../dev/make-fixtures.mjs'
import { buildDraft, toggleTranscript } from '../../src/lib/draft.js'
import { mayHoldMore, parseExport, whyNotExport } from '../../src/lib/export-parser.js'
import { translator } from '../../src/lib/i18n.js'
import { markCopies } from '../../src/lib/reading.js'

const t = translator('en')
const sections = (meeting) => meeting.other.map((part) => [part.heading, part.lines])
const spec = {
  title: 'Design review',
  start: '2026-12-03T23:30:00-05:00',
  attendees: ['Mia Ono', 'Speaker 2'],
  memo: '## Agenda\n\n- the door\n---\n<!-- deban:summary --> typed into the memo',
  summary: ['Two doors were compared', '# of doors: two', '\\# written with a backslash'],
  decisions: ['Take the oak door'],
  todos: [{ text: 'Order the door (Mia Ono) (due: Friday)' }, { text: 'Measure the frame', done: true }, { text: 'Ask about paint' }],
  topics: [{ title: 'Doors', points: ['Oak or pine'] }, { title: '', points: ['#hinges'] }],
  transcript: [{ time: '00:00:05', speaker: 'Mia *Ono*', text: 'Oak, I think.', translation: '# oak' }, { time: '00:00:09', speaker: 'Speaker 2', text: '' }]
}

test('reads every section of a file with properties, with the start time as written', () => {
  const meeting = parseExport(markedText(spec))
  assert.equal(meeting.title, 'Design review')
  assert.equal(meeting.date, '2026-12-03 23:30')
  assert.equal(meeting.dateOk, true)
  assert.deepEqual(meeting.attendees, ['Mia Ono', 'Speaker 2'])
  assert.equal(meeting.memo, spec.memo.replace('<!-- deban:', '<!-- deban :'))
  assert.deepEqual(meeting.memoHeadings, ['Agenda'])
  assert.deepEqual(meeting.summary, spec.summary)
  assert.deepEqual(meeting.decisions, spec.decisions)
  assert.deepEqual(meeting.todos.map((item) => [item.done, item.text]), spec.todos.map((item) => [Boolean(item.done), item.text]))
  assert.deepEqual(meeting.topics, [{ title: 'Doors', points: ['Oak or pine'] }, { title: '—', points: ['#hinges'] }])
  assert.deepEqual(meeting.transcript, [
    { time: '00:00:05', speaker: 'Mia ＊Ono＊', text: 'Oak, I think.', translation: '# oak' },
    { time: '00:00:09', speaker: 'Speaker 2', text: '', translation: '' }
  ])
  assert.deepEqual([meeting.other, meeting.newer, meeting.mayBeFromMemo, mayHoldMore(meeting)], [[], false, false, false])
})

test('a title line and the eight sentences above the first marker are left out, and nothing else', () => {
  for (const ui of ['ja', 'zh', 'zh-Hant', 'en']) {
    const meeting = parseExport(markedText({ ui, memo: 'm' }))
    assert.deepEqual([meeting.other, meeting.memo], [[], 'm'], ui)
  }
  const text = markedText({ title: 'Plan' }).replace('\n<!--', '# Plan\nmy own line\n> my own quote\n> Saved by Deban Meeting. This file contains no recording and no voiceprints. And more.\n\n<!--')
  assert.deepEqual(sections(parseExport(text)), [
    [null, ['# Plan', 'my own line', '> my own quote', '> Saved by Deban Meeting. This file contains no recording and no voiceprints. And more.']]
  ])
  assert.deepEqual(sections(parseExport(markedText({ title: 'Plan' }).replace('# Plan\n', '# Plan B\n'))), [[null, ['# Plan B']]])
})

// The sentences and the Japanese headings as Deban Meeting writes them in the newer export format.
const NOTE_SENTENCES = [
  'Deban Meeting が保存したファイルです。録音と声紋は含みません。',
  'このファイルを編集すると、Deban Meeting は上書きせず、更新を別のファイルに保存します。',
  '本文件由 Deban Meeting 保存，不含录音和声纹。',
  '您改过这个文件以后，Deban Meeting 不会覆盖它，更新内容会另存为新文件。',
  '本檔案由 Deban Meeting 儲存，不含錄音和聲紋。',
  '您修改這個檔案後，Deban Meeting 不會覆寫它，更新的內容會另存成新檔案。',
  'Saved by Deban Meeting. This file contains no recording and no voiceprints.',
  'If you edit this file, Deban Meeting will not overwrite it; updates go to a new file.'
]

test('exactly the eight sentences Deban Meeting writes are left out', () => {
  const above = (line) => parseExport(markedText({ title: 'Plan' }).replace('\n<!--', () => `\n> ${line}\n\n<!--`))
  for (const sentence of NOTE_SENTENCES) assert.deepEqual(above(sentence).other, [], sentence)
  // A sentence that only resembles one of them is a line like any other.
  for (const near of ['Saved by Deban Meeting.', 'If you edit this file, updates go to a new file.']) {
    assert.deepEqual(sections(above(near)), [[null, [`> ${near}`]]])
  }
})

test('the Japanese headings Deban Meeting writes are not taken for changed ones', () => {
  const meeting = parseExport('---\ndeban_format: 1\ntitle: "t"\n---\n\n# t\n\n<!-- deban:summary -->\n## 会議まとめ\n\n- a\n\n<!-- deban:todos -->\n## TODO\n\n- [ ] b\n\n<!-- deban:transcript -->\n## 文字起こし\n')
  assert.deepEqual([meeting.renamedHeadings, meeting.other], [[], []])
})

test('what is not in the form of its section is kept with where it stood', () => {
  const text = markedText({ summary: ['one'], todos: ['send'], transcript: [{ time: '00:00:01', speaker: 'A', text: 'hi', translation: 'yo' }] })
    .replace('- one\n', '- one\n* two\n  three\n')
    .replace('## TODO\n', '## TODO - urgent\n')
    .replace('- [ ] send\n', '- [ ] send\n- no box\n')
    .replace('> yo\n', '> yo\n> mine\n\n> late\n\n<!-- deban:actions -->\n## Actions\nact\n\n<!--deban:memo-->\n')
  assert.deepEqual(sections(parseExport(text)), [
    ['## Summary', ['* two', '  three']],
    ['## TODO - urgent', ['- no box']],
    ['## Transcript', ['> late']],
    // Something like a marker, but not one, is a line like any other.
    ['<!-- deban:actions -->', ['## Actions', 'act', '<!--deban:memo-->']]
  ])
  assert.equal(parseExport(text).transcript[0].translation, 'yo\nmine')
})

test('a marker that appears twice joins its parts, the memo too', () => {
  const meeting = parseExport(`${markedText({ memo: 'first', decisions: ['a'] })}\n<!-- deban:memo -->\nsecond\n\n<!-- deban:decisions -->\n- b\n`)
  assert.equal(meeting.memo, 'first\n\nsecond')
  assert.deepEqual(meeting.decisions, ['a', 'b'])
})

test('properties written again by a note program still read', () => {
  const plain = parseExport(markedText(spec))
  let state = 5
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  for (let i = 0; i < 200; i++) {
    let text = rewriteProperties(markedText(spec), random)
    if (i % 2) text = `\uFEFF${text.replaceAll('\n', '\r\n')}`
    assert.deepEqual(parseExport(text), plain, text)
  }
  const folded = markedText({ title: 'a long title' }).replace('title: "a long title"', 'title: >-\n  a long\n  title')
  assert.equal(parseExport(folded).title, 'a long title')
  const quoted = markedText({ title: 'it is' }).replace('title: "it is"', "title: 'it''s'").replace('# it is\n', "# it's\n")
  assert.deepEqual([parseExport(quoted).title, parseExport(quoted).other], ["it's", []])
})

test('folded and restyled properties follow the YAML rules', () => {
  for (const file of RESTYLED) {
    const meeting = parseExport(file.text)
    assert.deepEqual([meeting.title, meeting.attendees, meeting.other], [file.title, file.attendees, []], file.text)
  }
})

test('a newer format number is read as far as possible and said', () => {
  const meeting = parseExport(markedText({ version: 3, decisions: ['go'] }))
  assert.deepEqual([meeting.newer, meeting.decisions, mayHoldMore(meeting)], [true, ['go'], true])
  const draft = buildDraft(meeting, { includeTranscript: false, t })
  assert.ok(draft.includes(t('dNewer')) && draft.endsWith(t('reqNewer')))
  assert.ok(!/no decisions|no to-dos/.test(draft))
})

test('without a format number a file is read the old way, and turned down with a reason', () => {
  const text = markedText({}).replace('deban_format: 1\n', '')
  assert.equal(parseExport(text), null)
  assert.equal(whyNotExport(text), 'noDate')
  assert.equal(parseExport(markedText({}).replace('deban_format: 1', 'deban_format: one')), null)
  assert.ok(parseExport(exportText({ date: '2026-01-01 10:00' })))
})

test('a start time that cannot be read is shown as written', () => {
  assert.deepEqual(['2026-13-45T99:99:00+09:00', 'soon'].map((start) => {
    const meeting = parseExport(markedText({ start }))
    return [meeting.date, meeting.dateOk]
  }), [['2026-13-45 99:99', false], ['soon', false]])
  const dayOnly = parseExport(markedText({}).replace(/^start: .*\n/m, ''))
  assert.deepEqual([dayOnly.date, dayOnly.dateOk], ['2026-04-01', true])
})

test('of two files of one meeting, only the moment Deban wrote them says which is later', () => {
  const copies = (...saved) => {
    const meetings = saved.map((value) => parseExport(markedText({ saved: value })))
    markCopies(meetings)
    return meetings.map((meeting) => meeting.copy)
  }
  // 19:00 in Tokyo is earlier than 11:00 in London: moments are compared, not texts.
  assert.deepEqual(copies('2026-04-01T19:00:00+09:00', '2026-04-01T11:00:00+00:00'), ['earlier', 'later'])
  assert.deepEqual(copies('2026-04-01T10:00:00+09:00', '2026-04-01T10:00:00+09:00'), ['unknown', 'unknown'])
  assert.deepEqual(copies('2026-04-01T10:00:00+09:00', null), ['unknown', 'unknown'])
  assert.deepEqual(copies('2026-04-01T10:00:00+09:00', '2026-04-02T10:00:00'), ['unknown', 'unknown'])
  assert.deepEqual(copies('2026-04-03T10:00:00+09:00', '2026-04-01T10:00:00+09:00', '2026-04-03T10:00:00+09:00'), ['later', 'earlier', 'later'])
  const alone = [parseExport(markedText({})), parseExport(exportText({ date: '2026-01-01 10:00' }))]
  markCopies(alone)
  assert.deepEqual(alone.map((meeting) => meeting.copy), [undefined, undefined])
})

test('the draft names the attendees as left out, and asks only for what brackets leave out', () => {
  const meeting = parseExport(markedText(spec))
  const draft = buildDraft(meeting, { includeTranscript: false, t })
  assert.ok(draft.includes('not in this draft: attendees, topics, transcript.'))
  assert.ok(!draft.includes('Speaker 2'))
  assert.ok(draft.includes('- Order the door (Mia Ono) (due: Friday)\n  Who follows up, if the brackets do not say: ____\n  By when, if the brackets do not say: ____'))
  assert.ok(draft.includes('- Ask about paint\n  Who follows up: ____\n  By when: ____'))
  assert.ok(draft.includes('written by an AI and can be wrong') && !draft.includes('or typed into the memo by me'))
  const added = toggleTranscript(draft.replace('Please help me', 'Kindly help me'), meeting, true, t)
  assert.ok(added.ok && !added.requestKept && added.text.includes('not in this draft: attendees, topics.'))
  for (const language of ['zh', 'ja']) {
    assert.ok(!/： /.test(buildDraft(meeting, { includeTranscript: false, t: translator(language) })), language)
  }
})

// Everything of a meeting that the page puts on screen.
const shown = (m) =>
  [
    m.title, m.memo, ...m.attendees, ...m.renamedHeadings, ...m.summary, ...m.decisions, ...m.todos.map((item) => item.text),
    ...m.topics.flatMap((topic) => [topic.title, ...topic.points]),
    ...m.transcript.flatMap((entry) => [entry.time, entry.speaker, entry.text, entry.translation]),
    ...m.other.flatMap((part) => [part.heading ?? '', ...part.lines])
  ].join('\n')

test('no line of many generated files with properties is lost, edited or not', () => {
  let other = 0
  for (const edits of [false, true]) {
    for (const seed of [1, 7, 20261225]) {
      for (const { name, text } of markedExports(1000, seed, { edits })) {
        const meeting = parseExport(text)
        const about = `seed ${seed} ${name}\n${text}`
        assert.ok(meeting, about)
        if (!edits) assert.deepEqual(meeting.other, [], about)
        other += meeting.other.length > 0
        // Names are written with look-alike characters where Markdown would read them.
        const page = shown(meeting)
        for (const mark of text.match(/q\d+q/g) ?? []) assert.ok(page.includes(mark), `${mark}: ${about}`)
      }
    }
  }
  assert.ok(other > 1500, `only ${other} files had something unrecognised`)
})
