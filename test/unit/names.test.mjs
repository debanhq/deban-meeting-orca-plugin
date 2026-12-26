// The other promise of the importer: nothing is put under somebody who did not say it. Files with
// known speakers, in every shape of naming them, with some names replaced by odd ones.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSubtitles } from '../../src/lib/subtitles.js'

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

const PLAIN = ['Ann Lee', 'Ben Wu', '王小明', 'Priya']
// Ways a display name is written that the plugin was not made to know.
const ODD = ['kenji', 'iPhone', 'van der Berg', 'Maria de la Cruz Lopez', 'Smith, John', 'Smith, John (Sales)', 'John Smith, PhD',
  'Dr. Lee, Ph.D.', 'Jane | Acme', 'Bob "Bobby" Ray', 'Acme! Support', '张伟（市场部）', '张伟（市场部，上海）', '张伟（部门：市场）',
  'Kim <kim@example.com>', 'Sales & Marketing', 'Alex (he/him)', 'Room 4', 'user_1', 'The Person Who Joined By Phone',
  'Acme Corporation North America Field Sales Team', '李娜-产品', 'Sam #2', 'Jo*', 'A; B', '田中?', 'O’Brien', '13800001111', '发言人2', 'Speaker 2']
const BASES = [...PLAIN, '张伟', 'Carol', '田中', 'lee']
const TAILS = ['（市场部）', ' (he/him)', ' | Acme', ', PhD', '-产品', ' <a@b.c>', ' #2', '*', '?', '!', ';', ' "B"', ' & team',
  ' from the North America field sales organisation', '（客户 / 外部）', ' 🎤', ' @home', '/guest', ' [external]', ' Jr.', '…', '.']
const odd = () => (random(2) ? pick(ODD) : `${pick(BASES)}${pick(TAILS)}${random(4) ? '' : pick(TAILS)}`)

const two = (n) => String(n).padStart(2, '0')
const at = (i) => `${two(Math.floor(i / 12))}:${two((i * 5) % 60)}`
// Every shape is given the turns of one meeting: `[who, lines]`.
// Some put no space after the colon, and then words may begin with a figure.
const inline = (who, lines) => [`${who}${random(3) ? ': ' : random(2) ? ':' : `:${1 + random(30)} `}${lines[0]}`, ...lines.slice(1)]
const SHAPES = {
  plain: ['txt', (turns) => turns.flatMap(([who, lines]) => inline(who, lines))],
  meet: ['txt', (turns) => ['00:00:00', '', ...turns.flatMap(([who, lines]) => inline(who, lines))]],
  timed: ['txt', (turns) => turns.flatMap(([who, lines], i) => inline(`00:${at(i)} ${who}`, lines))],
  bracketed: ['txt', (turns) => turns.flatMap(([who, lines], i) => inline(`[00:${at(i)}] ${who}`, lines))],
  teams: ['txt', (turns) => turns.flatMap(([who, lines], i) => [`${who}   ${at(i)}`, ...lines])],
  otter: ['txt', (turns) => turns.flatMap(([who, lines], i) => [`${who}  ${at(i)}`, ...lines, ''])],
  named: ['txt', (turns) => turns.flatMap(([who, lines], i) => [`${who} (${at(i)}):`, ...lines])],
  zoomSaved: ['txt', (turns) => turns.flatMap(([who, lines], i) => [`[${who}] 14:${at(i)}`, ...lines, ''])],
  zoomChat: ['txt', (turns) => turns.flatMap(([who, lines], i) => [`14:${at(i)} From ${who} to Everyone:`, ...lines.map((line) => `\t${line}`)])],
  teamsOld: ['txt', (turns) => turns.flatMap(([who, lines], i) => [`0:${at(i)}.0 --> 0:${at(i)}.900`, who, ...lines, ''])],
  srt: ['srt', (turns) => turns.flatMap(([who, lines], i) => [`${i + 1}`, `00:${at(i)},000 --> 00:${at(i)},900`, ...inline(who, lines), ''])],
  vtt: ['vtt', (turns) => ['WEBVTT', '', ...turns.flatMap(([who, lines], i) => [...(i % 3 ? [] : [`00:${at(i)}.000 --> 00:${at(i)}.900`]), ...inline(who, lines), ...(i % 3 === 2 ? [''] : [])])]]
}

// A line of speech; some have a colon or a time in them, which is no new speaker.
const speech = () => {
  const said = word()
  return pick([said, said, said, `${said}。`, `${said}: ${word()}`, `我的意见是q${said}：先不上线`, `${said} at 10:30`, `see https://x.y/${said}`, `10:30 ${said}`, `${said} 3:1`, `发言人2:10点${said}`, `Speaker 2:30 ${said}`])
}

// The same person, whatever width the brackets are and whoever a chat message was sent to.
const same = (shown, real) => shown.normalize('NFKC') === real.normalize('NFKC')

for (const [shape, [extension, build]] of Object.entries(SHAPES)) {
  test(`nothing is put under somebody else, whatever a name looks like: ${shape}`, () => {
    let attributed = 0
    for (let file = 0; file < 1500; file++) {
      const speakers = [pick(PLAIN), pick(PLAIN), ...Array.from({ length: 1 + random(3) }, odd)]
      const truth = new Map()
      const turns = Array.from({ length: 2 + random(9) }, () => {
        const who = pick(speakers)
        const lines = Array.from({ length: 1 + random(3) }, speech)
        for (const line of lines) for (const [token] of line.matchAll(/q[a-z]+q/g)) truth.set(token, who)
        return [who, lines]
      })
      const text = build(turns).join('\n')
      const read = parseSubtitles(text, `a.${extension}`)
      assert.ok(read.meeting, `${read.failure?.key}\n${text}`)
      const seen = new Set()
      for (const entry of read.meeting.transcript) {
        for (const [token] of `${entry.speaker}\n${entry.text}`.matchAll(/q[a-z]+q/g)) {
          if (!truth.has(token)) continue
          seen.add(token)
          if (!entry.speaker) continue
          attributed++
          assert.ok(same(entry.speaker, truth.get(token)), `${token}: said by ${truth.get(token)}, shown as ${entry.speaker}\n${text}`)
        }
      }
      assert.deepEqual([...truth.keys()].filter((token) => !seen.has(token)), [], `lost\n${text}`)
    }
    // Not passed by calling everything unknown.
    assert.ok(attributed > 1500, `${attributed} attributed`)
  })
}
