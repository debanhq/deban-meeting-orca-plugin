// Reads subtitle and plain-text transcripts.
//
// Three rules hold everywhere here:
// 1. Every line of the file that carries words ends up in the result, or is named in a note with
//    its line number.
// 2. Where it is not certain that something is a name or a time, it is left in the text as it stood.
// 3. A line that looks like it begins somebody's turn (see `looksLikeHeading`) is never put under
//    the person before it.
import { cleanText, emptyMeeting } from './export-parser.js'

export const kindOf = (name) =>
  /\.vtt$/i.test(name) ? 'vtt' : /\.srt$/i.test(name) ? 'srt' : /\.(txt|md|markdown)$/i.test(name) ? 'text' : ''

// Full-width digits, colons and brackets, one for one, so that places in the line do not move.
const narrow = (line) =>
  line
    .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
    .replace(/[：［］（）　]/g, (mark) => ({ '：': ':', '［': '[', '］': ']', '（': '(', '）': ')', '　': ' ' })[mark])

// With hours the parts may have one digit ("0:0:3.4"); without, "3:1" is a score and no time.
const TIME = String.raw`(?:\d{1,3}:\d{1,2}:\d{1,2}|\d{1,2}:\d{2})(?:[.,]\d{1,3})?`

/** `{ value, parts }` of a time as written, or null when its minutes or seconds are no clock's. */
export function readTime(time) {
  const numbers = time.replace(/[.,]\d+$/, '').split(':').map(Number)
  const [s, m, h = 0] = [...numbers].reverse()
  return s < 60 && m < 60 ? { value: h * 3600 + m * 60 + s, parts: numbers.length } : null
}

export function clock(total) {
  const two = (n) => String(n).padStart(2, '0')
  return `${two(Math.floor(total / 3600))}:${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`
}

// ---- Names ------------------------------------------------------------------

const withoutBrackets = (name) => name.replace(/[([（【][^)\]）】]*[)\]）】]/g, '').trim()

