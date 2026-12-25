import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editedExports, exportText, NAMED } from '../../dev/make-fixtures.mjs'
import { parseExport, whyNotExport } from '../../src/lib/export-parser.js'
import { SAMPLES } from '../../src/lib/sample.js'

test('reads every section of a full export', () => {
  const meeting = parseExport(exportText(NAMED['新产品发布准备会.md']))
  assert.equal(meeting.title, '新产品发布准备会')
  assert.equal(meeting.date, '2026-12-18 14:00')
  assert.equal(meeting.memo, '发布会前最后一次碰头。')
  assert.deepEqual(meeting.summary, ['发布日期确定', '价格页分两步做'])
  assert.deepEqual(meeting.decisions, ['发布日定在 1 月 20 日', '价格页先只做日文和英文'])
  assert.deepEqual(meeting.todos, [
    { done: false, text: '小林周五前出价格页初稿' },
    { done: false, text: '确认客服问答清单' }
  ])
  assert.equal(meeting.responses.length, 1)
  assert.match(meeting.responses[0], /Suggested reply/)
  assert.deepEqual(meeting.topics, [{ title: '发布日期', points: ['定在 1 月 20 日'] }])
  assert.equal(meeting.transcript.length, 3)
  assert.deepEqual(meeting.transcript[1], {
    time: '0:00:19',
    speaker: '小林',
    text: '1 月 20 日可以，价格页我周五前给初稿。',
    translation: 'January 20 works; I will draft the pricing page by Friday.'
  })
})

test('a byte order mark and CRLF line ends change nothing', () => {
  const text = exportText(NAMED['Vendor review.md'])
  assert.deepEqual(parseExport(`\uFEFF${text.replaceAll('\n', '\r\n')}`), parseExport(text))
})

const sections = (meeting) => meeting.other.map((part) => [part.heading, part.lines])

test('a heading of the app typed into the memo, followed by prose, is shown and not counted', () => {
  const meeting = parseExport(exportText(NAMED['headings and markup.md']))
  assert.equal(meeting.memo, 'My own list')
  assert.deepEqual(sections(meeting), [
    ['## Summary', ['not a real section']],
    ['## TODO', ['buy milk']]
  ])
  assert.ok(meeting.other.every((part) => part.maybeMemo))
  assert.deepEqual(meeting.summary, [])
  assert.deepEqual(meeting.todos, [])
  assert.equal(meeting.decisions.length, 2)
  assert.equal(meeting.transcript.length, 3)
  assert.equal(meeting.transcript[0].text, 'A line that goes on\n## Transcript\n## Decisions\nstill the same sentence.')
  assert.equal(meeting.headingsInTranscript, true)
})

test('two sections with one of the app’s headings both count, in order, and this is said', () => {
  const meeting = parseExport(
    exportText({
      title: 'x',
      date: '2026-01-01 10:00',
      memo: '## TODO\n\n- [ ] from my memo',
      summary: ['real summary'],
      todos: ['real to-do']
    })
  )
  assert.deepEqual(meeting.todos.map((item) => item.text), ['from my memo', 'real to-do'])
  assert.deepEqual(meeting.summary, ['real summary'])
  assert.equal(meeting.memo, '')
  assert.equal(meeting.disordered, true)
  assert.equal(parseExport(exportText(NAMED['新产品发布准备会.md'])).disordered, false)
})

