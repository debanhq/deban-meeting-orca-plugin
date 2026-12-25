// Reads the Markdown of format version 1: properties between two "---" lines, among them
// `deban_format`, and then one marker line above each section.
//
// Only that form is recognised. Every other line is kept in `other`, apart from the title line and
// the eight sentences a writer puts above the first marker.
import { BOXED, cleanText, emptyMeeting, ENTRY_LINE, gatherSentences, HEADING, isDate, LISTS } from './export-parser.js'

const SECTION_MARK = /^<!\-\- deban:([a-z_]+) \-\->$/

const NOTES = new Set([
  'Deban Meeting が保存したファイルです。録音と声紋は含みません。',
  'このファイルを編集すると、Deban Meeting は上書きせず、更新を別のファイルに保存します。',
  '本文件由 Deban Meeting 保存，不含录音和声纹。',
  '您改过这个文件以后，Deban Meeting 不会覆盖它，更新内容会另存为新文件。',
  '本檔案由 Deban Meeting 儲存，不含錄音和聲紋。',
  '您修改這個檔案後，Deban Meeting 不會覆寫它，更新的內容會另存成新檔案。',
  'Saved by Deban Meeting. This file contains no recording and no voiceprints.',
  'If you edit this file, Deban Meeting will not overwrite it; updates go to a new file.'
])

// The headings a writer puts under each marker: Japanese, Chinese, traditional Chinese, English.
const SUBHEADINGS = {
  memo: ['メモ', '笔记', '筆記', 'Notes'],
  summary: ['会議まとめ', '总结', '總結', 'Summary'],
  decisions: ['決定事項', '决定事项', '決定事項', 'Decisions'],
  todos: ['TODO', '待办事项', '待辦事項'],
  topics: ['トピック要約', '话题总结', '話題總結', 'Topics'],
  transcript: ['文字起こし', '逐字稿', 'Transcript']
}

// ---- Properties -------------------------------------------------------------

