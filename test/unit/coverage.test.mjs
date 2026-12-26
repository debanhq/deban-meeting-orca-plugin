// The one promise of the importer, checked over thousands of made-up files that mix every shape it
// knows with broken ones: every line that carries words is in the result, or is named in a note.
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { decodeBytes } from '../../src/lib/reading.js'
import { cleanText } from '../../src/lib/export-parser.js'
import { parseSubtitles } from '../../src/lib/subtitles.js'

// Notes that say a line is not in the result. The others say something about a line that is in it.
const LEFT_OUT = new Set(['header', 'block', 'rolled', 'badTime'])
const named = (notes) => {
  const out = new Set()
  for (const note of notes) {
    if (!LEFT_OUT.has(note.key)) continue
    for (let line = note.line ?? 0; note.line && line <= (note.to ?? note.line); line++) out.add(line)
    for (const line of note.lines ?? []) out.add(line)
  }
  return out
}
const everything = (meeting) => meeting.transcript.map((entry) => `${entry.time}\n${entry.speaker}\n${entry.text}`).join('\n')

// A generator that gives the same files every run.
let seed = 20261226
const random = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
  return (seed >>> 8) % n
}
const pick = (list) => list[random(list.length)]
let count = 0
const word = () => {
  let n = ++count
  let out = ''
  while (n > 0) [out, n] = [String.fromCharCode(97 + (n % 26)) + out, Math.floor(n / 26)]
  return `q${out}q`
}
const two = (n) => String(n).padStart(2, '0')
const time = () => pick([`00:${two(random(60))}:${two(random(60))}`, `${two(random(60))}:${two(random(60))}`, `0:0:${random(60)}.${random(10)}`, `００：００：${two(random(60))}`, '99:99'])
const name = () => pick(['Ann', 'Ben Wu', '王小明', 'SPEAKER_01', `N${word()}`, `The ${word()} is`, `R ${random(9)}`])

// One line of speech, in any of the ways a line may begin.
const speech = () =>
  pick([
    () => word(),
    () => `${name()}: ${word()}`,
    () => `${name()}：${word()}`,
    () => `- ${name()}: ${word()}`,
    () => `- ${word()}`,
    () => `>> ${name()}: ${word()}`,
    () => `[${name()}]: ${word()}`,
    () => `**${name()}:** ${word()}`,
    () => `${name()}: ${name()}: ${word()}`,
    () => `${word()} --> ${word()}`,
    () => `${time()} ${word()}`,
    () => `<v ${name()}>${word()}</v>`,
    () => `<v ${name()}>${word()}</v> ${word()}`,
    () => `if a<v ${word()}> ${word()}`,
    () => `<i>${word()}</i> <b> ${word()}`,
    () => `NOTE ${word()}`,
    () => `${random(5000)}`
  ])()

function cueFile(vtt) {
  const out = vtt ? [pick(['WEBVTT', `WEBVTT - ${word()}`])] : []
  if (vtt && random(3) === 0) out.push(pick(['Kind: captions', `${word()}: ${word()}`]))
  out.push('')
  for (let i = 1, n = 1 + random(8); i <= n; i++) {
    if (random(6) === 0) out.push(speech(), ...(random(2) ? [''] : []))
    if (vtt && random(8) === 0) out.push(`${pick(['NOTE', 'STYLE'])} ${word()}`, word(), '')
    if (random(2)) out.push(pick([String(i), `${i}-0`, `cue-${i}`, `id ${word()}`]))
    const point = vtt ? '.' : ','
    out.push(
      pick([
        `00:00:${two(i)}${point}000 --> 00:00:${two(i + 1)}${point}000`,
        `00:00:${two(i)}${point}000 --> 00:00:${two(i + 1)}${point}000`,
        `00:00:${two(i)}${point}000 --> 00:00:${two(i + 1)}${point}000 align:start`,
        `00:00:${two(i)} --> 00:00:${two(i + 1)}`,
        '00:00:99,000 --> 00:01:00,000',
        '00:00:15.000 --> 00:0'
      ])
    )
    for (let j = random(4); j > 0; j--) out.push(speech(), ...(random(10) === 0 ? [pick([' ', ''])] : []))
    if (random(4)) out.push('')
  }
  return out.join(pick(['\n', '\r\n']))
}

