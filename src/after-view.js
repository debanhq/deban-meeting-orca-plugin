// What follows a recorded meeting: the summary, the decisions, the to-dos, each with the words it
// rests on, and the transcript, in the order of the desktop app's own page. One button copies all of
// it, or the to-dos that are ticked. Nothing is ticked until the person ticks it.
import { copiedText, meetingTime, withLines } from './lib/meeting-record.js'
import { chip, speakerTones, tongueOf } from './parts.js'

const EVERY_PART = ['summary', 'decisions', 'todos', 'transcript']
// How long the button shows that it copied.
const TICK_MS = 1500

export function createAfter({ h, t, render, openApp, icon = () => null, tone = speakerTones(), copy = () => false }) {
  // By meeting, so that ticks stay while the person looks at another page.
  const ticks = new Map()
  // The meeting just copied, and the one whose copy did not arrive.
  let done = ''
  let failed = ''

  const ticked = (id) => {
    if (!ticks.has(id)) ticks.set(id, new Set())
    return ticks.get(id)
  }

  const parts = (meeting, lines) => ({
    summary: withLines(meeting.summary ?? [], lines),
    decisions: withLines(meeting.decisions ?? [], lines),
    todos: withLines(meeting.todos ?? [], lines)
  })

  // What is lacking is said in the copy too.
  const notes = (meeting, working) => [
    working ? t('copy_unfinished') : null,
    !working && (!meeting.complete || meeting.computerSilent) ? t('recordMayLack') : null
  ].filter(Boolean)

  const head = (title, count) => h('div', { class: 'section-head' }, h('h2', {}, title, count ? [' ', h('span', { class: 'count' }, String(count))] : null))

  const points = (where, title, items) =>
    items.length ? [head(title), h('ul', { class: 'card pad points', id: where }, items.map((item) => h('li', {}, item.text)))] : null

  function todoRow(meeting, item) {
    const chosen = ticked(meeting.id)
    const box = h('input', {
      type: 'checkbox',
      id: `todo-check-${item.index}`,
      onchange: (event) => {
        if (event.target.checked) chosen.add(item.index)
        else chosen.delete(item.index)
        done = ''
        render()
      }
    })
    box.checked = chosen.has(item.index)
    const tongue = tongueOf(item.line?.lang)
    return h(
      'li',
      { class: box.checked ? 'card tcard checked' : 'card tcard', id: `todo-${item.index}` },
      h('label', { class: 'todo-head' }, box, h('span', { class: 'todo-text' }, item.text)),
      h(
        'div',
        { class: 'todo-body' },
        item.line
          ? h(
              'div',
              { class: 'quote' },
              h('q', { lang: tongue?.[1] }, item.line.text),
              h('div', { class: 'who-line' }, item.line.unsure ? chip(h, t, item.line, tone) : null, h('span', { class: 'ts' }, meetingTime(item.line.at)))
            )
          // No line of the meeting is behind it: the only way to see that the AI made it up.
          : h('span', { class: 'nosource', role: 'img', 'aria-label': t('s_noSource'), title: t('s_noSource') }, icon('question', 18))
      )
    )
  }

  const todoList = (meeting, items) =>
    items.length ? [head(t('sum_todos'), items.length), h('ul', { class: 'todos', id: 'todos' }, items.map((item) => todoRow(meeting, item)))] : null

  // Set up and still nothing: Deban does not say why, so only that, and the way to look there.
  const none = () =>
    h(
      'div',
      { class: 'row', id: 'after-none' },
      h('p', { class: 'short' }, t('s_noSummary')),
      h('button', { type: 'button', class: 'icon-btn open', id: 'after-open', 'aria-label': t('new_openApp'), title: t('new_openApp'), onclick: openApp }, icon('next', 18))
    )

  return {
    /** How many to-dos are ticked. */
    ticked: (meeting) => ticked(meeting.id).size,
    /** Whether this meeting was just copied. */
    copied: (meeting) => done === meeting.id,

    /** The ticked to-dos, or with none ticked all of it. */
    copyAll(meeting, lines, working) {
      const all = parts(meeting, lines)
      const chosen = ticked(meeting.id)
      const what = chosen.size
        ? { todos: all.todos.filter((item) => chosen.has(item.index)), parts: ['todos'] }
        : { ...all, parts: EVERY_PART }
      const arrived = copy(copiedText({ meeting, lines, ...what, notes: notes(meeting, working) }, t))
      done = arrived ? meeting.id : ''
      failed = arrived ? '' : meeting.id
      render()
      if (arrived) {
        setTimeout(() => {
          if (done !== meeting.id) return
          done = ''
          render()
        }, TICK_MS)
      }
    },

    /** The part of the page that scrolls. `captions` is the list of lines, drawn once elsewhere. */
    body({ meeting, lines, captions, aiSet, working = false }) {
      const all = parts(meeting, lines)
      const any = all.summary.length + all.decisions.length + all.todos.length > 0
      return [
        failed === meeting.id ? h('p', { class: 'short', id: 'copy-failed', role: 'alert' }, t('copy_failed')) : null,
        points('summary', t('sum_summary'), all.summary),
        points('decisions', t('sum_decisions'), all.decisions),
        todoList(meeting, all.todos),
        // A meeting with not a word in it is said to be that, whatever else it lacks.
        working ? null
          : !lines.length && meeting.complete !== false ? h('p', { class: 'short', id: 'after-no-speech' }, t('s_noSpeech'))
            : any || !aiSet ? null : none(),
        lines.length
          ? [head(t('transcriptHeading')), h('section', { class: 'card script', id: 'script' }, captions)]
          : null
      ]
    },

    /** Another page was gone to: what was said of a copy is over. */
    left: () => (done = failed = '')
  }
}
