// Reads the Markdown of Deban Meeting. Files that state a `deban_format` go to marked-format.js.
// This file reads all others: what `export_md` produces in https://github.com/debanhq/deban-meeting (v1.0.2):
// a title line, then optional sections in a fixed order, then the transcript. Each section is a
// heading, an empty line and its items; each sentence of the transcript is followed by an empty line.
//
// Only that form is recognised. Every other line is kept, with the heading it stood under, in `other`.
// The memo is the exception: it is free Markdown, so a heading of its own stays part of it.

import { formatOf, parseMarked, readProperties } from './marked-format.js'

const TITLE_LINE = /^#[ \t]+(.*?)\s*\((\d{4}-\d{2}-\d{2} \d{2}:\d{2})\)\s*$/
export const ENTRY_LINE = /^\*\*\[([^\]]*)\] (.*?)\*\*:(?: (.*))?$/
export const HEADING = /^#{1,6}(?:[ \t]|$)/
// A box belongs to a to-do, wherever it has ended up.
export const BOXED = /^\[[ xX]\]/
// A writer puts the entries of these lists one under another, so anything after an empty line that
// follows them may belong to a section whose heading or marker is gone.
export const LISTS = ['summary', 'decisions', 'todos']
// A list marker at the start of a line begins something new; it is never the rest of an item.
const MARKER = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/

// In export order. `item` is the form of the first line of one entry.
const SECTIONS = {
  '## Memo': { key: 'memo', rank: 0 },
  '## Summary': { key: 'summary', rank: 1, item: /^- (.*)$/ },
  '## Decisions': { key: 'decisions', rank: 2, item: /^- (.*)$/ },
  '## TODO': { key: 'todos', rank: 3, item: /^- \[([ xX])\] (.*)$/ },
  '## Response Opportunities': { key: 'responses', rank: 4, item: /^- ((?:🔴|🟡).*)$/u },
  '## Topics': { key: 'topics', rank: 5, item: /^- (.*)$/ },
  '## Transcript': { key: 'transcript', rank: 6 }
}

/** Removes characters that are invisible, reorder text on screen or drive a terminal. */
export function cleanText(text) {
  return text
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '')
}

function nextFilled(lines, from) {
  for (let i = from; i < lines.length; i++) {
    if (lines[i].trim() !== '') return lines[i]
  }
  return null
}

const startsTranscript = (lines, at) => {
  const next = nextFilled(lines, at + 1)
  return next === null || ENTRY_LINE.test(next)
}

// The heading of the transcript: the first one that sentences follow, else the last one.
function findTranscriptHeading(lines, from) {
  let last = -1
  for (let i = from; i < lines.length; i++) {
    if (lines[i].trimEnd() !== '## Transcript') continue
    if (startsTranscript(lines, i)) return i
    last = i
  }
  return last
}

/** Whether `text` is a real moment, written as YYYY-MM-DD HH:MM. */
export function isDate(text) {
  const [year, month, day, hour, minute] = text.split(/[- :]/).map(Number)
  const date = new Date(Date.UTC(2000, month - 1, day))
  date.setUTCFullYear(year)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day && hour < 24 && minute < 60
}

