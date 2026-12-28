// Pieces the recording pages share. Every word of a meeting is put on the page as text, never as
// markup; a language or a sound notice sent from outside is only used where it is one of those listed.
import { meetingTime } from './lib/meeting-record.js'

// The panel's own name at the top of its pages. A trial copy is given another in this line.
export const PANEL_NAME = 'Deban Meeting'

// The tag beside a line, and the language the line is marked as.
const TONGUES = { zh: ['ZH', 'zh-CN'], ja: ['JA', 'ja'], en: ['EN', 'en'] }
export const tongueOf = (lang) => (Object.hasOwn(TONGUES, lang) ? TONGUES[lang] : null)

// The sentence for each notice of Deban's GET /v1/sound. `alone` is for the ones that read
// otherwise when the microphone is not being recorded either; `settings` is what the button beside
// the sentence opens in System Settings.
const NOTICES = {
  lid_closed: { key: 'new_lid' },
  computer_waiting: { key: 'sound_computer_waiting', alone: 'sound_computer_waiting_alone' },
  computer_denied: { key: 'sound_computer_denied', alone: 'sound_computer_denied_alone', settings: 'computer' },
  computer_deaf: { key: 'sound_computer_deaf' },
  computer_stuck: { key: 'sound_computer_lost', alone: 'sound_computer_lost_alone' },
  computer_lost: { key: 'sound_computer_lost', alone: 'sound_computer_lost_alone' },
  mic_missing: { key: 'app_micOnlyOthers', settings: 'microphone' },
  // Said in two steps: while it is being connected again, and only then with a way to the settings.
  computer_silent: { key: 'live_computer_silent' },
  computer_still_silent: { key: 'new_stillSilent', settings: 'computer' },
  computer_maybe_silent: { key: 'sound_computer_maybe' },
  computer_unsure: { key: 'sound_computer_unsure', settings: 'computer' },
  mic_silent: { key: 'sound_mic_silent' },
  computer_not_heard: { key: 'new_notYetHelp' },
  not_recognised: { key: 'sound_not_recognised' },
  no_voice: { key: 'sound_no_voice' }
}
export function noticeOf(sound) {
  if (!sound || !Object.hasOwn(NOTICES, sound.notice)) return null
  const { key, alone, settings } = NOTICES[sound.notice]
  return { key: alone && (!sound.microphone || sound.microphone.heard === 'no') ? alone : key, settings }
}

/** A color for each speaker, in the order they are first heard. */
export function speakerTones() {
  const seen = new Map()
  return (name) => {
    if (!name) return ''
    if (!seen.has(name)) seen.set(name, seen.size % 4)
    return ` c${seen.get(name)}`
  }
}

// `unsure`: heard by the microphone while it could not be told that the computer's sound arrives,
// so maybe not the person's own. Said in the panel's language, whatever the app's is.
export const chip = (h, t, entry, tone) =>
  entry.unsure
    ? h('span', { class: 'spk unsure' }, entry.speaker || t('live_unsure'))
    : h('span', { class: entry.self ? 'spk me' : `spk${tone(entry.speaker)}` }, entry.speaker || (entry.self ? t('live_me') : t('recNoSpeaker')))

/** One line of the captions. */
export function caption(h, t, entry, tone) {
  const tongue = tongueOf(entry.lang)
  return h(
    'li',
    { class: 'cap entry' },
    h(
      'div',
      { class: 'who-line' },
      h('span', { class: 'ts' }, meetingTime(entry.at)),
      chip(h, t, entry, tone),
      tongue ? h('span', { class: 'lang', 'aria-hidden': 'true' }, tongue[0]) : null
    ),
    h('p', { class: 'said', lang: tongue?.[1] }, entry.text),
    entry.translation ? h('p', { class: 'tr' }, entry.translation) : null
  )
}

/** The bar at the top of a recording page. `heading` is what focus goes to. */
export function topBar(h, icon, { back, backLabel, heading, note, pill, app, busy }) {
  return h(
    'header',
    { class: 'bar' },
    back ? h('button', { type: 'button', class: 'icon-btn back', id: 'back', 'aria-label': backLabel, title: backLabel, onclick: back, disabled: busy }, icon('back', 18)) : null,
    h('span', { class: 'mark small' }, icon('leaves')),
    h('div', { class: app ? 'title app' : 'title' }, h('h1', { id: 'heading', tabindex: -1 }, heading), note ?? null),
    pill ?? null
  )
}

export const notice = (h, icon, words, { id, role = 'status', actions = [] } = {}) =>
  h(
    'div',
    { class: 'notice', id, role },
    ...[icon('warn', 14), h('div', {}, ...[h('p', {}, words), actions.length ? h('div', { class: 'notice-acts' }, ...actions) : null].filter(Boolean))].filter(Boolean)
  )
