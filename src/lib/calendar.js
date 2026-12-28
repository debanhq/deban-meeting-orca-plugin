// The home page's days: all in this computer's time zone. A day is named 'YYYY-MM-DD'. Dates are
// built at noon, so that a day when the clock is moved is still one day.
const pad2 = (n) => String(n).padStart(2, '0')

export const dayKey = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
export const dayOf = (seconds) => dayKey(new Date(seconds * 1000))
export const dateOf = (key) => {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12)
// Monday first.
const mondayOf = (date) => addDays(date, -((date.getDay() + 6) % 7))

/** The seven days of the week that holds this one. */
export const weekOf = (date) => Array.from({ length: 7 }, (_, at) => addDays(mondayOf(date), at))
/** Six weeks that hold the month, so that the calendar is as tall for every month. */
export const monthGrid = (year, month) => Array.from({ length: 42 }, (_, at) => addDays(mondayOf(new Date(year, month, 1, 12)), at))
/** A month as one number, to step through and to compare. */
export const monthNumber = (date) => date.getFullYear() * 12 + date.getMonth()

/** By day, the newest day first and the newest meeting of a day first. Those with no time come last. */
export function byDay(entries) {
  const timed = entries.filter((entry) => Number.isFinite(entry.startedAt)).sort((a, b) => b.startedAt - a.startedAt)
  const days = []
  for (const entry of timed) {
    const key = dayOf(entry.startedAt)
    if (days.at(-1)?.key !== key) days.push({ key, entries: [] })
    days.at(-1).entries.push(entry)
  }
  const untimed = entries.filter((entry) => !Number.isFinite(entry.startedAt))
  return untimed.length ? [...days, { key: '', entries: untimed }] : days
}

// The time and the first words, as Deban writes an 'auto' title; and the time alone as it names a
// meeting nothing was said in, or, before it said who named a meeting, any meeting not renamed.
const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} /
const UNNAMED = /^(会议|會議|会議|Meeting) \d{4}-\d{2}-\d{2} \d{2}:\d{2}( ?[(（][^)）]*[)）])?$/

/**
 * What a row calls a meeting, with no date or time that stands beside it already; '' where it has no
 * name of its own, or none that was read.
 */
export function meetingName({ title, titleBy } = {}) {
  if (typeof title !== 'string' || !title) return ''
  if (titleBy === '') return ''
  if (titleBy === 'ai' || titleBy === 'user') return title
  if (titleBy === 'auto') return title.replace(STAMP, '')
  // A Deban that does not say who named it.
  return UNNAMED.test(title) ? '' : title.replace(STAMP, '')
}

export const clockOf = (seconds) => {
  const at = new Date(seconds * 1000)
  return `${pad2(at.getHours())}:${pad2(at.getMinutes())}`
}
/** Whole minutes, at least one for a meeting that has any length. */
export const minutesOf = (seconds) => (Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0)
