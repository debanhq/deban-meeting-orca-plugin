// The home page's calendar: days in this computer's time zone, the names on the rows, and what a press
// does. The page is stood in for by plain objects.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCalendar } from '../../src/calendar-view.js'
import { byDay, clockOf, dateOf, dayKey, dayOf, meetingName, minutesOf, monthGrid, weekOf } from '../../src/lib/calendar.js'
import { translator } from '../../src/lib/i18n.js'

const zone = (name, work) => {
  const before = process.env.TZ
  process.env.TZ = name
  try {
    return work()
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
}
const utc = (...parts) => Date.UTC(...parts) / 1000

test('a meeting is on the day it began by this computer’s clock, either side of midnight', () => {
  zone('Asia/Tokyo', () => {
    assert.equal(dayOf(utc(2026, 11, 24, 14, 59, 59)), '2026-12-24')
    assert.equal(dayOf(utc(2026, 11, 24, 15, 0, 0)), '2026-12-25')
    assert.equal(clockOf(utc(2026, 11, 24, 15, 0, 0)), '00:00')
  })
})

test('the same meeting is on another day after the time zone is changed', () => {
  const at = utc(2026, 11, 24, 23, 30)
  assert.equal(zone('Asia/Tokyo', () => dayOf(at)), '2026-12-25')
  assert.equal(zone('America/Los_Angeles', () => dayOf(at)), '2026-12-24')
  assert.equal(zone('America/Los_Angeles', () => clockOf(at)), '15:30')
})

test('a day when the clocks are moved is one day, in the week and in the month', () => {
  for (const [name, month, day] of [['America/Los_Angeles', 2, 8], ['America/Los_Angeles', 10, 1], ['Europe/London', 2, 29], ['America/Santiago', 8, 6], ['America/Havana', 2, 8]]) {
    zone(name, () => {
      const keys = monthGrid(2026, month).map(dayKey)
      assert.equal(new Set(keys).size, 42, `${name} ${month}`)
      const at = keys.indexOf(dayKey(new Date(2026, month, day, 12)))
      assert.equal(dayKey(dateOf(keys[at + 1])), keys[at + 1], name)
      assert.equal(weekOf(new Date(2026, month, day, 12)).map(dayKey).length, 7)
      // The first and last moments of that day are that day.
      for (const hour of [1, 23]) assert.equal(dayOf(new Date(2026, month, day, hour).getTime() / 1000), dayKey(new Date(2026, month, day, 12)), name)
    })
  }
})

test('weeks and months run over the end of a year', () => {
  assert.deepEqual(weekOf(new Date(2027, 0, 1, 12)).map(dayKey), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])
  const january = monthGrid(2027, 0).map(dayKey)
  assert.deepEqual([january[0], january[41]], ['2026-12-28', '2027-02-07'])
  assert.equal(monthGrid(2026, 11)[0].getDay(), 1)
})

test('by day, the newest day and the newest meeting of a day first; many on one day; none without a time first', () => {
  const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime() / 1000
  const many = Array.from({ length: 30 }, (_, n) => ({ id: `n${n}`, startedAt: at(24, 0, n) }))
  const days = byDay([{ id: 'old', startedAt: at(22, 9) }, { id: 'when' }, ...many, { id: 'late', startedAt: at(24, 23, 59) }])
  assert.deepEqual(days.map((day) => day.key), ['2026-12-24', '2026-12-22', ''])
  assert.equal(days[0].entries.length, 31)
  assert.deepEqual(days[0].entries.slice(0, 2).map((entry) => entry.id), ['late', 'n29'])
  assert.equal(days[0].entries.at(-1).id, 'n0')
})

test('a row’s name carries no date or time of its own, and says nothing where the meeting has no name', () => {
  const name = (title, titleBy) => meetingName({ title, titleBy })
  // Deban says who named it.
  assert.equal(name('会议 2026-12-24 10:00', ''), '')
  assert.equal(name('2026-12-24 10:00 先看一下这周的数字', 'auto'), '先看一下这周的数字')
  assert.equal(name('2026-12-24 10:00 2027-01-01 09:00 の話', 'auto'), '2027-01-01 09:00 の話')
  assert.equal(name('2026-12-24 10:00 budget', 'user'), '2026-12-24 10:00 budget')
  assert.equal(name('2026 roadmap', 'ai'), '2026 roadmap')
  // A Deban that does not: its own names are known by their shape.
  for (const unnamed of ['会议 2026-12-24 10:00', '會議 2026-12-24 10:00 (未正常結束)', '会議 2026-12-24 10:00（正常終了せず）', 'Meeting 2026-12-24 10:00 (not closed properly)']) assert.equal(name(unnamed), '', unnamed)
  assert.equal(name('2026-12-24 10:00 budget'), 'budget')
  assert.equal(name('会议纪要'), '会议纪要')
  assert.equal(meetingName({}), '')
  assert.deepEqual([minutesOf(0), minutesOf(20), minutesOf(2520), minutesOf(undefined)], [0, 1, 42, 0])
})

// The calendar as drawn, with a clock the test sets.
const h = (tag, props = {}, ...children) => ({ tag, ...props, children: children.flat(Infinity).filter((each) => each !== null && each !== undefined && each !== false) })
const walk = (node, seen = []) => {
  if (node && typeof node === 'object') {
    seen.push(node)
    for (const child of node.children ?? []) walk(child, seen)
  }
  return seen
}
const find = (node, id) => walk(node).find((each) => each.id === id)
const words = (node) => (typeof node === 'string' ? node : (node?.children ?? []).map(words).join(''))

