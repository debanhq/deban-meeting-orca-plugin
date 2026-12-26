// Builds the task draft. It stands alone: an agent that gets it cannot see the panel or the files.
// Text from a meeting is someone else's text, so it stays inside <meeting-record> and cannot close it.
import { mayHoldMore } from './export-parser.js'

export const RECORD_OPEN = '<meeting-record>'
export const RECORD_CLOSE = '</meeting-record>'

// Characters that show nothing and can stand between the letters of a tag without being seen.
const UNSEEN = /^[\s\p{Cc}\p{Cf}\p{Mn}\p{Me}\p{Default_Ignorable_Code_Point}]$/u

// The next characters after `from` that show something, however many unseen ones stand between.
function seen(text, from, count) {
  let out = ''
  for (let i = from; i < text.length && out.length < count; ) {
    const character = String.fromCodePoint(text.codePointAt(i))
    if (!UNSEEN.test(character)) out += character
    i += character.length
  }
  return out
}

// After a "<": a slash of any look-alike form, or the block's own name.
function looksLikeTag(text, from) {
  const tail = seen(text, from, 24).normalize('NFKC').toLowerCase()
  return /^[/\\\u2044\u2215\u29F8]/.test(tail) || /^meeting[-_.\u2010-\u2015]*record/.test(tail)
}