// What can be somebody's name. This only says it is possible; see `resolve` for when it is taken.
function couldBeName(name) {
  const text = name.trim()
  if (!text || [...text].length > 60) return false
  if (/[。！？!?；;"“”<>=*|`#]/.test(text) || /^[\d\s.,:-]+$/.test(text)) return false
  if (/^(https?|mailto|file)$/i.test(text)) return false
  // A comma stands in "Family, Given" and hardly elsewhere in a name.
  if (/[,，、]/.test(text) && !/^\p{Lu}[\p{L}'.-]*, \p{Lu}[\p{L}'. -]*$/u.test(text)) return false
  return withoutBrackets(text).split(/\s+/).length <= 6
}

// Looks like a proper name: enough to begin a new line of speech with, though not to name it.
function looksProper(name) {
  const words = withoutBrackets(name).split(/\s+/)
  return (
    couldBeName(name) &&
    words.length <= 4 &&
    words.every((word) => !/^\p{Ll}/u.test(word)) &&
    (/\s|[a-z]/i.test(name) || [...name.trim()].length <= 10)
  )
}

// The commonest headings of minutes, which are not taken for names. The list is meant to stay
// short: whatever else is wrongly taken for a name, the person unchecks on the meeting's page.
const HEADINGS = new Set(
  'action,agenda,answer,date,decision,note,question,summary,time,todo,决定,结论,待办,问题,备注,注意,背景,风险,时间,地点,下一步,決定,決定事項,結論,質問,回答,次回,宿題,論点,補足,議題,案'.split(',')
)
// "案1" and "Action 2" are the heading with a number.
export const isHeading = (name) => {
  const text = name.trim().toLowerCase()
  return HEADINGS.has(text) || HEADINGS.has(text.replace(/\s*[0-9０-９]+$/, ''))
}

// Where the first colon outside every kind of bracket is, or -1.
function colonOutside(line) {
  let depth = 0
  for (let i = 0; i < line.length; i++) {
    if ('([（【「『'.includes(line[i])) depth++
    else if (')]）】」』'.includes(line[i])) depth = Math.max(0, depth - 1)
    else if (depth === 0 && (line[i] === ':' || line[i] === '：')) return i
  }
  return -1
}

/**
 * The name a line may begin with: `{ name, rest, mark, dash, said }`, or null. `mark` says how the
 * file set the name apart: 'bracket' is a mark nothing else is written with.
 */
export function labelOf(line) {
  const said = line.trim()
  let text = said
  const chevron = /^>>\s*/.exec(text)
  if (chevron) text = text.slice(chevron[0].length)
  const dash = /^[-–—•]\s+/.exec(text)
  const body = dash ? text.slice(dash[0].length) : text
  const found = (name, rest, mark) =>
    name.trim() && rest.trim() ? { name: name.trim(), rest: rest.trim(), mark, dash: Boolean(dash), said } : null

  let m = /^\*\*([^*\n]{1,60}?)\s*[:：]\*\*\s*(.+)$/.exec(body) ?? /^\*\*([^*\n]{1,60}?)\*\*\s*[:：]\s*(.+)$/.exec(body)
  // "**[00:00:01] Name**:" is a time and a name together, read where times are.
  if (m) return couldBeName(m[1]) && !/^\s*\[/.test(m[1]) ? found(m[1], m[2], 'bold') : null
  m = /^[[【]([^\]】\n]{1,40})[\]】]\s*[:：]\s*(.+)$/.exec(body)
  if (m) return couldBeName(m[1]) ? found(m[1], m[2], 'bracket') : null
  const at = colonOutside(body)
  if (at < 1) return null
  const name = body.slice(0, at)
  const rest = body.slice(at + 1)
  // An address, a ratio or a time of day has a colon and nobody speaking.
  if (!couldBeName(name) || rest.startsWith('//') || (/\d$/.test(name) && /^\d/.test(rest))) return null
  return found(name, rest, chevron || /^SPEAKER_\d+$/.test(name.trim()) ? 'bracket' : 'plain')
}

const TIMED_START = new RegExp(String.raw`^(?:(?:[-–—•*]|>>)\s*)?[\[(【]?\s*${TIME}(?!\d)`)
const TIMED_END = new RegExp(String.raw`${TIME}\s*(?:[ap]\.?m\.?)?\s*[\])】]?\s*:?$`, 'i')
// Longer than any name is written; what stands before a colon further on is a sentence.
const LEAD = 100

const timed = (line) => {
  const text = narrow(line).trim()
  return TIMED_START.test(text) || TIMED_END.test(text)
}

/**
 * Whether a line looks like the heading of a turn: something short and a colon, a time at its start
 * or its end, or the ">>" of captions. It says nothing about who: a line like this that names nobody
 * known ends the turn before it, however the name is written.
 */
export function looksLikeHeading(line) {
  const raw = line.trim()
  const text = narrow(line).trim()
  if (text.startsWith('>>') || timed(line)) return true
  for (let at = text.indexOf(':'); at !== -1 && at <= LEAD; at = text.indexOf(':', at + 1)) {
    if (at === 0 || text.startsWith('//', at + 1)) continue
    // A few digits alone before the colon are a score ("3:1"; longer may be a caller's number).
    // With a word before them they may be a numbered speaker whose words begin with a figure
    // ("发言人2:10点开会"): that is not known.
    if (raw[at] === ':' && /^\d{1,3}$/.test(text.slice(0, at)) && /^\d/.test(text.slice(at + 1))) continue
    return true
  }
  return false
}

// A turn of speech as the file has it, before it is settled which names are names.
const turn = (start, time, line, label, extra = {}) => ({
  start,
  time,
  line,
  label,
  head: label ? label.said : extra.text ?? '',
  more: [],
  speaker: '',
  ...extra
})

/**
 * Settles the names. A name is taken when the file marks it as nothing else is marked (a voice tag,
 * "[Name]:", a time beside it), or when the same name opens more than one line. A common heading of
 * minutes is not taken. Every other colon stays in the words. `back` is what a turn says when the
 * person unchecks its name: the words with the name as the file had it.
 */
function resolve(entries) {
  const seen = new Map()
  const bold = entries.filter((entry) => entry.label?.mark === 'bold').length
  for (const { label } of entries) {
    if (!label) continue
    const known = seen.get(label.name) ?? { times: 0, plain: false, after: new Set() }
    known.times += 1
    const next = labelOf(label.rest)
    if (next) known.after.add(next.name)
    else known.plain = true
    seen.set(label.name, known)
  }
  return entries.map((entry) => {
    const { label } = entry
    let speaker = entry.speaker
    let first = entry.head
    let back = [entry.raw, ...entry.more]
    if (!speaker && label && !isHeading(label.name)) {
      const known = seen.get(label.name)
      const marked = label.mark === 'bracket' || label.sure || (label.mark === 'bold' && bold > 1)
      // Followed by the same second colon every time ("ACME: Sales: …"), it is not known where the
      // name ends.
      if (marked || (known.times > 1 && (known.plain || known.after.size > 1))) {
        speaker = label.name
        first = label.rest
        back = [label.said, ...entry.more]
      }
    }
    const text = [first, ...entry.more].filter(Boolean).join('\n')
    // A voice tag is not words: the name goes back in front, as captions write it.
    if (entry.voice) back = [`${speaker}: ${text}`]
    return { start: entry.start, time: entry.time, speaker, text, back: back.filter(Boolean).join('\n'), line: entry.line }
  })
}

// ---- WebVTT and SubRip --------------------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' }
const decode = (text) =>
  text.replace(/&(amp|lt|gt|quot|apos|nbsp|lrm|rlm|#\d{1,6}|#x[0-9a-f]{1,5});/gi, (whole, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

// Marks of styling come in pairs. One that stands alone is something that was said.
function unstyle(text) {
  let out = text.replace(/<\d{1,3}:\d{2}(?::\d{2})?\.\d{3}>|\{\\[^{}\n]*\}/g, '')
  for (;;) {
    const next = out.replace(/<(c|i|b|u|ruby|rt|lang|font)(?:[. \t][^<>\n]*)?>([^]*?)<\/\1>/g, '$2')
    if (next === out) return out
    out = next
  }
}

// The voices of one cue: `<v Name>` opens one, `</v>` closes it. A tag in the middle of a sentence
// that nothing closes is something that was said, not a voice.
function voices(lines) {
  const body = lines.join('\n')
  const tag = /<v(?:\.[^ \t<>\n]*)?[ \t]+([^<>\n]+)>|<\/v>/g
  const out = []
  let speaker = ''
  let from = 0
  const take = (to) => {
    const piece = decode(unstyle(body.slice(from, to))).split('\n').map((line) => line.trim()).filter(Boolean)
    if (piece.length > 0) out.push({ speaker, lines: piece })
  }
  for (let m; (m = tag.exec(body)); ) {
    if (m[1] !== undefined) {
      const before = body.slice(body.lastIndexOf('\n', m.index) + 1, m.index)
      const opensLine = /^\s*(?:(?:<\/?[a-z][^<>]*>|\{[^{}]*\}|-)\s*)*$/i.test(before)
      if (!opensLine && !body.includes('</v>', tag.lastIndex)) continue
      take(m.index)
      speaker = decode(m[1]).trim()
    } else {
      if (!speaker) continue
      take(m.index)
      speaker = ''
    }
    from = tag.lastIndex
  }
  take(body.length)
  return out
}

const SETTINGS = String.raw`(?:\s+(?:(?:align|line|position|size|vertical|region):\S+|[XY][12]:\d+))*\s*`
const RANGE = String.raw`((?:\d{1,3}\s?:\s?)?\d{1,2}\s?:\s?\d{1,2}(?:[.,]\d{1,3})?)`
const TIMING = new RegExp(String.raw`^\s*${RANGE}\s*(-->|->)\s*${RANGE}${SETTINGS}$`)

// A time line is a line that is nothing but times. "A --> B" in a sentence is a sentence.
function timing(line) {
  const m = TIMING.exec(line)
  if (m) {
    const [from, to] = [m[1], m[3]].map((time) => time.replace(/\s/g, ''))
    // Two bare hours and minutes, or a short arrow without fractions, may be what somebody said.
    const exact = (time) => /[.,]\d/.test(time) || (m[2] === '-->' && time.split(':').length === 3)
    if (exact(from) && exact(to)) {
      const [start, end] = [readTime(from), readTime(to)]
      const fine = (time, read) => read.value + Number(`0.${/[.,](\d+)$/.exec(time)?.[1] ?? 0}`)
      return { start, end, length: start && end ? fine(to, end) - fine(from, start) : null }
    }
  }
  // A broken time line: an arrow among digits and no word at all, written as closely as a time line
  // is (hours to seconds, or fractions). "10:00 -> 11:00" may be somebody's schedule.
  const close = /^\s*(?:\d{1,3}\s?:\s?\d{1,2}\s?:\s?\d{1,2}|[\d:\s]*\d[.,]\d{3})[\d:.,\s]*-{1,3}>/.test(line)
  return close && !/\p{L}/u.test(line) ? { start: null, end: null } : null
}

const COUNTER = /^\s*\d+\s*$/
const CUE_ID = /^\s*(?:\d+-\d+|cue-?\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/\d+(?:-\d+)?)?)\s*$/i
const WORD_TIMES = /<\d{1,2}:\d{2}(?::\d{2})?\.\d{3}><c[.>]/

function readCues(lines, kind) {
  const notes = []
  const entries = []
  let cue = null
  let from = 0
  let counter = 0
  let timed = 0
  // YouTube's automatic captions show each line twice or more, rolling up.
  const rolling = lines.some((line) => WORD_TIMES.test(line))
  const rolled = []
  let last = null
  let echoed = null

  const headerLines = new Set()
  if (kind === 'vtt') {
    if (!/^WEBVTT(?:[ \t]|$)/.test(lines[0] ?? '')) return { failure: { key: 'notVtt', line: 1 } }
    if (lines[0].slice(6).trim()) notes.push({ key: 'header', line: 1 })
    from = 1
    for (let i = 1; i < lines.length && lines[i] !== '' && !lines[i].includes('-->'); i++) {
      if (/^(Kind|Language|X-TIMESTAMP-MAP|Title)\s*[:=]/i.test(lines[i])) headerLines.add(i)
    }
  }

  const close = () => {
    if (!cue) return
    let body = cue.lines
    // At most one line is left out, and only in the two shapes YouTube's captions have: a block of
    // ten milliseconds that shows the last line again, and a block that begins with the last line
    // over a new one. Anything else that repeats was perhaps said twice.
    let echo = null
    if (rolling && last && body.length > 0 && cue.start && cue.start.value - last.end <= 1) {
      const first = unstyle(body[0].text).trim()
      if (first === last.text) {
        if (body.length === 1 && cue.length !== null && cue.length <= 0.02) echo = first
        const rolls = body.length > 1 && (echoed === first || body.slice(1).some((item) => WORD_TIMES.test(item.text)))
        if (echo !== null || rolls) {
          rolled.push(body[0].line)
          body = body.slice(1)
        }
      }
    }
    echoed = echo
    if (body.length > 0) last = { text: unstyle(body.at(-1).text).trim(), end: cue.end?.value ?? 0 }
    const spoken = voices(body.map((item) => item.text))
    // A broken time line is named already; rolled lines are too.
    if (spoken.length === 0 && cue.start && (body.length > 0 || cue.lines.length === 0)) notes.push({ key: 'emptyCue', line: cue.line })
    const { start, line: at } = cue
    const time = start ? clock(start.value) : ''
    const make = (label, extra) => turn(start, time, at, label, extra)
    for (const voice of spoken) {
      if (voice.speaker) {
        const said = voice.lines.join('\n')
        entries.push(make(null, { speaker: voice.speaker, voice: true, head: said, text: said }))
        continue
      }
      // Two lines of one cue that each open with "- Name:" are two people in a dialogue.
      const dialogue = voice.lines.filter((line) => labelOf(line)?.dash).length > 1
      let open = null
      for (const line of voice.lines) {
        const label = labelOf(line)
        // A line that may begin somebody's turn is never run into the line before it.
        const opens = !open || /^[-–—]\s/.test(line) || looksLikeHeading(line)
        if (!opens) {
          open.more.push(line)
          continue
        }
        if (label && dialogue && label.dash) label.sure = true
        open = make(label, { raw: line, ...(label ? {} : { text: line, head: line }) })
        entries.push(open)
      }
    }
    cue = null
  }

  for (let i = from; i < lines.length; i++) {
    const line = lines[i]
    const at = i + 1
    // Only a line with nothing at all ends a cue: rolling captions hold lines of one space.
    if (line === '') {
      close()
      continue
    }
    if (line.trim() === '') continue
    const times = timing(line)
    if (times) {
      close()
      if (!times.start || !times.end) notes.push({ key: 'badTime', line: at })
      else if (times.end.value < times.start.value) notes.push({ key: 'endBeforeStart', line: at })
      if (times.start) timed++
      cue = { start: times.start, end: times.end, length: times.length ?? null, line: at, lines: [] }
      continue
    }
    if (headerLines.has(i)) {
      notes.push({ key: 'header', line: at })
      continue
    }
    const beforeTime = timing(lines[i + 1] ?? '') !== null
    const afterGap = i === from || (lines[i - 1] ?? '').trim() === ''
    if (beforeTime) {
      // The number above a time line counts the cues; inside a cue only the next number does.
      if (COUNTER.test(line) && (afterGap || Number(line) === counter + 1)) {
        counter = Number(line)
        continue
      }
      if (CUE_ID.test(line) && afterGap) continue
    }
    if (cue) {
      cue.lines.push({ text: line, line: at })
      continue
    }
    if (kind === 'vtt' && afterGap && !beforeTime && /^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(line)) {
      while (i + 1 < lines.length && lines[i + 1] !== '' && !lines[i + 1].includes('-->')) i++
      notes.push({ key: 'block', line: at, to: i + 1 })
      continue
    }
    // Words that belong to no cue are kept, without a time.
    notes.push({ key: 'stray', line: at })
    const label = labelOf(line)
    const said = decode(unstyle(line)).trim()
    entries.push(turn(null, '', at, label, { raw: said, ...(label ? {} : { text: said, head: said }) }))
  }
  close()
  if (timed === 0) return { failure: { key: 'noCues', line: 1 } }
  if (rolled.length > 0) notes.push({ key: 'rolled', count: rolled.length, lines: rolled })
  return { entries, notes }
}

// ---- Text ---------------------------------------------------------------------

const OPEN = String.raw`[\[(【]`
const SHUT = String.raw`[\])】]`
const BULLET = String.raw`^\s*(?:[-*•]\s+)?`
// "**[00:00:01] Name**: words", as Deban Meeting writes a sentence.
const MARKED = new RegExp(String.raw`^\s*\*\*\[(${TIME})\]\s*([^*\n]{1,60}?)\s*:?\*\*\s*:?\s*(.*)$`)
// "[00:00.000 --> 00:04.500]  words", as Whisper prints, and a range alone on its line.
const SPAN = new RegExp(String.raw`${BULLET}${OPEN}?\s*(${TIME})\s*-->\s*(${TIME})\s*${SHUT}?\s*(.*)$`)
const BRACKETED = new RegExp(String.raw`${BULLET}${OPEN}\s*(${TIME})\s*${SHUT}\s*(?:[-–—]\s*)?(\S.*)$`)
const LEADING = new RegExp(String.raw`${BULLET}(${TIME})(?:\s*[-–—]\s*|\s+)(\S.*)$`)
const ALONE = new RegExp(String.raw`^\s*${OPEN}?\s*(${TIME})\s*${SHUT}?\s*$`)
const CHAT = new RegExp(String.raw`^\s*(${TIME})\s+From\s+(\S.*)$`, 'i')
const SENT_TO = /^(.+?)(?:\s+to\s+(.+?))?\s*$/i
const COLUMNS = new RegExp(String.raw`^\s*(${TIME})\t+([^\t]{1,60}?)\t+(\S.*)$`)
// "Name (00:00:01): words"
const NAMED = new RegExp(String.raw`^\s*([^:\[\]()【】\n]{1,40}?)\s*${OPEN}\s*(${TIME})\s*${SHUT}\s*(?::\s*(.*))?$`)
// "[Name] 10:02:03", as Zoom saves its own transcript.
const TAGGED = new RegExp(String.raw`^\s*\[([^\]\n]{1,40})\]\s+(${TIME})\s*$`)
// "Name  00:05" alone on its line.
const HEADER = new RegExp(String.raw`^\s*([^:\[\]()【】\t\n]{1,40}?)[ \t]+(${TIME})\s*$`)

// A name and a time alone on a line: `{ name, time }`, or null.
function headerOf(line) {
  let m = HEADER.exec(line)
  if (m) return looksProper(m[1]) && readTime(m[2]) ? { name: m[1].trim(), time: m[2] } : null
  m = NAMED.exec(line)
  return m && m[3] === undefined && looksProper(m[1]) && readTime(m[2]) ? { name: m[1].trim(), time: m[2] } : null
}

// The lines shaped like the heading of a turn. One is `sure`, and read as such, when an empty line
// stands above it or its name heads more than one line. Any other ("Flight BA5  10:30") names nobody.
function headings(lines) {
  const found = []
  lines.forEach((line, i) => {
    const header = headerOf(line)
    if (header) found.push({ ...header, i, apart: i === 0 || lines[i - 1].trim() === '' })
  })
  const times = new Map()
  for (const { name } of found) times.set(name, (times.get(name) ?? 0) + 1)
  return {
    all: new Set(found.map((header) => header.i)),
    sure: new Set(found.filter((header) => header.apart || times.get(header.name) > 1).map((header) => header.i))
  }
}

// Which shapes this file uses steadily enough that one line of them can be believed.
function shapes(lines) {
  const narrowed = lines.map(narrow)
  const filled = narrowed.filter((line) => line.trim() !== '')
  const { all, sure } = headings(narrowed)
  const followed = [...all].filter((i) => (narrowed[i + 1] ?? '').trim() && !all.has(i + 1)).length
  // A range on one line, a name on the next and words below, more than once: Teams' document.
  const named = narrowed.filter((line, i) => {
    const span = SPAN.exec(line)
    return span && !span[3] && looksProper((narrowed[i + 1] ?? '').trim()) && (narrowed[i + 2] ?? '').trim()
  }).length
  return {
    leading: filled.filter((line) => LEADING.test(line)).length >= Math.max(2, filled.length * 0.4),
    header: followed >= Math.max(2, filled.length * 0.2),
    headings: sure,
    columns: filled.filter((line) => COLUMNS.test(line)).length > 1,
    spanNames: named > 1
  }
}

// How a line of text begins a turn: `{ time, text, label | speaker | marker }`, or null.
function stampOf(raw, use, at) {
  const line = narrow(raw)
  // The words are cut from the line as it was written.
  const cut = (text) => (text ? raw.slice(raw.length - text.length).trim() : '')
  // So is a name: "张伟（市场部）" keeps the brackets it has.
  const written = (name) => {
    const from = line.indexOf(name)
    return raw.slice(from, from + name.length)
  }
  const withTime = (time, words) => {
    const label = labelOf(words)
    // A name beside a time is marked as a name.
    if (label) label.sure = true
    return { time, label, text: words }
  }
  let m = MARKED.exec(line)
  if (m && readTime(m[1])) return { time: m[1], speaker: written(m[2].trim()), text: cut(m[3]) }
  m = CHAT.exec(line)
  // The colon that ends "From Name to Somebody" is the first one outside brackets.
  const end = m ? colonOutside(m[2]) : -1
  if (end > 0 && readTime(m[1])) {
    const [, name, sent] = SENT_TO.exec(m[2].slice(0, end))
    // Who it was sent to matters when it was not everyone.
    const to = sent?.replace(/\s+/g, ' ')
    return { time: m[1], speaker: `${written(name.trim())}${to && !/^everyone$/i.test(to) ? ` (to ${to})` : ''}`, text: cut(m[2].slice(end + 1).trim()), chat: true }
  }
  m = SPAN.exec(line)
  if (m && readTime(m[1]) && readTime(m[2])) {
    const words = cut(m[3])
    // Ranges are how captions are printed; a colon there is no more a name than in a caption.
    return words ? { time: m[1], label: labelOf(words), text: words } : { time: m[1], marker: true, span: true }
  }
  m = TAGGED.exec(line)
  if (m && readTime(m[2])) return { time: m[2], speaker: written(m[1].trim()), text: '' }
  if (use.columns) {
    m = COLUMNS.exec(line)
    if (m && readTime(m[1]) && couldBeName(m[2])) return { time: m[1], speaker: written(m[2].trim()), text: cut(m[3]) }
  }
  m = BRACKETED.exec(line)
  if (m && readTime(m[1])) return withTime(m[1], cut(m[2]))
  m = ALONE.exec(line)
  if (m && readTime(m[1])) return { time: m[1], marker: true }
  m = NAMED.exec(line)
  if (m && m[3] !== undefined && readTime(m[2]) && looksProper(m[1])) return { time: m[2], speaker: written(m[1].trim()), text: cut(m[3]) }
  if (use.header && use.headings.has(at)) {
    const header = headerOf(line)
    return { time: header.time, speaker: written(header.name), text: '' }
  }
  m = LEADING.exec(line)
  if (m && readTime(m[1])) {
    const words = cut(m[2])
    // Hours, minutes and seconds, a name beside it, or the file's steady way. "14:00 tomorrow" is none.
    if (use.leading || labelOf(words) || readTime(m[1]).parts === 3) return withTime(m[1], words)
  }
  return null
}

function readPlain(lines) {
  const use = shapes(lines)
  const notes = []
  const entries = []
  const joined = []
  const markers = []
  let open = null
  let marker = null

  // A time that stood alone and found no words under it is kept as the words it was.
  const dropMarker = () => {
    if (marker && !marker.used) entries.push(turn(null, '', marker.line, null, { raw: marker.raw, text: marker.raw, head: marker.raw }))
    marker = null
  }
  const add = (entry) => {
    if (marker) {
      Object.assign(entry, { time: marker.time, start: readTime(marker.time) })
      if (!marker.used && !marker.span) markers.push(marker.line)
      marker.used = true
    }
    entries.push(entry)
    open = entry
  }

  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (line === '') {
      // An empty line ends a turn, but not between a name with its time and the words under it.
      if (open && (open.head || open.more.length > 0)) open = null
      return
    }
    const at = i + 1
    const stamp = stampOf(raw, use, i)
    if (stamp) {
      dropMarker()
      if (stamp.marker) {
        marker = { time: stamp.time, line: at, raw: line, span: stamp.span, used: false }
        open = null
        return
      }
      const start = readTime(stamp.time)
      if (stamp.speaker !== undefined) {
        // The name heads a block: what follows is that person's until the next heading.
        add(turn(start, stamp.time, at, null, { raw: line, speaker: stamp.speaker, block: true, chat: stamp.chat, head: stamp.text, text: stamp.text }))
      } else {
        add(turn(start, stamp.time, at, stamp.label, { raw: stamp.text, ...(stamp.label ? {} : { text: stamp.text, head: stamp.text }) }))
      }
      return
    }
    // The name under a range of times, in the shape Teams writes documents in.
    if (marker?.span && !marker.used && use.spanNames && looksProper(line) && (lines[i + 1] ?? '').trim()) {
      add(turn(null, '', at, null, { raw: line, speaker: line, block: true, head: '', text: '' }))
      return
    }
    const label = labelOf(line)
    // A name and a time in a file that does not head its turns that way: a turn of its own.
    if (!use.header && headerOf(narrow(line)) !== null) dropMarker()
    // A chat sets each message in from the line that says who sent it.
    const message = open?.chat && /^\s/.test(raw)
    const heading = !message && looksLikeHeading(raw)
    // A heading with nothing under it yet takes the next line.
    const waiting = open?.block && !open.head && open.more.length === 0
    // Unless that line looks like a heading itself: then it may be the words or the next person.
    // Nobody is named, and the heading stays beside it, with its time.
    if (waiting && heading) {
      Object.assign(open, { speaker: '', head: open.raw, unsure: true })
      open.more.push(line)
      return
    }
    // Marks of Markdown that begin something of their own.
    const fresh = !waiting && !message && (heading || /^(?:>|#|\||```)/.test(line))
    if (open && !fresh && (open.time || open.label || open.speaker || open.unsure)) {
      // Said where it was joined to a sentence that stood on its own line.
      if (open.head && !open.unsure) joined.push(at)
      open.more.push(line)
      return
    }
    // Inside a block with a time, what is split off was said in that block, unless it has a time.
    const under = open?.block && !timed(line) ? open : null
    add(
      turn(under?.start ?? null, under?.time ?? '', at, label, {
        raw: line,
        // Lines that follow go with this one, not with the person before it.
        unsure: heading && !label,
        block: Boolean(under),
        ...(label ? {} : { text: line, head: line })
      })
    )
  })
  dropMarker()

  // A name or a time with nothing under it is still a line of the file.
  for (const entry of entries) {
    if (entry.head || entry.more.length > 0) continue
    const words = lines[entry.line - 1].trim()
    Object.assign(entry, { head: words, raw: words, speaker: '', time: '', start: null })
    notes.push({ key: 'emptyCue', line: entry.line })
  }
  if (joined.length > 0) notes.push({ key: 'joined', count: joined.length, lines: joined })
  if (markers.length > 0) notes.push({ key: 'markerTime', count: markers.length, lines: markers })
  return { entries, notes }
}

// ---- Both -----------------------------------------------------------------------

// Notes that are one fact about many lines.
function missing(entries, has, none, some) {
  const without = entries.filter((entry) => !has(entry))
  if (without.length === 0) return []
  if (without.length === entries.length) return [{ key: none, count: without.length }]
  return [{ key: some, count: without.length, lines: without.map((entry) => entry.line) }]
}

/**
 * Takes the names in `off` out again: their turns say the name in the words, as the file did. Sets
 * the transcript and the notes that depend on it.
 */
export function chooseNames(meeting, off) {
  const { turns, found } = meeting.imported
  meeting.imported.off = new Set(found.filter((name) => off.has(name)))
  const entries = turns.map((entry) =>
    meeting.imported.off.has(entry.speaker) ? { ...entry, speaker: '', text: entry.back } : entry
  )
  meeting.transcript = entries.map(({ time, speaker, text }) => ({ time, speaker, text, translation: '' }))
  meeting.imported.speakers = found.filter((name) => !meeting.imported.off.has(name))
  meeting.imported.notes = [
    ...meeting.imported.read,
    ...missing(entries, (entry) => entry.time !== '', 'noTimes', 'someNoTime'),
    ...missing(entries, (entry) => entry.speaker !== '', 'noSpeakers', 'someNoSpeaker')
  ]
}

/**
 * A meeting from the words of a .vtt, .srt or text file: `{ meeting }`, or `{ failure }` with the
 * reason and the line.
 */
export function parseSubtitles(raw, name) {
  const kind = kindOf(name)
  const lines = cleanText(raw).split('\n')
  const read = kind === 'vtt' || kind === 'srt' ? readCues(lines, kind) : readPlain(lines)
  if (read.failure) return read
  const entries = resolve(read.entries)
  const { notes } = read
  if (entries.length === 0) return { failure: { key: 'noWords', line: 1 } }

  let last = null
  for (const entry of entries) {
    if (!entry.start) continue
    // Times written with and without hours cannot be put in order.
    if (last && last.parts === entry.start.parts && entry.start.value < last.value) notes.push({ key: 'order', line: entry.line })
    last = entry.start
  }
  notes.sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity))
  const meeting = emptyMeeting({ title: name.replace(/\.[^.]+$/, ''), date: '', dateOk: false })
  const found = [...new Set(entries.map((entry) => entry.speaker).filter(Boolean))]
  meeting.imported = { kind, turns: entries, read: notes, found }
  chooseNames(meeting, new Set())
  return { meeting }
}