const textLine = () =>
  pick([
    speech,
    speech,
    () => '',
    () => time(),
    () => `[${time()}]`,
    () => `[${time()}] ${speech()}`,
    () => `(${time()}) ${speech()}`,
    () => `${time()} ${speech()}`,
    () => `${time()} - ${speech()}`,
    () => `${name()} (${time()}): ${word()}`,
    () => `${name()} [${time()}]`,
    () => `${name()}  ${time()}`,
    () => `${word()} at ${time()}`,
    () => `[${name()}] ${time()}`,
    () => `${time()} From ${name()} to ${word()}: ${word()}`,
    () => `${time()}\t${name()}\t${word()}`,
    () => `[${time()} --> ${time()}]  ${speech()}`,
    () => `${time()} --> ${time()}`,
    () => `## ${word()}`,
    () => `| ${word()} | ${word()} |`,
    () => `> ${word()}`,
    () => `**[${time()}] ${name()}**: ${word()}`
  ])()

const textFile = () => Array.from({ length: 1 + random(14) }, textLine).join('\n')

function check(source, fileName) {
  const read = parseSubtitles(source, fileName)
  const lines = cleanText(source).split('\n')
  if (read.failure) {
    // A file that is refused is named to the person with its reason, so nothing goes unsaid.
    assert.ok(read.failure.key && read.failure.line)
    return false
  }
  const { meeting } = read
  const hay = everything(meeting)
  const said = named(meeting.imported.notes)
  lines.forEach((line, i) => {
    for (const found of line.match(/q[a-z]+q/g) ?? []) {
      assert.ok(hay.includes(found) || said.has(i + 1), `${fileName}, line ${i + 1}: “${line}” lost ${found}\n---\n${source}\n---\n${hay}\n${JSON.stringify(meeting.imported.notes)}`)
    }
  })
  return true
}

for (const [kind, make] of [['vtt', () => cueFile(true)], ['srt', () => cueFile(false)], ['txt', textFile], ['md', textFile]]) {
  test(`4,000 mixed .${kind} files: every word is in the result or its line is named`, () => {
    let readable = 0
    for (let i = 0; i < 4000; i++) if (check(make(), `a.${kind}`)) readable++
    assert.ok(readable > 2000, `only ${readable} were read at all`)
  })
}

// Sample transcripts of many shapes, broken ones among them.
const FIXTURES = new URL('../fixtures/transcripts/', import.meta.url)
const EXPECTED = new URL('../fixtures/transcripts-expected.json', import.meta.url)
// Samples whose bytes hold zeros (UTF-16, a stray NUL) are kept as text and encoded here: the plugin
// directory refuses a release with such files in it.
const ENCODED = new URL('../fixtures/transcripts-encoded.json', import.meta.url)

function samples() {
  const bytes = new Map(readdirSync(FIXTURES).map((file) => [file, readFileSync(new URL(encodeURIComponent(file), FIXTURES))]))
  for (const [file, { encoding, text, sha256 }] of Object.entries(JSON.parse(readFileSync(ENCODED, 'utf8')))) {
    const encoded = Buffer.from(text, encoding === 'utf-8' ? 'utf8' : 'utf16le')
    if (encoding === 'utf-16be') encoded.swap16()
    assert.equal(createHash('sha256').update(encoded).digest('hex'), sha256, `${file} is not the sample it was`)
    bytes.set(file, encoded)
  }
  return [...bytes].sort(([a], [b]) => (a < b ? -1 : 1))
}

test('the sample transcripts read as expected', () => {
  const got = {}
  for (const [file, bytes] of samples()) {
    const decoded = decodeBytes(new Uint8Array(bytes))
    if (decoded.reason) {
      got[file] = { refused: decoded.reason }
      continue
    }
    const read = parseSubtitles(decoded.text, file)
    got[file] = read.failure
      ? { failure: read.failure.key }
      : {
          lines: read.meeting.transcript.map((entry) => `${entry.time}|${entry.speaker}|${entry.text}`),
          notes: read.meeting.imported.notes.map((note) => `${note.key}@${note.line ?? note.lines?.join('+') ?? ''}`)
        }
  }
  if (process.env.UPDATE_EXPECTED) writeFileSync(EXPECTED, `${JSON.stringify(got, null, 1)}\n`)
  assert.deepEqual(got, JSON.parse(readFileSync(EXPECTED, 'utf8')))
})
