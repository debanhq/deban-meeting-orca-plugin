// The file that is handed to an agent: the whole meeting, with times and speakers.

const SHOWN_LINES = 20

/** One sentence about one thing the reader of a subtitle or text file could not do. */
export function noteText(note, t) {
  if (note.lines) {
    const shown = note.lines.slice(0, SHOWN_LINES).join(', ')
    return t(`note_${note.key}`, note.count, note.lines.length > SHOWN_LINES ? `${shown}…` : shown)
  }
  return t(`note_${note.key}`, note.line ?? note.count)
}

/** Who the file was read as speaking, for the person to check. */
export const speakersOf = (meeting) => meeting.imported?.speakers ?? []

export const unknownCount = (meeting) => (meeting.imported ? meeting.transcript.filter((entry) => !entry.speaker).length : 0)

/**
 * Whether to say that a change of speaker may go unnoticed: where some passage is by nobody, or
 * everything with a name is under one.
 */
export const unmarkedMatters = (meeting) =>
  Boolean(meeting.imported) && (unknownCount(meeting) > 0 || speakersOf(meeting).length === 1)

// Everything that came from the meeting or its file: what stands between the two marks.
function material(meeting, t) {
  // A Deban Meeting export goes in as it is, not one character changed.
  if (meeting.record !== undefined) return meeting.record.endsWith('\n') ? meeting.record : `${meeting.record}\n`
  const lines = meeting.transcript
  const timed = lines.some((entry) => entry.time)
  const said = lines.map((entry) => {
    const time = timed ? `[${entry.time || t('recNoTime')}] ` : ''
    // Who said it is written on every line, so that an unknown one is never read as the last one's.
    const speaker = `${entry.speaker || t('recNoSpeaker')}: `
    return `${time}${speaker}${entry.text.replace(/\n/g, '\n  ')}`
  })
  const speakers = speakersOf(meeting)
  return [
    t('recFile', meeting.fileName),
    ...(speakers.length > 0 ? [t('recSpeakers', speakers)] : []),
    '',
    ...said,
    ''
  ].join('\n')
}

/**
 * The content of the file: what the plugin says first, then the meeting between a pair of marks.
 * `random` gives the last part of the marks, asked again until the meeting does not hold it, so that
 * nothing in the meeting can close them. The meeting itself is not changed to make that so.
 */
export function recordText(meeting, t, random) {
  const inside = material(meeting, t)
  let name
  do name = `meeting-record-${random()}`
  while (inside.includes(name))
  const notes = meeting.imported?.notes ?? []
  return [
    t('recIntro', `<${name}>`, `</${name}>`),
    ...(notes.length > 0 ? [`${t('recNotes')}\n${notes.map((note) => `- ${noteText(note, t)}`).join('\n')}`] : []),
    `<${name}>\n${inside}</${name}>`
  ].join('\n\n') + '\n'
}