test('what an edited export holds in another form is kept under its heading and never counted', () => {
  const text = [
    '# x (2026-01-01 10:00)', '', 'before any heading', '',
    '## Memo', '', 'note', '',
    '## 决定', '', '- 甲', '',
    '## Decisions', '', '- kept', '* starred', '1. numbered', '',
    '## TODO', '', '* starred to-do', '2) numbered to-do', '- no box', '',
    '## Next steps', '- call', '',
    '## Transcript', '', '**[0:00:01] A**: hello', '', 'a stray line', '', '## To-do', '- [ ] appended', ''
  ].join('\n')
  const meeting = parseExport(text)
  assert.equal(meeting.memo, 'note\n\n## 决定\n\n- 甲')
  assert.deepEqual(meeting.memoHeadings, ['决定'])
  assert.deepEqual(meeting.decisions, ['kept'])
  assert.deepEqual(meeting.todos, [])
  assert.deepEqual(sections(meeting), [
    [null, ['before any heading']],
    ['## Decisions', ['* starred', '1. numbered']],
    ['## TODO', ['* starred to-do', '2) numbered to-do', '- no box']],
    ['## Next steps', ['- call']],
    ['## Transcript', ['a stray line']],
    ['## To-do', ['- [ ] appended']]
  ])
  assert.deepEqual(meeting.other.map((part) => part.maybeMemo), [false, false, false, false, false, false])
  assert.equal(meeting.transcript.length, 1)
})

test('something put between two sentences does not count as a second transcript', () => {
  const meeting = parseExport('# x (2026-01-01 10:00)\n\n## Transcript\n\n**[1] A**: one\n\n## Note\nhm\n\n**[2] A**: two\n')
  assert.deepEqual(sections(meeting), [['## Note', ['hm']]])
  assert.equal(meeting.transcript.length, 2)
  assert.equal(meeting.disordered, false)
})

test('the memo keeps headings of its own, up to the app’s next heading', () => {
  const memo = '## Agenda\n\n- one\n\n### Later\n\n# Top'
  const meeting = parseExport(exportText({ date: '2026-01-01 10:00', memo, decisions: ['go'] }))
  assert.equal(meeting.memo, memo)
  assert.deepEqual(meeting.memoHeadings, ['Agenda', 'Later', 'Top'])
  assert.deepEqual([meeting.decisions, meeting.other], [['go'], []])
  // After a section of the app's, and without a memo, an unknown heading is not recognised.
  for (const text of [
    '# x (2026-01-01 10:00)\n\n## Memo\n\nm\n\n## Summary\n\n- s\n\n## Agenda\n- a\n\n## Transcript\n',
    '# x (2026-01-01 10:00)\n\n## Agenda\n- a\n\n## Transcript\n'
  ]) {
    const other = parseExport(text)
    assert.deepEqual([other.memoHeadings, sections(other)], [[], [['## Agenda', ['- a']]]], text)
  }
})

test('lists after a memo may have been typed there', () => {
  const read = (spec) => parseExport(exportText({ date: '2026-01-01 10:00', ...spec }))
  assert.equal(read({ memo: 'm', todos: ['t'] }).mayBeFromMemo, true)
  assert.equal(read({ memo: 'm', summary: ['s'] }).mayBeFromMemo, false)
  assert.equal(read({ todos: ['t'], decisions: ['d'] }).mayBeFromMemo, false)
})

test('a section heading with nothing under it is still shown', () => {
  const meeting = parseExport('# x (2026-01-01 10:00)\n\n## Decisions\n\n## Transcript\n')
  assert.deepEqual(sections(meeting), [['## Decisions', []]])
})

test('a date that does not exist is marked as one', () => {
  for (const [date, ok] of [['2026-13-45 99:99', false], ['2026-02-29 10:00', false], ['2028-02-29 10:00', true], ['2026-12-31 24:00', false]]) {
    assert.equal(parseExport(`# x (${date})\n\n## Transcript\n`).dateOk, ok, date)
  }
})

test('says why a Markdown file is not an export', () => {
  assert.equal(whyNotExport('# Notes\n\nHello'), 'noDate')
  assert.equal(whyNotExport('# Plan (2026-01-01 10:00)\n\nNo transcript here'), 'noTranscript')
})

