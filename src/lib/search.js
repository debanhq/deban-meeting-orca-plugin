// Plain substring search. Japanese and Chinese have no spaces between words, so nothing is tokenised.

export const normalize = (text) => text.normalize('NFKC').toLowerCase()

/** The searchable lines of one meeting, each remembering where it came from. */
export function indexMeeting(meeting) {
  const lines = []
  const add = (kind, text, at = 0) => {
    for (const line of text.split('\n')) {
      if (line.trim()) lines.push({ kind, at, text: line, norm: normalize(line) })
    }
  }
  add('title', meeting.title)
  add('memo', meeting.memo)
  meeting.attendees.forEach((name, at) => add('attendees', name, at))
  meeting.summary.forEach((item, at) => add('summary', item, at))
  meeting.decisions.forEach((item, at) => add('decisions', item, at))
  meeting.todos.forEach((item, at) => add('todos', item.text, at))
  meeting.topics.forEach((topic, at) => add('topics', [topic.title, ...topic.points].join('\n'), at))
  meeting.responses.forEach((item, at) => add('responses', item, at))
  meeting.other.forEach((part, at) => add('other', [part.heading ?? '', ...part.lines].join('\n'), at))
  meeting.transcript.forEach((entry, at) => {
    add('transcript', entry.speaker ? `${entry.speaker}: ${entry.text}` : entry.text, at)
    add('transcript', entry.translation, at)
  })
  return { meeting, lines, blob: lines.map((line) => line.norm).join('\n') }
}

/**
 * Meetings holding every word of `query`. `hits` are the lines where the words were found: for each
 * word its first line, and a line that answers several words is given once, with all of them.
 */
export function searchMeetings(index, query) {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return index.map(({ meeting }) => ({ meeting, hits: [] }))
  const results = []
  for (const { meeting, lines, blob } of index) {
    if (!words.every((word) => blob.includes(word))) continue
    const found = new Map()
    for (const word of words) {
      const line = lines.find((candidate) => candidate.norm.includes(word))
      if (!found.has(line)) found.set(line, { kind: line.kind, at: line.at, text: line.text, words: [] })
      found.get(line).words.push(word)
    }
    results.push({ meeting, hits: [...found.values()] })
  }
  return results
}