/** Replaces the "<" of anything that reads like a closing tag or another record block. */
export function neutralize(text) {
  return text.replace(/(<|＜|﹤|&lt;|&#0*60;|&#x0*3c;)/giu, (mark, _group, offset) =>
    looksLikeTag(text, offset + mark.length) ? '‹' : mark
  )
}

export const hasDecisionsOrTodos = (meeting) =>
  meeting.decisions.length > 0 || meeting.todos.length > 0

const indent = (text) => text.replace(/\n/g, '\n  ')

// Lines of the transcript section that are not sentences belong to the transcript all the same.
const unread = (meeting) => meeting.other.filter((part) => part.transcript)
export const hasTranscript = (meeting) => meeting.transcript.length > 0 || unread(meeting).length > 0

/** The transcript as it goes into the draft, or '' when the meeting has none. */
export function transcriptBlock(meeting, t) {
  const lines = meeting.transcript.map((entry) => {
    // An imported file may give a time without a name, or a name without a time. Where it gives no
    // name the line says so, so that it is not read as the person above still speaking.
    const speaker = entry.speaker || (meeting.imported ? t('recNoSpeaker') : '')
    const head = `${entry.time ? `[${entry.time}] ` : ''}${speaker ? `${speaker}: ` : ''}`
    const translation = entry.translation ? `\n  > ${entry.translation.replace(/\n/g, '\n  > ')}` : ''
    return head + indent(entry.text) + translation
  })
  const said = lines.length > 0 ? [`${t('dTranscript')}\n${lines.join('\n')}`] : []
  return neutralize([...said, ...unread(meeting).map((part) => otherBlock(part, t))].join('\n\n'))
}

/** The parts this record has and the draft does not, as string keys. */
export function leftOutParts(meeting, includeTranscript) {
  return [
    meeting.attendees.length > 0 && 'outAttendees',
    meeting.topics.length > 0 && 'outTopics',
    meeting.responses.length > 0 && 'outResponses',
    !includeTranscript && meeting.transcript.length > 0 && 'outTranscript'
  ].filter(Boolean)
}

/** Says where lines written like sentences are, when that is not where they belong. */
export function sentenceNote(meeting, t) {
  if (meeting.sentencesNoSection) return t('sentencesNoSection')
  return meeting.sentencesOutside ? t('sentencesOutside') : ''
}

/** The sentences that name them, or '' when there are none. */
export function leftOutLine(meeting, includeTranscript, t) {
  const parts = leftOutParts(meeting, includeTranscript)
  const said = parts.length > 0 ? [t('leftOut', parts.map((key) => t(key)))] : []
  const note = sentenceNote(meeting, t)
  if (note) said.push(note)
  if (!includeTranscript && unread(meeting).length > 0) said.push(t('leftOutUnread'))
  return said.join(t('gap'))
}

/** What the agent is asked to do. It never asks to check against something that is not there. */
export function closingRequest(meeting, includeTranscript, t) {
  const withTranscript = includeTranscript && hasTranscript(meeting)
  // Where the lists may not be all, no request says that there are no decisions or to-dos.
  if (meeting.newer && meeting.other.length === 0) return t(withTranscript ? 'reqNewerCheck' : 'reqNewer')
  if (mayHoldMore(meeting)) return t(withTranscript ? 'reqMixedCheck' : 'reqMixed')
  if (meeting.memoMayHold) return t(withTranscript ? 'reqMemoCheck' : 'reqMemo')
  if (meeting.todos.length > 0) return t(withTranscript ? 'reqCheck' : 'reqNoTranscript')
  if (meeting.decisions.length > 0) return t(withTranscript ? 'reqDecisionsCheck' : 'reqDecisionsOnly')
  if (withTranscript) return t('reqExtract')
  return t(meeting.memo || meeting.summary.length > 0 ? 'reqNotesOnly' : 'reqTitleOnly')
}

// Who wrote the lists, said once, above the first of them.
function authorLine(meeting, t) {
  const names = ['summary', 'decisions', 'todos'].filter((key) => meeting[key].length > 0).map((key) => t(key))
  if (names.length === 0) return ''
  return t(meeting.mayBeFromMemo ? 'dByAiOrMe' : 'dByAi', names)
}

// Chinese and Japanese put no space after a full-width colon.
const field = (label, value) => (label.endsWith('：') ? `${label}${value}` : `${label} ${value}`)

const bullets = (items) => items.map((item) => `- ${indent(item)}`).join('\n')

// What a record says about who and by when may stand in brackets at the end of a to-do. The text is
// not taken apart; the blanks then ask only for what the brackets leave out.
const endsInBrackets = (text) => /[)）]\s*$/.test(text) && /[(（]/.test(text)

function otherBlock({ heading, lines, maybeMemo }, t) {
  const label = heading === null ? t('dOtherStart') : t('dOther', heading)
  return `${label}${maybeMemo ? t('dMaybeMemo') : ''}${t('colon').trim()}\n${lines.length > 0 ? lines.join('\n') : t('dNothing')}`
}

export function buildDraft(meeting, { includeTranscript, t }) {
  // A subtitle or text file says no date.
  const date = meeting.date ? `${meeting.date}${meeting.dateOk ? '' : t('badDate')}` : t('unknownDate')
  const record = [`${field(t('dTitle'), meeting.title || t('untitled'))}\n${field(t('dDate'), date)}`]
  if (meeting.newer) record.push(t('dNewer'))
  if (meeting.memo) record.push(`${t('dMemo')}\n${meeting.memo}`)
  if (meeting.memoHeadings.length > 0) record.push(t('dMemoHeadings', meeting.memoHeadings))
  if (meeting.memoMayHold || meeting.memoList) record.push(t('dMemoList'))
  if (meeting.memoSentences) record.push(t('dMemoSentences'))
  const author = authorLine(meeting, t)
  if (author) record.push(author)
  if (meeting.summary.length > 0) record.push(`${t('dSummary')}\n${bullets(meeting.summary)}`)
  if (meeting.decisions.length > 0) record.push(`${t('dDecisions')}\n${bullets(meeting.decisions)}`)
  if (meeting.todos.length > 0) {
    const items = meeting.todos.map((item) => {
      const text = `- ${indent(item.text)}`
      if (item.done) return `${text}${t('dDone')}`
      // Left blank for the person: the export has no field for either, and nothing is guessed.
      const [who, when] = endsInBrackets(item.text) ? ['dWhoElse', 'dWhenElse'] : ['dWho', 'dWhen']
      return `${text}\n  ${field(t(who), '____')}\n  ${field(t(when), '____')}`
    })
    record.push(`${t('dTodos')}\n${items.join('\n')}`)
  }
  for (const part of meeting.other) if (!part.transcript) record.push(otherBlock(part, t))
  const block = includeTranscript ? transcriptBlock(meeting, t) : ''
  const body = neutralize(record.join('\n\n')) + (block ? `\n\n${block}` : '')
  const leftOut = leftOutLine(meeting, includeTranscript, t)
  return [
    t('dIntro'),
    '',
    t('dGuard'),
    '',
    RECORD_OPEN,
    body,
    RECORD_CLOSE,
    '',
    ...(leftOut ? [leftOut, ''] : []),
    closingRequest(meeting, includeTranscript, t)
  ].join('\n')
}

/**
 * Adds or removes the transcript in a draft the person has edited, without touching their edits.
 * `ok` is false when that cannot be done safely; `requestKept` is true when they had rewritten a
 * line after the record that would have changed, which is then left as it is.
 */
export function toggleTranscript(text, meeting, include, t) {
  const block = transcriptBlock(meeting, t)
  const inserted = `\n\n${block}\n${RECORD_CLOSE}`
  const plain = `\n${RECORD_CLOSE}`
  let next
  if (include) {
    const parts = text.split(plain)
    if (!block || parts.length !== 2 || text.includes(block)) return { ok: false, text, requestKept: false }
    next = parts[0] + inserted + parts[1]
  } else {
    const parts = text.split(inserted)
    if (!block || parts.length !== 2) return { ok: false, text, requestKept: false }
    next = parts[0] + plain + parts[1]
  }
  let requestKept = false
  // The sentence that names what is left out follows the record.
  const tail = (included) => {
    const line = leftOutLine(meeting, included, t)
    return line ? `${plain}\n\n${line}` : plain
  }
  if (tail(!include) !== tail(include)) {
    const at = next.lastIndexOf(tail(!include))
    if (at < 0) requestKept = true
    else next = next.slice(0, at) + tail(include) + next.slice(at + tail(!include).length)
  }
  const before = closingRequest(meeting, !include, t)
  const after = closingRequest(meeting, include, t)
  if (before !== after) {
    const at = next.lastIndexOf(before)
    if (at < 0) requestKept = true
    else next = next.slice(0, at) + after + next.slice(at + before.length)
  }
  return { ok: true, text: next, requestKept }
}
