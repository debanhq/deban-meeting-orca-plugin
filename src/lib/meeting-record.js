// A recorded meeting as words to be copied: plain text, the name and time first, then what was asked
// for. The words under a to-do come from the transcript alone, never from what was made of it.
import { oneLine } from './text.js'

const two = (n) => String(Math.floor(n)).padStart(2, '0')

export const meetingTime = (seconds) => {
  const whole = Math.max(0, Math.floor(seconds || 0))
  return `${two(whole / 3600)}:${two((whole % 3600) / 60)}:${two(whole % 60)}`
}

// The time of day on this computer's clock.
export const clockTime = (seconds) => {
  const at = new Date(seconds * 1000)
  return `${two(at.getHours())}:${two(at.getMinutes())}`
}

/** The line that stands where a meeting was paused. A pause with no end is still on, or Deban went during it. */
export function pauseWords(pause, t) {
  const from = clockTime(pause.from)
  if (!Number.isFinite(pause.to)) return t('pausedFrom', from)
  const to = clockTime(pause.to)
  // Within one minute the two times would read the same: how long it was is said instead.
  if (from === to && pause.to - pause.from < 60) return t('pausedFor', Math.max(1, Math.round(pause.to - pause.from)))
  return t('pausedBetween', from, to)
}

// The clock of this computer, as the person saw it.
export const dayAndTime = (seconds) => {
  const at = new Date(seconds * 1000)
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`
}

/**
 * Each item of a summary, a list of decisions or of to-dos, with the line it rests on: the one Deban
 * names by `uid`, or null.
 */
export function withLines(items, lines) {
  const byId = new Map(lines.map((line) => [line.id, line]))
  return items
    .map((item) => ({ text: oneLine(item?.text).replace(/\s+/g, ' ').trim(), line: byId.get(item?.uid) ?? null }))
    .filter((item) => item.text)
    .map((item, index) => ({ ...item, index }))
}

// The names are Deban's, the one for "unsure" too.
const who = (line, t) => oneLine(line.speaker || (line.unsure ? t('live_unsure') : line.self ? t('live_me') : t('recNoSpeaker')))

const listed = (title, items) => [`## ${title}`, '', ...items.map((item) => `- ${item.text}`)]

// A to-do with the words it rests on, who said them and when.
const todoLines = (item, t) => [
  `- ${item.text}`,
  item.line ? `  ${t('restsOn', oneLine(item.line.text), who(item.line, t), meetingTime(item.line.at))}` : `  ${t('notInRecord')}`
]

// Each pause goes after the last line that began no later than it did.
function transcript(meeting, lines, t) {
  const out = [`## ${t('transcriptHeading')}`, '']
  const pauses = (meeting.pauses ?? []).map((pause) => ({ pause, under: lines.findLastIndex((line) => line.at <= pause.at) }))
  const paused = (under) => {
    for (const each of pauses) if (each.under === under) out.push(pauseWords(each.pause, t))
  }
  paused(-1)
  lines.forEach((line, at) => {
    out.push(`[${meetingTime(line.at)}] ${who(line, t)}: ${oneLine(line.text)}`)
    paused(at)
  })
  return out
}

/**
 * What is copied. `parts` names what goes in: summary, decisions, todos, transcript. `notes` are
 * sentences about what is lacking, said under the time.
 */
export function copiedText({ meeting, lines, summary = [], decisions = [], todos = [], parts, notes = [] }, t) {
  const out = [oneLine(meeting.title).trim() || t('live_button')]
  if (meeting.startedAt) out.push(dayAndTime(meeting.startedAt))
  for (const note of notes) out.push(note)
  const add = (lines_) => out.push('', ...lines_)
  if (parts.includes('summary') && summary.length) add(listed(t('sum_summary'), summary))
  if (parts.includes('decisions') && decisions.length) add(listed(t('sum_decisions'), decisions))
  if (parts.includes('todos') && todos.length) add([`## ${t('sum_todos')}`, '', ...todos.flatMap((item) => todoLines(item, t))])
  if (parts.includes('transcript') && lines.length) add(transcript(meeting, lines, t))
  return out.join('\n') + '\n'
}
