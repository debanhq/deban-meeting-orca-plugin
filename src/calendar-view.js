// The home page's calendar over the list of meetings recorded from here: one week, or the whole
// month, with a dot under each day that has a meeting. Only today and earlier days can be picked.
// Every name of a meeting reaches the page as text.
import { byDay, clockOf, dateOf, dayKey, dayOf, meetingName, minutesOf, monthGrid, monthNumber, weekOf } from './lib/calendar.js'

export function createCalendar({ h, t, language, icon, render, open, now = () => Date.now() }) {
  // The day whose meetings alone are listed, or '' for all of them; and the month shown whole, as one
  // number, or null while one week is shown.
  let picked = ''
  let month = null

  const today = () => dayKey(new Date(now()))
  const home = () => {
    picked = ''
    month = null
  }
  const redraw = (id) => {
    render()
    if (id) globalThis.document?.getElementById(id)?.focus({ preventScroll: true })
  }
  const format = (date, options) => new Intl.DateTimeFormat(language(), options).format(date)
  const weekdays = () => weekOf(dateOf(today())).map((date) => (language() === 'en' ? format(date, { weekday: 'short' }).slice(0, 2) : format(date, { weekday: 'narrow' })))

  const monthName = (number) => {
    const date = new Date(Math.floor(number / 12), number % 12, 1, 12)
    const thisYear = date.getFullYear() === new Date(now()).getFullYear()
    return format(date, { month: language() === 'en' ? 'long' : 'short', ...(thisYear ? {} : { year: 'numeric' }) })
  }
  // Over a day's rows: the day and weekday, with the month, and the year, only where they are others.
  const dayName = (key) => {
    const date = dateOf(key)
    const current = dateOf(today())
    if (monthNumber(date) === monthNumber(current)) {
      const weekday = format(date, { weekday: 'short' })
      if (language() === 'ja') return `${date.getDate()}日(${weekday})`
      if (language() === 'en') return `${weekday} ${date.getDate()}`
      return `${date.getDate()} 日 ${weekday}`
    }
    return format(date, { month: 'short', day: 'numeric', weekday: 'short', ...(date.getFullYear() === current.getFullYear() ? {} : { year: 'numeric' }) })
  }

  const small = (id, name, label, run, { disabled = false, hidden = false } = {}) => {
    const made = h('button', { type: 'button', class: hidden ? 'icon-btn gone' : 'icon-btn', id, 'aria-label': label, title: label, onclick: run }, icon(name, 16))
    made.disabled = disabled || hidden
    return made
  }

  /** `entries`: the meetings listed, each with `startedAt` where known. */
  function calendar(entries) {
    const todays = today()
    const current = dateOf(todays)
    const dotted = new Map()
    for (const entry of entries) {
      if (!Number.isFinite(entry.startedAt)) continue
      const key = dayOf(entry.startedAt)
      dotted.set(key, (dotted.get(key) ?? 0) + 1)
    }
    const oldest = [...dotted.keys()].sort()[0]
    const first = Math.min(oldest ? monthNumber(dateOf(oldest)) : monthNumber(current), monthNumber(current))
    const whole = month !== null
    const shownMonth = whole ? month : monthNumber(dateOf(picked || todays))
    const away = (picked !== '' && picked !== todays) || (whole && month !== monthNumber(current))

    const cell = (date, at, dates) => {
      const key = dayKey(date)
      const outside = whole && monthNumber(date) !== month
      const chosen = !outside && key === (picked || todays)
      const count = outside ? 0 : dotted.get(key) ?? 0
      const made = h(
        'button',
        {
          type: 'button',
          // A last week wholly of the next month is not drawn, and keeps its place.
          class: ['day', chosen ? 'sel' : '', key === todays && !chosen ? 'now' : '', whole && dates.slice(at - (at % 7), at - (at % 7) + 7).every((day) => monthNumber(day) !== month) ? 'gone' : ''].filter(Boolean).join(' '),
          id: outside ? undefined : `day-${key}`,
          'data-day': key,
          'aria-label': `${format(date, { month: 'long', day: 'numeric', weekday: 'short' })}${count ? ` · ${t('cal_count', count)}` : ''}`,
          'aria-pressed': String(picked === key),
          onclick: () => {
            // Pressed again, all of them are listed again. The calendar stays as tall as it was.
            picked = picked === key ? '' : key
            redraw(`day-${key}`)
          }
        },
        h('span', {}, String(date.getDate())),
        count ? h('i', { 'aria-hidden': 'true' }) : null
      )
      made.disabled = outside || key > todays
      return made
    }

    const title = h(
      'button',
      {
        type: 'button',
        class: 'cal-month',
        id: 'cal-month',
        'aria-expanded': String(whole),
        onclick: () => {
          month = whole ? null : shownMonth
          redraw('cal-month')
        }
      },
      monthName(shownMonth),
      icon(whole ? 'up' : 'down', 14)
    )
    const step = (by) => () => {
      month += by
      redraw(by < 0 ? 'cal-prev' : 'cal-next')
    }
    return h(
      'section',
      { class: whole ? 'card cal whole' : 'card cal', id: 'calendar' },
      h(
        'div',
        { class: 'cal-head' },
        whole ? small('cal-prev', 'back', t('cal_prev'), step(-1), { disabled: month <= first }) : null,
        title,
        whole ? small('cal-next', 'next', t('cal_next'), step(1), { disabled: month >= monthNumber(current) }) : null,
        h('span', { class: 'sp' }),
        // Always there, so that the calendar is as tall with it as without.
        small('cal-today', 'today', t('cal_today'), () => {
          home()
          redraw('cal-month')
        }, { hidden: !away })
      ),
      h(
        'div',
        { class: 'cal-grid' },
        weekdays().map((name) => h('span', { class: 'dow', 'aria-hidden': 'true' }, name)),
        (whole ? monthGrid(Math.floor(month / 12), month % 12) : weekOf(dateOf(picked || todays))).map(cell)
      )
    )
  }

  const row = (entry, recording) => {
    const name = meetingName(entry)
    const minutes = minutesOf(entry.duration)
    return h(
      'li',
      {},
      h(
        'button',
        { type: 'button', class: recording ? 'meet going' : 'meet', id: `recent-${entry.id}`, 'data-meeting': entry.id, onclick: () => open(entry.id) },
        h('time', {}, Number.isFinite(entry.startedAt) ? clockOf(entry.startedAt) : ''),
        recording ? h('span', { class: 'rec-dot', 'aria-hidden': 'true' }) : null,
        h('span', { class: name || recording ? 'name' : 'name unnamed' }, recording ? t('live_recording') : name || t('cal_meeting')),
        recording || !minutes ? null : h('span', { class: 'long' }, t('cal_minutes', minutes))
      )
    )
  }

  /**
   * The rows, under their days: of every day, or of the one picked. A picked day with nothing has a
   * grey picture and no words. `live`: the meeting being recorded now, if one is.
   */
  function list(entries, live) {
    const days = byDay(entries).filter((day) => !picked || day.key === picked)
    if (!days.length) return picked ? h('p', { class: 'day-none', id: 'day-none', role: 'img', 'aria-label': t('cal_noneThatDay'), title: t('cal_noneThatDay') }, icon('wave', 32)) : null
    return h(
      'ul',
      { id: 'recent' },
      days.flatMap((day) => [
        day.key ? h('li', {}, h('h2', { class: 'day-head' }, dayName(day.key))) : null,
        ...day.entries.map((entry) => row(entry, entry.id === live))
      ])
    )
  }

  return {
    calendar,
    list,
    /** Back to today, with everything listed: as when a meeting is begun. */
    home,
    /** What a redraw depends on. */
    state: () => [today(), picked, month]
  }
}