// Everything of a meeting that the page puts on screen.
const shown = (m) =>
  [
    m.title, m.memo, ...m.summary, ...m.decisions, ...m.todos.map((item) => item.text), ...m.responses,
    ...m.topics.flatMap((topic) => [topic.title, ...topic.points]),
    ...m.transcript.flatMap((entry) => [entry.time, entry.speaker, entry.text, entry.translation]),
    ...m.other.flatMap((part) => [part.heading ?? '', ...part.lines])
  ].join('\n')

test('no line of many generated and edited files is lost', () => {
  const headings = { '## Summary': 'summary', '## Decisions': 'decisions', '## TODO': 'todos', '## Response Opportunities': 'responses', '## Topics': 'topics' }
  let read = 0
  for (const seed of [1, 7, 20261225]) {
    for (const { name, text } of editedExports(2000, seed)) {
      const meeting = parseExport(text)
      // Not listed at all is notice enough: the file is named, with the reason.
      if (!meeting) continue
      read += 1
      const page = shown(meeting)
      for (const line of text.split('\n')) {
        for (const mark of line.match(/q\d+q/g) ?? []) assert.ok(page.includes(mark), `seed ${seed} ${name}: ${line}\n${text}`)
        const key = headings[line]
        if (key) assert.ok(meeting[key].length > 0 || meeting.other.some((part) => part.heading === line) || meeting.transcript.some((e) => e.text.includes(line) || e.translation.includes(line)), `seed ${seed} ${name}: ${line}\n${text}`)
      }
      for (const line of meeting.memo.split('\n')) {
        const own = /^#{1,6}[ \t]+(.*?)\s*$/.exec(line)
        if (own && !headings[line.trimEnd()] && !['## Memo', '## Transcript'].includes(line.trimEnd())) {
          assert.ok(meeting.memoHeadings.includes(own[1]), `seed ${seed} ${name}: ${line}\n${text}`)
        }
      }
      // A line in another list form is never counted.
      for (const item of [...meeting.decisions, ...meeting.todos.map((t) => t.text), ...meeting.summary]) {
        assert.ok(!/^(?:[*+]|\d+[.)]) /m.test(item), `seed ${seed} ${name}: ${item}`)
      }
    }
  }
  assert.ok(read > 5500, `only ${read} files were read`)
})

test('keeps multi-line items together', () => {
  const meeting = parseExport(exportText({ date: '2026-01-01 10:00', todos: ['first line\nsecond line'] }))
  assert.equal(meeting.title, 'Meeting')
  assert.deepEqual(meeting.todos, [{ done: false, text: 'first line\nsecond line' }])
})

test('an empty title is accepted', () => {
  assert.equal(parseExport('#  (2026-01-01 10:00)\n\n## Transcript\n').title, '')
})

test('other Markdown is not an export', () => {
  for (const text of ['', '# Notes\n\nHello', '# Plan (2026-01-01 10:00)\n\nNo transcript here', '## Transcript\n']) {
    assert.equal(parseExport(text), null, JSON.stringify(text))
  }
})

test('characters that hide or reorder text are removed', () => {
  const meeting = parseExport('# a\u202Eb\u200Bc\u001b[31m (2026-01-01 10:00)\n\n## Transcript\n')
  assert.equal(meeting.title, 'abc[31m')
})

test('each sample reads as a meeting with decisions, to-dos and a transcript', () => {
  for (const [language, text] of Object.entries(SAMPLES)) {
    const meeting = parseExport(text)
    assert.equal(meeting.decisions.length, 2, language)
    assert.equal(meeting.todos.length, 2, language)
    assert.equal(meeting.transcript.length, 5, language)
  }
})

test('an export nobody has edited has nothing unrecognised', () => {
  const clean = Object.entries(NAMED).filter(([name]) => name !== 'headings and markup.md')
  for (const text of [...clean.map(([, spec]) => exportText(spec)), ...Object.values(SAMPLES)]) {
    const meeting = parseExport(text)
    assert.deepEqual([meeting.other, meeting.disordered, meeting.headingsInTranscript], [[], false, false], meeting.title)
  }
})