// A key starts in the first column; a colon and a space end it.
const PROPERTY = /^([^\s#-][^:]*):(?:[ \t]+(.*?))?[ \t]*$/

/**
 * The properties at the top of `lines`, or null when there are none. A note program may have written
 * them again, so each value keeps its first line and whatever stands indented under it.
 */
export function readProperties(lines) {
  if (lines[0]?.trimEnd() !== '---') return null
  const end = lines.findIndex((line, at) => at > 0 && line.trimEnd() === '---')
  if (end < 0) return null
  const values = new Map()
  const stray = []
  for (let at = 1; at < end; ) {
    const line = lines[at++]
    const pair = PROPERTY.exec(line)
    if (!pair) {
      if (line.trim() && !/^\s*#/.test(line)) stray.push(line.trimEnd())
      continue
    }
    const more = []
    while (at < end && (!lines[at].trim() || /^[ \t]/.test(lines[at]) || lines[at].startsWith('- '))) more.push(lines[at++])
    while (more.length > 0 && !more.at(-1).trim()) more.pop()
    values.set(scalar(pair[1]), { first: (pair[2] ?? '').trim(), more })
  }
  return { values, stray, end }
}

// What YAML's escapes in double quotes stand for; any other character stands for itself.
const ESCAPES = { 0: '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' }

function unquoted(text) {
  const double = /^"([\s\S]*)"$/.exec(text)
  if (double) {
    return double[1].replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[\s\S])/g, (all, code) => {
      if (code.length === 1) return Object.hasOwn(ESCAPES, code) ? ESCAPES[code] : code
      const point = parseInt(code.slice(1), 16)
      return point <= 0x10ffff ? String.fromCodePoint(point) : all
    })
  }
  const single = /^'([\s\S]*)'$/.exec(text)
  return single ? single[1].replaceAll("''", "'") : text
}

// Escapes are undone after the file was cleaned, so each value is cleaned again: one line, without
// control characters or invisible ones that turn the direction of text.
const scalar = (text) => cleanText(unquoted(text.trim()).replace(/[\t\n\r\u0085\u2028\u2029]+/g, ' '))

// A value over several lines: a line break reads as a space, an empty line as a break, and in double
// quotes a last backslash joins the lines.
function folded(first, more) {
  let text = first
  let breaks = 0
  for (const line of more) {
    if (!line.trim()) {
      breaks++
      continue
    }
    const backslashes = text.length - text.replace(/\\+$/, '').length
    if (first.startsWith('"') && backslashes % 2 && !breaks) text = text.slice(0, -1) + line.trimStart()
    else {
      text = text.replace(/[ \t]+$/, '') + (breaks ? '\n'.repeat(breaks) : ' ') + line.trim()
      breaks = 0
    }
  }
  return text
}

const FLOW_ITEM = /\s*("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+)\s*(?:,|$)/g
const indentOf = (line) => line.length - line.trimStart().length

/** A property as text, or as a list of texts. */
function valueOf({ first, more } = { first: '', more: [] }) {
  if (!first && /^-(?:\s|$)/.test(more[0]?.trim() ?? '')) {
    const dash = indentOf(more[0])
    const items = []
    for (const line of more) {
      if (indentOf(line) === dash && line.trimStart().startsWith('-')) items.push({ first: line.trimStart().slice(1).trim(), more: [] })
      else items.at(-1)?.more.push(line)
    }
    return items.map(valueOf).flat().filter(Boolean)
  }
  // Under ">" or "|" the value is the lines below; on one line of its own the two read alike.
  if (/^[>|][+-]?\d?[+-]?$/.test(first)) {
    return cleanText(folded(more[0]?.trim() ?? '', more.slice(1)).replace(/[\t\n\r\u0085\u2028\u2029]+/g, ' '))
  }
  const text = first ? folded(first, more) : folded(more[0]?.trim() ?? '', more.slice(1))
  if (text.startsWith('[') && text.endsWith(']')) {
    return [...text.slice(1, -1).matchAll(FLOW_ITEM)].map((item) => scalar(item[1])).filter(Boolean)
  }
  return scalar(text)
}

const textOf = (properties, key) => {
  const value = valueOf(properties?.values.get(key))
  return Array.isArray(value) ? '' : value
}

/** The format number the properties state, or 0. */
export function formatOf(properties) {
  const number = textOf(properties, 'deban_format')
  return /^\d+$/.test(number) ? Number(number) : 0
}

// ---- Sections ---------------------------------------------------------------

// The start time as the file writes it: nothing is moved to another time zone.
function moment(start, day) {
  const full = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(start)
  if (full) {
    const date = `${full[1]} ${full[2]}`
    return { date, dateOk: isDate(date) }
  }
  if (start) return { date: start, dateOk: false }
  return { date: day || '—', dateOk: /^\d{4}-\d{2}-\d{2}$/.test(day) && isDate(`${day} 00:00`) }
}

// What would read as a heading, or in a summary or a decision as a box, is written behind one more
// backslash.
const unescaped = (text) => (/^\\+#/.test(text) ? text.slice(1) : text)
const unescapedPoint = (text) => (/^\\+(?:#|\[[ xX]\])/.test(text) ? text.slice(1) : text)

const withoutBlankEdges = (lines) => lines.join('\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '').trimEnd()

function readSection(key, lines, meeting, stray) {
  let entry = null
  let listed = false
  let gap = false
  let closed = false
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line === '') {
      entry = null
      gap = listed
      continue
    }
    // A writer never puts a "## " line inside a section: what follows one is not counted.
    closed ||= line.startsWith('## ') || (gap && LISTS.includes(key))
    if (closed) {
      stray.push(line)
      continue
    }
    const item = line.startsWith('- ') ? line.slice(2).trim() : ''
    if ((key === 'summary' || key === 'decisions') && item && !BOXED.test(item)) {
      meeting[key].push(unescapedPoint(item))
      listed = true
      continue
    }
    if (key === 'todos') {
      const todo = /^- \[([ xX])\] (.*)$/.exec(line)
      if (todo && todo[2].trim()) {
        meeting.todos.push({ done: todo[1] !== ' ', text: unescaped(todo[2].trim()) })
        listed = true
        continue
      }
    }
    if (key === 'topics') {
      if (line.startsWith('### ')) {
        meeting.topics.push({ title: unescaped(line.slice(4).trim()), points: [] })
        continue
      }
      if (item && meeting.topics.length > 0) {
        meeting.topics.at(-1).points.push(unescaped(item))
        continue
      }
    }
    if (key === 'transcript') {
      const said = ENTRY_LINE.exec(line)
      if (said) {
        entry = { time: said[1], speaker: said[2], text: said[3] ?? '', translation: '' }
        meeting.transcript.push(entry)
        continue
      }
      if (line.startsWith('> ') && entry) {
        entry.translation += (entry.translation ? '\n' : '') + unescaped(line.slice(2))
        continue
      }
    }
    stray.push(line)
  }
}

// Where the transcript's marker is gone, its heading still says where the transcript begins.
function ofTranscript(part) {
  const at = part.lines.findIndex((line) => line.startsWith('## ') && SUBHEADINGS.transcript.includes(line.slice(3).trim()))
  if (part.transcript || at < 0) return [part]
  const before = at > 0 ? [{ ...part, lines: part.lines.slice(0, at) }] : []
  return [...before, { heading: part.lines[at], lines: part.lines.slice(at + 1), transcript: true }]
}

// What the memo may have taken in when a marker under it is gone: boxes where no to-do is counted,
// and a list after two empty lines, which is what is left where a marker and its heading stood.
function memoMayHold(meeting) {
  const boxes = /^[ \t]*[-*+] \[[ xX]\]/m.test(meeting.memo)
  const taken = /\n[ \t]*\n[ \t]*\n[ \t]*(?:[-*+]|\d+[.)])[ \t]/.test(meeting.memo)
  return (boxes && meeting.todos.length === 0) || taken
}

/** The meeting in `lines`, whose properties state a format number. */
export function parseMarked(lines, properties) {
  const value = (key) => textOf(properties, key)
  const title = value('title')
  const meeting = emptyMeeting({ title, ...moment(value('start'), value('date')) })
  meeting.newer = formatOf(properties) > 1
  meeting.debanId = value('deban_id')
  meeting.savedAt = value('saved_at')
  meeting.attendees = [valueOf(properties.values.get('attendees'))].flat().filter(Boolean)

  const before = [...properties.stray]
  const blocks = []
  let titled = false
  for (const line of lines.slice(properties.end + 1)) {
    const end = line.trimEnd()
    const marker = SECTION_MARK.exec(end)
    if (marker) blocks.push({ key: marker[1], marker: end, body: [] })
    else if (blocks.length > 0) blocks.at(-1).body.push(line)
    else if (!titled && end === `# ${title}`) titled = true
    else if (end !== '' && !(end.startsWith('> ') && NOTES.has(end.slice(2)))) before.push(end)
  }
  if (before.length > 0) meeting.other.push({ heading: null, lines: before })

  const memo = []
  meeting.transcriptSection = blocks.some(({ key }) => key === 'transcript')
  meeting.transcriptUnread = !meeting.transcriptSection
  for (const { key, marker, body } of blocks) {
    let rest = body
    let heading = null
    const first = body.findIndex((line) => line.trim() !== '')
    const words = first >= 0 && body[first].startsWith('## ') ? body[first].slice(3).trim() : null
    const known = Object.hasOwn(SUBHEADINGS, key) ? SUBHEADINGS[key] : []
    // The heading stands directly under its marker. A "## " line further down that is not one of the
    // writer's is what somebody wrote, where the heading itself has been deleted.
    if (words !== null && (first === 0 || known.includes(words) || known.length === 0)) {
      heading = body[first].trimEnd()
      rest = body.slice(first + 1)
    }
    if (!Object.hasOwn(SUBHEADINGS, key)) {
      const lines = [heading, ...rest.map((line) => line.trimEnd())].filter(Boolean)
      meeting.other.push({ heading: marker, lines })
      continue
    }
    // Reading does not depend on the heading's words. Changed ones are named, not read as content.
    if (heading !== null && !known.includes(words)) meeting.renamedHeadings.push(words)
    if (key === 'memo') {
      const text = withoutBlankEdges(rest)
      if (text) memo.push(text)
      continue
    }
    const stray = []
    readSection(key, rest, meeting, stray)
    if (key === 'transcript' && stray.length > 0) meeting.transcriptUnread = true
    if (stray.length > 0) {
      // Named by the heading a reader of the file sees, or by the marker where there is none.
      meeting.other.push({ heading: heading ?? marker, lines: stray, ...(key === 'transcript' && { transcript: true }) })
    }
  }
  meeting.other = meeting.other.flatMap(ofTranscript)
  meeting.memo = memo.join('\n\n')
  meeting.memoHeadings = meeting.memo
    .split('\n')
    .filter((line) => HEADING.test(line))
    .map((line) => line.trimEnd().replace(/^#+[ \t]*/, '') || line.trim())
  gatherSentences(meeting)
  meeting.memoMayHold = memoMayHold(meeting)
  return meeting
}