function drawn(entries, today = new Date(2026, 11, 24, 16), language = 'zh') {
  const clock = { now: today.getTime() }
  const opened = []
  const view = createCalendar({ h, t: translator(language), language: () => language, icon: (name) => ({ tag: 'svg', name, children: [] }), render: () => {}, open: (id) => opened.push(id), now: () => clock.now })
  const calendar = () => view.calendar(entries)
  const list = (live) => view.list(entries, live)
  const press = (id) => find(calendar(), id).onclick()
  const listed = () => walk(list()).filter((each) => String(each.id).startsWith('recent-')).map((each) => each.id.slice(7))
  const marked = () => walk(calendar()).filter((each) => String(each.class).split(' ').includes('sel')).map((each) => each['data-day'])
  const month = () => words(find(calendar(), 'cal-month'))
  return { view, clock, opened, calendar, list, press, listed, marked, month }
}
const meeting = (id, month, day, hour = 10, year = 2026) => ({ id, startedAt: new Date(year, month - 1, day, hour).getTime() / 1000 })
const SOME = [meeting('a', 12, 24, 10), meeting('b', 12, 24, 15), meeting('c', 12, 22), meeting('d', 11, 17)]

test('it opens at today with everything listed; a day shows that day alone, and pressed again all', () => {
  const x = drawn(SOME)
  assert.deepEqual(x.marked(), ['2026-12-24'])
  assert.deepEqual(x.listed(), ['b', 'a', 'c', 'd'])
  assert.equal(find(x.calendar(), 'cal-today').disabled, true)
  x.press('day-2026-12-22')
  assert.deepEqual(x.listed(), ['c'])
  assert.deepEqual(x.marked(), ['2026-12-22'])
  // Today is ringed while another day is picked.
  assert.match(find(x.calendar(), 'day-2026-12-24').class, /\bnow\b/)
  assert.equal(find(x.calendar(), 'cal-today').disabled, false)
  x.press('day-2026-12-22')
  assert.deepEqual(x.listed(), ['b', 'a', 'c', 'd'])
  x.press('day-2026-12-21')
  x.press('cal-today')
  assert.deepEqual([x.marked(), x.listed().length], [['2026-12-24'], 4])
})

test('a day with nothing has a grey picture and no words; days to come cannot be picked', () => {
  const x = drawn(SOME)
  x.press('day-2026-12-23')
  const none = x.list()
  assert.equal(none.id, 'day-none')
  assert.equal(words(none), '')
  assert.equal(none['aria-label'], '那天没有会议')
  assert.equal(find(x.calendar(), 'day-2026-12-25').disabled, true)
})

test('the month is whole and as tall every month, and goes back no further than the oldest meeting', () => {
  const x = drawn(SOME)
  const height = () => walk(x.calendar()).filter((each) => String(each.class).split(' ').includes('day')).length
  assert.equal(height(), 7)
  x.press('cal-month')
  assert.equal(height(), 42)
  assert.equal(x.month(), '12月')
  assert.equal(find(x.calendar(), 'cal-next').disabled, true)
  x.press('cal-prev')
  assert.equal(x.month(), '11月')
  assert.equal(height(), 42)
  assert.equal(find(x.calendar(), 'cal-prev').disabled, true, 'the oldest meeting is in November')
  // A day picked keeps the month open: the calendar does not jump.
  x.press('day-2026-11-17')
  assert.equal(height(), 42)
  assert.deepEqual(x.listed(), ['d'])
  x.press('cal-today')
  assert.deepEqual([height(), x.month()], [7, '12月'])
})

test('a month of another year is named with it, this year’s without', () => {
  const x = drawn([meeting('a', 12, 30, 10, 2026), meeting('b', 1, 5, 10, 2027)], new Date(2027, 0, 6, 12))
  x.press('cal-month')
  assert.equal(x.month(), '1月')
  x.press('cal-prev')
  assert.equal(x.month(), '2026年12月')
  assert.match(words(x.list()), /2026年12月30日/)
  assert.match(words(x.list()), /5 日 周二/)
})

test('after midnight today is the next day, unless another is picked', () => {
  const x = drawn(SOME, new Date(2026, 11, 24, 23, 59, 59))
  const before = x.view.state()
  x.clock.now += 2000
  assert.notDeepEqual(x.view.state(), before)
  assert.deepEqual(x.marked(), ['2026-12-25'])
  assert.equal(x.listed().length, 4)
})

test('a meeting begun brings the calendar back to today', () => {
  const x = drawn(SOME)
  x.press('cal-month')
  x.press('cal-prev')
  x.press('day-2026-11-17')
  x.view.home()
  assert.deepEqual([x.marked(), x.listed().length, x.month()], [['2026-12-24'], 4, '12月'])
})

test('the meeting being recorded says so on its row and nothing else', () => {
  const x = drawn([{ ...meeting('a', 12, 24, 16), title: '会议 2026-12-24 16:00', titleBy: '' }, { ...meeting('b', 12, 24, 10), title: 'Weekly', titleBy: 'user', duration: 2520 }])
  const rows = walk(x.list('a')).filter((each) => String(each.id).startsWith('recent-'))
  assert.equal(words(rows[0]), '16:00录音中')
  assert.equal(words(rows[1]), '10:00Weekly42 分')
})