function readBody(lines, from, transcriptAt, meeting) {
  // `part` is where the lines being read belong.
  let part = { key: 'none', heading: null, stray: [], maybeMemo: false }
  let memo = []
  let gap = false
  let item = null
  let lastRank = -1
  let listed = false
  let heard = false
  let memoSeen = false

  // Lines that are not in the app's form, under the heading they stood under.
  const close = () => {
    if (part.key === 'memo') {
      const text = memo.join('\n').trim()
      if (text) {
        meeting.memo += `${meeting.memo ? '\n\n' : ''}${text}`
        part.filled = true
      }
      memo = []
    }
    // Sentences going on after something else are not a second transcript.
    if (part.filled && !part.resumed) {
      const { rank } = SECTIONS[part.heading]
      if (rank <= lastRank) meeting.disordered = true
      lastRank = rank
    }
    const emptyHeading = part.heading && !part.filled && part.key !== 'transcript'
    if (part.stray.length > 0 || emptyHeading) {
      const said = part.key === 'transcript' && { transcript: true }
      meeting.other.push({ heading: part.heading, lines: part.stray, maybeMemo: part.maybeMemo, ...said })
    }
  }

  const open = (key, heading) => {
    close()
    const afterMemo = lastRank === 0 || part.key === 'memo' || part.maybeMemo
    part = { key, heading, stray: [], filled: false, maybeMemo: Boolean(afterMemo) && !listed && key !== 'memo' && key !== 'transcript' }
    gap = false
    item = null
  }

  for (let i = from; i < lines.length; i++) {
    const line = lines[i]
    const blank = line.trim() === ''

    if (part.key === 'transcript' || (heard && ENTRY_LINE.test(line))) {
      const match = ENTRY_LINE.exec(line)
      if (match) {
        if (part.key !== 'transcript') {
          open('transcript', '## Transcript')
          part.resumed = true
        }
        item = { time: match[1], speaker: match[2], text: match[3] ?? '', translation: '' }
        meeting.transcript.push(item)
        part.filled = true
        gap = false
        continue
      }
      if (blank) {
        gap = true
        continue
      }
      // The app puts an empty line after every sentence. Without one, a line that only looks like
      // a heading cannot be told from the rest of what was said.
      if (item && !gap) {
        if (HEADING.test(line)) meeting.headingsInTranscript = true
        if (line.startsWith('> ')) item.translation += (item.translation ? '\n' : '') + line.slice(2)
        else if (item.translation) item.translation += `\n${line}`
        else item.text += `\n${line}`
        continue
      }
      if (!HEADING.test(line)) {
        part.stray.push(line)
        item = null
        continue
      }
    }

    if (HEADING.test(line) && !(part.key === 'topics' && line.startsWith('### '))) {
      const heading = line.trimEnd()
      const section = SECTIONS[heading]
      // Between "## Memo" and the app's next heading, any other heading is the memo's own.
      if (!section && part.key === 'memo') {
        meeting.memoHeadings.push(heading.replace(/^#+[ \t]*/, '') || heading)
        memo.push(line)
        continue
      }
      memoSeen ||= section?.key === 'memo'
      const transcript = section?.key === 'transcript'
      if (transcript && i !== transcriptAt && !startsTranscript(lines, i)) open('none', heading)
      else open(section?.key ?? 'none', heading)
      if (part.key === 'transcript') heard = true
      continue
    }

    if (part.key === 'memo') {
      memo.push(line)
      continue
    }
    if (blank) {
      gap = true
      continue
    }
    part.closed ||= gap && part.counted && LISTS.includes(part.key)
    if (part.closed) {
      part.stray.push(line.trimEnd())
      item = null
      continue
    }
    if (part.key === 'topics' && line.startsWith('### ')) {
      meeting.topics.push({ title: line.slice(4).trim(), points: [] })
      part.filled = listed = true
      item = null
      gap = false
      continue
    }
    const section = SECTIONS[part.heading]
    const topic = part.key === 'topics' ? meeting.topics.at(-1) : null
    const found = part.key === 'none' || (part.key === 'topics' && !topic) ? null : section.item.exec(line)
    const boxed = (part.key === 'summary' || part.key === 'decisions') && BOXED.test(found?.[1].trim() ?? '')
    const match = boxed ? null : found
    if (match && match.at(-1).trim()) {
      part.maybeMemo = false
      part.counted = true
      if (part.key === 'topics') {
        topic.points.push(match[1].trim())
        item = { list: topic.points }
      } else if (part.key === 'todos') {
        meeting.todos.push({ done: match[1] !== ' ', text: match[2].trim() })
        item = { list: meeting.todos, field: 'text' }
      } else {
        meeting[part.key].push(match[1].trim())
        item = { list: meeting[part.key] }
      }
      // A list typed into the memo under a heading of the app's looks the same as the app's own.
      if (memoSeen && (part.key === 'decisions' || part.key === 'todos')) meeting.mayBeFromMemo = true
      part.filled = listed = true
      gap = false
    } else if (item && !gap && !MARKER.test(line) && !ENTRY_LINE.test(line)) {
      const at = item.list.length - 1
      if (item.field) item.list[at].text += `\n${line.trimEnd()}`
      else item.list[at] += `\n${line.trimEnd()}`
    } else {
      part.stray.push(line.trimEnd())
      item = null
    }
  }
  close()
}

const firstFilled = (lines) => lines.findIndex((line) => line.trim() !== '')

const LISTED = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\S/m

/**
 * Lines written like sentences of the transcript belong to it wherever they stand, outside the memo:
 * they are set apart, with the translation lines that follow, so that they go where it goes.
 */
export function gatherSentences(meeting) {
  meeting.other = meeting.other.flatMap((part) => {
    if (part.transcript) return [part]
    const kept = []
    const said = []
    let spoken = false
    for (const line of part.lines) {
      spoken = ENTRY_LINE.test(line) || (spoken && line.startsWith('> '))
      ;(spoken ? said : kept).push(line)
    }
    if (said.length === 0) return [part]
    const apart = { heading: part.heading, lines: said, maybeMemo: part.maybeMemo, transcript: true, elsewhere: true }
    return kept.length > 0 ? [{ ...part, lines: kept }, apart] : [apart]
  })
  const sentences = meeting.other.some((part) => part.transcript && part.lines.some((line) => ENTRY_LINE.test(line)))
  meeting.sentencesNoSection = !meeting.transcriptSection && sentences
  meeting.sentencesOutside = meeting.transcriptSection && meeting.other.some((part) => part.elsewhere)
  // In the memo they are the person's own text, and only pointed out.
  meeting.memoSentences = meeting.memo.split('\n').some((line) => ENTRY_LINE.test(line))
}

/** A meeting with nothing in it yet. Both readers fill the same one. */
export function emptyMeeting({ title, date, dateOk }) {
  return {
    title,
    date,
    dateOk,
    memo: '',
    summary: [],
    decisions: [],
    todos: [],
    responses: [],
    topics: [],
    transcript: [],
    // Lines that are not in the form of their section, each with where they stood.
    other: [],
    // Headings of the memo's own, without their marks. What follows them is memo, whatever it says.
    memoHeadings: [],
    // There are decisions or to-dos after "## Memo", so some may have been typed there.
    mayBeFromMemo: false,
    // A heading of the app's appears twice or out of its order.
    disordered: false,
    headingsInTranscript: false,
    // The rest is only ever stated by a file with properties.
    renamedHeadings: [],
    // No transcript section was found, or parts of it were not in its form.
    transcriptUnread: false,
    // The memo may hold decisions or to-dos, or sentences, whose marker is gone.
    memoMayHold: false,
    memoSentences: false,
    // The earlier form: a list in the memo, and no decisions or to-dos.
    memoList: false,
    // Whether there is a transcript section, and whether sentences stand without it or outside it.
    transcriptSection: true,
    sentencesNoSection: false,
    sentencesOutside: false,
    attendees: [],
    debanId: '',
    savedAt: '',
    // Written by a version of the format this reader does not know.
    newer: false
  }
}

/** The meeting in `raw`, or null when it is not a Deban Meeting export. */
export function parseExport(raw) {
  const lines = cleanText(raw).split('\n')
  if (formatOf(readProperties(lines)) > 0) {
    // In a file of marked sections each entry is one line, and these two characters do not end one.
    const marked = cleanText(raw.replace(/[\u2028\u2029]/g, ' ')).split('\n')
    return parseMarked(marked, readProperties(marked))
  }
  const first = firstFilled(lines)
  if (first < 0) return null
  const head = TITLE_LINE.exec(lines[first])
  if (!head) return null
  const transcriptAt = findTranscriptHeading(lines, first + 1)
  if (transcriptAt < 0) return null
  const meeting = emptyMeeting({ title: head[1].trim(), date: head[2], dateOk: isDate(head[2]) })
  readBody(lines, first + 1, transcriptAt, meeting)
  gatherSentences(meeting)
  meeting.memoList = meeting.decisions.length + meeting.todos.length === 0 && LISTED.test(meeting.memo)
  return meeting
}

/** Why `parseExport` turned `raw` down: 'noDate' or 'noTranscript'. */
export function whyNotExport(raw) {
  const lines = cleanText(raw).split('\n')
  const first = firstFilled(lines)
  return first >= 0 && TITLE_LINE.test(lines[first]) ? 'noTranscript' : 'noDate'
}

/** Whether there may be decisions or to-dos that the lists do not show. */
export const mayHoldMore = (meeting) => meeting.other.length > 0 || meeting.headingsInTranscript || meeting.newer

/** Whether the lists may miss something, so that no number of them is said to be none. */
export const listsMayMiss = (meeting) => mayHoldMore(meeting) || meeting.memoMayHold
