// The recording pages: what Deban is doing, the captions and a few buttons, and what the home page
// says of them. All of it comes from the plugin's process, which is the only one that talks to Deban.
// As little as can be is written on a page: pictures, shapes and a few words; the long sentence for
// whatever went wrong is under "Details".
import { APP } from './lib/app-name.js'
import { dayAndTime, meetingTime, pauseWords } from './lib/meeting-record.js'
import { kindOf } from './lib/short.js'
import { createCalendar } from './calendar-view.js'
import { createAgentPage } from './agent-view.js'
import { PANEL_NAME, caption, noticeOf, speakerTones, topBar } from './parts.js'
import { createAfter } from './after-view.js'

const EVERY_MS = 1000
// The home page only says whether a meeting is going on, or paused: as soon as the recording page
// does, for a meeting paused or ended in Deban's own window or menu.
const HOME_MS = 1000
// Volume and what is heard: four times a second during a meeting, every five seconds otherwise.
const LEVEL_MS = 250
const PAUSED_TICKS = 4
const SLOW_TICKS = 20
// How long a button that copied shows that it did.
const COPIED_MS = 1500

export function createRecord({ h, t, language, render, leave, address, icon = () => null, enter = () => {}, copy = () => false, announce = () => {}, now, enterAgent = () => {}, settle = 600, endWait = 10_000 }) {
  let shown = { phase: 'idle' }
  let rev = -1
  let count = 0
  let timer = null
  let ear = null
  let atHome = false
  let asking = false
  let listening = false
  let skip = 0
  // The last answer to record.level, where this Deban and this plugin give one.
  let sound = null
  let drawn = ''
  // The bars of the page as last drawn, so that a new level moves them and draws nothing else.
  let bars = {}
  // Whether the person is being asked about disconnecting, or about restarting the recorder.
  let parting = false
  let restarting = false
  // The consent button was pressed and the meeting is not there yet: the page it was pressed on stays.
  let beginning = false
  // What "copy the problem details" would copy, shown before it is copied.
  let details = null
  // Which button has just copied, and which "Details" are open: kept over a redraw.
  let copiedKey = ''
  const unfolded = new Set()
  // Whether where the download comes from is shown.
  let sources = false
  // The meeting in which the computer's sound was found not to be allowed.
  let deniedIn = ''
  // When the microphone was asked for from the notice: the system's box is then waited for.
  let micAsked = 0
  // The titles and lengths the recent meetings have been shown with.
  const titles = new Map()
  // Whether the next answer is the first since the panel was loaded: Orca loads it again after its
  // settings have been open, and during a meeting it then goes straight back to that.
  let opening = true
  let tone = speakerTones()
  // The meeting whose end was just pressed: shown as being finished before Deban says so.
  let ending = ''
  // Whether it was decided, once, what the panel opens on.
  let welcomed = false
  const list = h('ol', { id: 'live-lines', 'aria-live': 'polite' })
  const elapsed = h('span', { id: 'live-clock' })
  const homeElapsed = h('span', { class: 'ts-home' })
  // Every line of the meeting, for what is copied of it.
  // Every line of the meeting, for what is copied of it.
  let entries = []
  // The ended meeting the person has put away, to begin another: it stays put away if Deban
  // writes more of it afterwards. Where no meeting is named, the reading of it.
  let dismissed = -1
  const onPage = () => shown.meeting?.id ?? rev
  // A refusal stays on the page until the person does something else.
  let refusal = ''
  // Whether it was the restart that was refused: the same codes are said of clearing.
  let restarted = false
  const before = { meetings: [] }
  // What clearing would take away, while the person is being asked.
  let confirming = null
  let deleting = false
  // The meeting language pressed on the start page and not yet used to begin one; '' for none.
  let tongue = ''
  // “Connect and list” was pressed on the home page: connecting, with nothing that records.
  let linking = false
  let alsoModels = false

  const request = (name, input) => window.orca.plugin.request(name, input)
  const cal = createCalendar({
    h,
    t,
    language,
    icon,
    render,
    now,
    open: (id) => {
      dismissed = -1
      enter()
      void ask('record.open', { id })
    }
  })
  // The recorder was asked to start so that the names of the meetings can be read; how many times
  // the list is asked again while it does.
  let woken = false
  let again = 0
  const agent = createAgentPage({
    h,
    t,
    icon,
    render,
    shown: () => shown,
    ask: (name, input) => ask(name, input),
    copy: (text) => copy(text),
    announce,
    head: () => topBar(h, icon, { back: leave, backLabel: t('backToList').replace(/^‹\s*/, ''), heading: PANEL_NAME }),
    refused: () => refused()
  })
  const after = createAfter({ h, t, render, icon, tone: (name) => tone(name), copy: (text) => copy(text), openApp: () => ask('record.act', { action: 'show' }) })

  // Opened with no Deban Meeting found and no earlier meeting: straight to what would be downloaded.
  // Asked with no yes, so nothing is started by it.
  function welcome() {
    if (welcomed || !atHome || !before.read || !shown.deban) return
    welcomed = true
    if (shown.deban !== 'none' || before.meetings.length || shown.phase !== 'idle') return
    enter()
    void begin({ fresh: true })
  }

  // The meetings recorded from here.
  async function choices() {
    const meetings = await request('record.meetings').catch(() => null)
    const listed = meetings?.ok ? meetings.meetings.slice(0, 100) : []
    // Whether the list was answered for, and what Deban said when it was read just now.
    before.read ||= meetings?.ok === true
    before.complete = meetings?.ok === true && meetings.complete === true
    before.elsewhere = meetings?.ok === true && meetings.elsewhere === true
    // A recorder left alone is not asked for the titles: those already shown stay, in this page only.
    for (const entry of listed) {
      if (entry.title || typeof entry.titleBy === 'string') titles.set(entry.id, { title: entry.title, titleBy: entry.titleBy, duration: entry.duration })
      else if (!meetings.unread) titles.delete(entry.id)
    }
    before.meetings = listed.map((entry) => (entry.title || !titles.has(entry.id) ? entry : { ...entry, ...titles.get(entry.id) }))
    nameThem()
    render()
    welcome()
  }

  // Where a meeting's name was not read because the recorder is not running, it is started, with
  // nothing recorded, and the list asked for again while it comes up. Once for this load.
  function nameThem() {
    if (!atHome || woken || !before.meetings.some((entry) => !entry.title && typeof entry.titleBy !== 'string')) return
    woken = true
    void Promise.resolve(request('record.wake', { names: true })).catch(() => {})
    const later = () => {
      again += 1
      if (again > 5) return
      setTimeout(() => {
        if (atHome && before.meetings.some((entry) => !entry.title && typeof entry.titleBy !== 'string')) void choices().then(later)
      }, again * 1500).unref?.()
    }
    later()
  }

  const line = (entry) => caption(h, t, entry, tone)
  // The rows that say where the meeting was paused, and those a later line already stands under.
  let pauseRows = new Map()
  let followed = new Set()
  const pauseRow = (pause) => {
    if (!pauseRows.has(pause.at)) pauseRows.set(pause.at, h('li', { class: 'cap pause hint' }, pauseWords(pause, t)))
    return pauseRows.get(pause.at)
  }
  // New lines go under the pauses that began before them. A pause no line has come after stays last,
  // also when a line said before it arrives during it.
  function addLines(added, pauses) {
    const fresh = pauses.some((pause) => !pauseRows.has(pause.at))
    if (!added.length && !fresh) return
    for (const entry of added) {
      for (const pause of pauses) {
        if (followed.has(pause.at) || !(pause.at < entry.at)) continue
        followed.add(pause.at)
        list.append(pauseRow(pause))
      }
      list.append(line(entry))
    }
    for (const pause of pauses) if (!followed.has(pause.at)) list.append(pauseRow(pause))
  }

  // The meeting as the page takes it: one that was put away is not shown again.
  const pagePhase = () => {
    if (ending && shown.phase === 'meeting' && shown.meeting?.id === ending) return 'finishing'
    return ['ended', 'failed', 'lost'].includes(shown.phase) && dismissed === onPage() ? 'idle' : shown.phase
  }
  // The press on "End": the page changes at once, and goes back, saying so, if nothing came of it.
  async function end() {
    const id = shown.meeting?.id
    ending = id
    redraw()
    await ask('record.act', { action: 'end' })
    setTimeout(() => {
      if (ending !== id) return
      ending = ''
      refusal = 'failed'
      redraw()
    }, endWait).unref?.()
  }

  const soundSignature = () =>
    sound && [sound.notice, sound.microphone?.heard, sound.computer?.heard]
  const signature = () =>
    JSON.stringify([shown.phase, shown.code, shown.why, shown.note, shown.version, shown.actionFailed,
      shown.meeting?.state, shown.meeting?.complete, shown.meeting?.reason, shown.meeting?.inDeban, shown.meeting?.title,
      shown.meeting?.missing, shown.meeting?.pauses?.length, shown.meeting?.hasAudio, shown.savesAudio, shown.meetingLanguage, shown.languageInDeban, shown.update?.bytes, tongue, shown.deban, cal.state(), shown.agent, shown.agentElsewhere, agent.state(), linking, shown.meeting?.recordingFailed, shown.meeting?.recordingInCopy, shown.meeting?.recordingCopyPartial, shown.meeting?.recordingSaved, shown.meeting?.recordingStoppedAt, shown.meeting?.linesUnsaved, shown.meeting?.computerSilent, shown.downloaded,
      shown.meeting?.recordingHeld, shown.meeting?.recordingFromCopy, shown.appName, shown.setup && [shown.setup.ready, shown.setup.permissions, shown.setup.models?.state, shown.setup.models?.reason, Math.floor((shown.setup.models?.done ?? 0) / 1e6)], shown.problem, shown.needBytes, shown.own, shown.answerIn, shown.leftover?.id, shown.held, shown.unstarted, shown.unsure, shown.quiet,
      shown.connected, shown.fault, shown.microphone, micWaiting(), shown.code === 'noAnswer', refusal, confirming, deleting, dismissed, parting, restarting, beginning, ending, details, copiedKey, sources, Math.floor((shown.done ?? 0) / 1e6), count > 0, soundSignature()])
  function redraw() {
    const now = signature()
    if (now === drawn) return
    drawn = now
    render()
  }

  // Lines are added to the list that is there; everything else is drawn again only when it changes.
  function take(answer) {
    if (answer.rev !== rev) {
      rev = answer.rev
      count = 0
      entries = []
      tone = speakerTones()
      list.replaceChildren()
      pauseRows = new Map()
      followed = new Set()
    }
    const pauses = answer.meeting?.pauses ?? []
    if (answer.from === count && !answer.lines.length) addLines([], pauses)
    if (answer.from === count && answer.lines.length) {
      const box = globalThis.document?.getElementById('live-scroll')
      const follows = box && box.scrollHeight - box.scrollTop - box.clientHeight < 8
      addLines(answer.lines, pauses)
      entries.push(...answer.lines)
      count += answer.lines.length
      if (follows) box.scrollTop = box.scrollHeight
    }
    // Something may be being recorded: the person is asked, and only a yes restarts.
    if (answer.actionFailed === 'confirm_restart') restarting = true
    else if (answer.actionFailed) refusal = answer.actionFailed
    if (answer.actionFailed) micAsked = 0
    if (answer.confirm) confirming = answer.confirm
    const moved = answer.phase !== shown.phase
    if (ending && (answer.actionFailed || answer.phase !== 'meeting' || answer.meeting?.id !== ending)) ending = ''
    shown = answer
    // Begun with it, Deban remembers it: what it says is shown from here.
    if (answer.phase === 'meeting') tongue = ''
    // Begun or ended: the sound is asked about at once, not at the slow pace of the page before.
    if (moved) skip = 0
    const seconds = answer.meeting?.seconds
    elapsed.textContent = homeElapsed.textContent = seconds === undefined ? '' : meetingTime(seconds)
    redraw()
    // A meeting begun or ended changes the list on the home page.
    if (moved && atHome) void choices()
    if (linking && !LINKING.includes(answer.phase)) {
      linking = false
      // Not connected: the recording page says why, and has the way to try again.
      if (atHome && ['failed', 'untrusted', 'noApp', 'oldApp', 'startFailed'].includes(answer.phase)) enter()
    }
    welcome()
    const first = opening
    opening = false
    // Once only: whoever goes back to the home page afterwards is left there.
    if (first && atHome && ['meeting', 'lost'].includes(answer.phase)) enter()
  }

  // This load of the panel: a click made before it was loaded again is not used.
  const load = Math.random().toString(36).slice(2, 10)
  // Whether what the page says is in front of the person: drawn, and with the keyboard. No frame comes
  // to a panel out of sight, and one left for the meeting software does not have the keyboard.
  let framed = false
  const looking = () => {
    const frame = globalThis.requestAnimationFrame
    if (!frame) return true
    const was = framed
    framed = false
    frame(() => (framed = true))
    return was && globalThis.document?.visibilityState !== 'hidden' && globalThis.document?.hasFocus?.() !== false
  }
  // Whether the page drawn last is the start page, the one place a yes not used is said.
  let startShown = false
  const said = () => shown.unstarted === true && !atHome && startShown
  // Back from the recording page: said at once, so that no click waits behind it.
  function back() {
    if (timer === null || atHome) return
    void Promise.resolve(request('record.state', { left: true, load, from: count, rev, language: language() })).catch(() => {})
  }

  async function ask(name = 'record.state', input = {}) {
    if (asking && name === 'record.state') return
    if (name !== 'record.state') {
      refusal = ''
      restarted = input.action === 'restart'
      // What is being deleted stays on the page until it is done.
      if (!(name === 'record.clear' && input.confirmed)) confirming = null
      alsoModels = false
      parting = false
      restarting = false
      details = null
      copiedKey = ''
      beginning = input.consent === true
    }
    asking = true
    try {
      let answer
      do {
        answer = await request(name, { from: count, rev, language: language(), load, ...(said() && looking() ? { seen: true } : {}), ...input })
        take(answer)
        name = 'record.state'
        input = {}
      } while (timer && answer.lines.length >= 200)
    } catch (error) {
      // On the home page nothing was asked for: a plugin that cannot say is left unsaid.
      if (!atHome) console.error(error)
      if (input.action === 'end' && ending) {
        ending = ''
        refusal = 'failed'
        redraw()
      }
    } finally {
      asking = false
    }
  }

  // Whether the panel is being drawn. Orca keeps it running behind another tab or a closed sidebar,
  // where no frame comes: nothing is asked about the sound then.
  let painted = true
  const seen = () => {
    const frame = globalThis.requestAnimationFrame
    if (!frame) return true
    const was = painted
    painted = false
    frame(() => (painted = true))
    return was && globalThis.document?.visibilityState !== 'hidden'
  }

  // What is heard and how loud, asked only during a meeting and before one is started.
  async function listen() {
    if (!seen()) return
    const during = pagePhase() === 'meeting'
    if (!during && pagePhase() !== 'idle') {
      if (sound) {
        sound = null
        redraw()
      }
      return
    }
    if (listening || skip-- > 0) return
    listening = true
    const answer = await request('record.level', {}).catch(() => null)
    listening = false
    sound = answer?.ok ? answer : null
    if (['computer_denied', 'computer_deaf', 'computer_still_silent'].includes(sound?.notice)) deniedIn = shown.meeting?.id ?? ''
    skip = !during || !sound || atHome ? SLOW_TICKS : shown.meeting?.state === 'paused' ? PAUSED_TICKS : 0
    redraw()
    for (const side of Object.keys(bars)) level(side)
  }

  // The bar, moved where it is: nothing else is drawn again for it.
  function level(side) {
    const made = bars[side]
    const heard = sound?.[side]
    if (!made?.bar.style || !heard) return
    const value = shown.meeting?.state === 'paused' ? 0 : Math.min(1, Math.max(0, Number(heard.level) || 0))
    made.bar.style.transform = `scaleX(${value})`
    made.meter.setAttribute('aria-valuenow', value.toFixed(2))
  }

  // ---- Small pieces ----------------------------------------------------------

  const button = (id, label, onclick, kind = '') =>
    h('button', { type: 'button', id, class: kind ? `btn ${kind}` : 'btn', onclick }, label)
  // A picture that is a button: its name is said on hover and to a screen reader.
  const iconButton = (id, name, picture, onclick, kind = '') =>
    h('button', { type: 'button', id, class: kind ? `icon-btn ${kind}` : 'icon-btn', 'aria-label': name, title: name, onclick }, icon(picture, 18))
  // A button that copies turns into a tick for a moment.
  const copyIcon = (id, name, text) =>
    iconButton(id, name, copiedKey === id ? 'check' : 'copy', () => {
      if (!copy(text())) return
      announce(t('copy_done'))
      copiedKey = id
      redraw()
      setTimeout(() => {
        if (copiedKey !== id) return
        copiedKey = ''
        redraw()
      }, COPIED_MS)
    }, copiedKey === id ? 'done' : '')
  const openButton = (id = 'live-show') => iconButton(id, t('new_openApp'), 'next', () => ask('record.act', { action: 'show' }), 'open')

  // The long sentence, folded away, with what says when and what it was.
  function fold(id, long) {
    const made = h(
      'details',
      { class: 'more', id: `${id}-details`, open: unfolded.has(id), ontoggle: (event) => (event.target.open ? unfolded.add(id) : unfolded.delete(id)) },
      h('summary', {}, t('s_details')),
      h('p', { class: 'long' }, long),
      copyIcon(`${id}-copy`, t('s_copyDetails'), () => [[shown.code, shown.version, dayAndTime(Date.now() / 1000)].filter(Boolean).join(' · '), long].join('\n'))
    )
    return made
  }

  // Where a sentence sends somebody to the system's settings, the app has the name it has there.
  const asTheSystemCallsIt = (key, words) =>
    shown.appName && /computer_?[Dd]enied|micOnlyOthers|stillSilent|computer_unsure/.test(key) ? words.split(APP[language()]).join(shown.appName) : words

  // Something said: its picture, a few words, what can be done, and the sentence under "Details".
  function say(key, { args = [], actions = [], id = 'live-problem', role = 'alert', long, bare = false, then } = {}) {
    const { short, picture } = kindOf(key)
    const acts = actions.filter(Boolean)
    return h(
      'div',
      { class: `issue ${picture}`, id, role },
      bare ? null : icon(picture, 18),
      h(
        'div',
        { class: 'what' },
        h('p', { class: 'short' }, t(short)),
        then ? h('p', { class: 'short' }, then) : null,
        acts.length ? h('div', { class: 'btn-row' }, ...acts) : null,
        fold(id, long ?? asTheSystemCallsIt(key, t(key, ...args)))
      )
    )
  }
  // Something being waited for.
  const wait = (name, id = 'live-status') => h('p', { class: 'wait', id, role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), name)

  const begin = (input) => ask('record.start', input)
  // The one button that begins a new meeting. Its words are the person saying that everyone agreed,
  // and it is pressed for every meeting.
  // Since when the yes can be pressed. A press that comes as the page does, or as the second of a
  // double click, was aimed at what stood there before: it is not a yes.
  let pressable = 0
  const agreed = (event) => {
    if (event?.detail > 1 || Date.now() - pressable < settle) return
    // With the yes goes what this page says of the sound: Deban is made to do that, or nothing begins.
    begin({ fresh: true, consent: true, ...(typeof shown.savesAudio === 'boolean' ? { saves: shown.savesAudio } : {}), ...(chosenTongue() ? { meetingLanguage: chosenTongue() } : {}) })
  }
  const consent = (busy) => {
    const made = button('live-consent', t('consent_start'), agreed, 'primary')
    // Deban remembers no language and could not tell one: it is picked before anything is agreed to.
    made.disabled = busy || (typeof shown.meetingLanguage === 'string' && !chosenTongue())
    return made
  }
  // Elsewhere "try again" goes back to what was being looked at: without the consent above, no new
  // meeting is asked for.
  const start = (label, id = 'live-start') => button(id, label, () => begin({}), 'primary')
  // Away from a meeting that is over or cannot be reached, to the home page to begin another.
  const another = () =>
    h(
      'button',
      {
        type: 'button',
        class: 'link',
        id: 'live-new',
        onclick: () => {
          // To the start page itself: the yes is still pressed there, for every meeting.
          dismissed = onPage()
          drawn = ''
          redraw()
          globalThis.document?.getElementById('heading')?.focus()
        }
      },
      icon('live', 14),
      t('live_again')
    )

  // Deban's own setting, the one its desktop app has: asked for only where Deban has said it.
  function savesCard(busy) {
    if (typeof shown.savesAudio !== 'boolean') return null
    const box = h('input', {
      type: 'checkbox',
      id: 'start-saves',
      role: 'switch',
      onchange: (event) => {
        // What the box shows is what a yes pressed next goes with.
        shown = { ...shown, savesAudio: event.target.checked }
        void ask('record.act', { action: 'saves_audio', on: event.target.checked })
        redraw()
      }
    })
    box.checked = shown.savesAudio
    box.disabled = busy
    return h('section', { class: 'card pad', id: 'saves-card' }, h('label', { class: 'switch' }, icon('wave', 18), h('span', {}, t('live_saves')), box))
  }

  // The language of the next meeting. Pressed here it is only held: Deban is told, and remembers it,
  // when a meeting is begun.
  const TONGUES = ['ja', 'zh', 'en']
  // With no buttons on the page nothing goes with a yes, whatever was pressed while they were there.
  const chosenTongue = () => (typeof shown.meetingLanguage !== 'string' ? '' : tongue || (TONGUES.includes(shown.meetingLanguage) ? shown.meetingLanguage : ''))
  function languageCard(busy) {
    // A Deban from before takes none from here: it is changed in its own window.
    if (shown.languageInDeban) {
      return shown.update ? null : h('div', { class: 'links' }, button('start-language-app', [icon('globe', 14), t('start_languageInDeban')], () => ask('record.act', { action: 'show' }), 'link'))
    }
    if (typeof shown.meetingLanguage !== 'string') return null
    const choice = (code) => {
      const made = h(
        'button',
        {
          type: 'button',
          class: 'btn',
          id: `tongue-${code}`,
          'aria-pressed': String(chosenTongue() === code),
          onclick: () => {
            tongue = code
            redraw()
            globalThis.document?.getElementById(`tongue-${code}`)?.focus()
          }
        },
        t(`lang_${code}`)
      )
      made.disabled = busy
      return made
    }
    return h('section', { class: 'card pad', id: 'language-card' }, h('div', { class: 'tongues', role: 'group', 'aria-labelledby': 'language-name' }, globe(18, 'language-name'), ...TONGUES.map(choice)))
  }
  // The globe is what says, without a word, that these are languages: a screen reader is told its name.
  const globe = (size, id) => h('span', { class: 'globe', ...(id ? { id } : {}), role: 'img', 'aria-label': t('start_language') }, icon('globe', size))
  // Only for the copy the plugin downloaded, where this version downloads a newer one.
  const updateCard = () =>
    shown.update ? h('section', { class: 'card pad', id: 'update-card' }, button('start-update', [icon('download', 16), t('rec_update', Math.round(shown.update.bytes / 1e6))], () => ask('record.act', { action: 'update' }))) : null

  // ---- The first use ---------------------------------------------------------

  const inCard = (...children) => h('section', { class: 'card pad' }, ...children)
  const buttons = (...children) => h('div', { class: 'btn-row' }, ...children)
  const backWords = () => t('backToList').replace(/^‹\s*/, '')
  // With nothing to record with and nothing recorded, there is no page before this one.
  const nowhere = () => ['noApp', 'downloading'].includes(shown.phase) && shown.deban === 'none' && !before.meetings.length
  const head = (heading = PANEL_NAME, pill = null) => topBar(h, icon, { back: nowhere() ? null : leave, backLabel: backWords(), heading, pill })
  const firstUse = (children, foot) => [head(), h('div', { class: 'scroll' }, doubtNote(), ...children), foot ? h('footer', { class: 'foot' }, ...foot) : null]
  const megabytes = (bytes) => Math.round(bytes / 1e6)
  const act = (id, action, label, kind) => button(id, label, () => ask('record.act', { action }), kind)
  const cancel = () => iconButton('live-cancel', t('live_cancel'), 'close', () => ask('record.act', { action: 'cancel' }))

  function downloadCard(name, done, total) {
    const part = total ? Math.min(100, Math.max(0, Math.round((done / total) * 100))) : 0
    // All of it here: what is left, checking and installing, is waited for.
    if (total > 0 && done >= total) return inCard(wait(t('s_preparing')))
    return inCard(
      h(
        'div',
        { class: 'progress-row', id: 'live-status', role: 'status' },
        h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(part), 'aria-label': name }, h('i', { style: `width:${part}%` })),
        h('span', { class: 'ts' }, `${part}%`),
        cancel()
      )
    )
  }

  // While the system asks, nothing is written: the place of the switch turns, and it is only spoken.
  const asked = (id) => h('span', { class: 'wait', id, role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', { class: 'sr' }, t('s_waitingAllow')))
  const allowing = (side) => {
    announce(t('s_waitingAllow'))
    return ask('record.act', { action: 'permission', which: side })
  }

  function permission(picture, side, name, state) {
    const ask_ = () => allowing(side)
    const settings = () => ask('record.act', { action: 'settings', which: side })
    const control =
      state === 'granted' ? h('span', { class: 'granted', role: 'img', 'aria-label': t('new_granted'), title: t('new_granted') }, icon('check', 18))
        : state === 'asking' ? asked(`asking-${side}`)
          : state === 'denied' ? null
            // Asked before, and the system does not say what came of it: the settings show it.
            : state === 'unknown' && side === 'computer' ? button(`settings-${side}`, t('app_openSettings'), settings)
              : h('button', { type: 'button', class: 'toggle', id: `allow-${side}`, role: 'switch', 'aria-checked': 'false', 'aria-label': `${t('app_allow')} ${name}`, title: t('app_allow'), onclick: ask_ })
    return h('li', { class: 'card perm' }, h('span', { class: 'tile' }, icon(picture, 18)), h('h3', {}, name), h('div', { class: 'do' }, control))
  }

  // Not allowed: a few words and the way to the settings, under the row of what was refused.
  const refusedOf = (side, state) =>
    state === 'denied'
      ? h('li', {}, say(side === 'computer' ? 'app_computerDenied' : 'app_micOnlyOthers', {
          args: [APP],
          id: `denied-${side}`,
          actions: [button(`settings-${side}`, t('app_openSettings'), () => ask('record.act', { action: 'settings', which: side }), 'primary')]
        }))
      : null

  function setupPage() {
    const setup = shown.setup ?? {}
    const permissions = setup.permissions ?? {}
    const models = setup.models ?? {}
    if (setup.ready) return startPage()
    const size = models.total ? t('s_model', megabytes(models.total)) : null
    return firstUse([
      idleNote(),
      refused(),
      // Only where the system's box would call it something else.
      shown.appName && shown.appName !== PANEL_NAME ? h('p', { class: 'hint', id: 'system-name' }, t('new_systemName', shown.appName)) : null,
      h(
        'ul',
        { class: 'perms' },
        permission('speaker', 'computer', t('app_computer'), permissions.computer),
        refusedOf('computer', permissions.computer),
        permission('mic', 'microphone', t('app_micOptional'), permissions.microphone),
        refusedOf('microphone', permissions.microphone)
      ),
      models.state === 'failed' && models.reason === 'load'
        ? say('live_models_load', { actions: [own() ? act('live-retry', 'restart', t('live_retry'), 'primary') : openButton()] })
        : models.state === 'downloading' ? downloadCard(t('s_downloading'), models.done, models.total)
          : models.state === 'loading' ? inCard(wait(t('s_preparing')))
            : models.state === 'failed' ? say('live_models_failed', { actions: [act('live-models', 'models', t('live_retry'), 'primary')] })
              : models.state === 'waiting' ? inCard(size ? h('h2', { class: 'lead', id: 'live-offer' }, size) : null, act('live-models', 'models', t('live_get_models'), 'primary big'))
                : null,
      faultNote()
    ])
  }

  // Where the download comes from, and how large each part is, under the small mark beside the button.
  const sourceMark = () =>
    iconButton('live-sources', t('s_source'), 'info', () => {
      sources = !sources
      redraw()
      globalThis.document?.getElementById('live-sources')?.focus()
    })
  // Under it also, where none is found, the way to say that one has been installed since.
  const sourceList = (offer) =>
    sources
      ? [
          h('ul', { class: 'sources', id: 'live-source-list' }, h('li', {}, t('s_srcApp', megabytes(offer.bytes), offer.host)), h('li', {}, t('s_srcModel', megabytes(offer.modelBytes)))),
          shown.phase === 'noApp' ? button('live-start', t('s_findAgain'), () => begin({}), 'link') : null
        ]
      : []

  // Nothing to record with yet: what would be fetched, and from where, before any click.
  function missingPage(key, args = []) {
    const offer = shown.offer
    const card = offer
      ? h(
          'section',
          { class: 'card pad center' },
          h('span', { class: 'mark big' }, icon('leaves')),
          h('div', { class: 'row' }, h('h2', { class: 'lead', id: 'live-offer' }, t('s_first', megabytes(offer.bytes + offer.modelBytes))), sourceMark()),
          button('live-get', [icon('download', 18), t('live_get')], () => ask('record.download'), 'primary big'),
          ...sourceList(offer)
        )
      : null
    // None installed and one to be fetched: the card says it all. One that is too old, or none
    // that can be fetched, is told why.
    if (card && shown.phase === 'noApp') {
      return firstUse([card, refused()])
    }
    return firstUse([card, key ? say(key, { args, actions: [download(), start(t('live_retry'))] }) : buttons(download(), start(t('live_retry'))), refused(), clearing()])
  }

  // The page a meeting is begun on. While it is being begun it stays, with what is happening.
  function startPage(busy, cancelling) {
    startShown = true
    if (busy) pressable = 0
    else pressable ||= Date.now()
    return [
      head(t('live_button')),
      h(
        'div',
        { class: 'scroll' },
        doubtNote(),
        unstartedNote(),
        busy ? null : [failedNote(), idleNote(), leftoverCard(), refused(), faultNote(), micNote(), soundNotice()],
        h('h2', { class: 'lead consent' }, t('app_consentTitle')),
        languageCard(Boolean(busy)),
        savesCard(Boolean(busy)),
        busy ? null : updateCard(),
        busy ? wait(busy) : null
      ),
      h('footer', { class: 'foot' }, cancelling ? cancel() : null, consent(Boolean(busy)))
    ]
  }

  const when = (seconds) =>
    new Date(seconds * 1000).toLocaleString(language(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

  const LINKING = ['checking', 'opening', 'pairing']
  // Only to list: Deban is started and connected to, and no meeting is asked for.
  const link = () => {
    // Where something is already under way, or waits for the person, the recording page says what.
    if (['setup', 'models', 'startFailed'].includes(shown.phase)) return enter()
    linking = true
    void ask('record.start', { fresh: true })
    redraw()
  }
  const linkNote = () => {
    if (!linking) return null
    const cancelLink = iconButton('live-link-cancel', t('live_cancel'), 'close', () => ask('record.act', { action: 'cancel' }))
    if (shown.phase !== 'pairing') return inCard(wait(t('s_preparing'), 'live-link-status'), cancelLink)
    return inCard(
      shown.code ? [h('p', { class: 'lead', id: 'live-link-status', role: 'status' }, t('new_digits')), h('p', { id: 'live-digits', class: 'digits' }, shown.code)] : wait(t('s_preparing'), 'live-link-status'),
      cancelLink
    )
  }
  // What stands for an empty list: a picture. Where the recorder has meetings it has not been asked
  // for, the button that asks, which records nothing.
  const nothingListed = () => {
    if (before.meetings.length || !before.read) return null
    const picture = h('p', { class: 'empty', id: 'live-none', role: 'img', 'aria-label': t('app_noMeetings'), title: t('app_noMeetings') }, icon('wave', 32))
    if (before.complete || before.elsewhere || shown.deban !== 'own' || linking) return picture
    return [picture, h('div', { class: 'links' }, button('live-link', t('live_link'), link, 'link'))]
  }
  const download = () => (shown.page === false ? null : button('live-download', t('live_download'), () => window.orca.shell?.openExternal(address)))
  // Whether this meeting has the microphone: not where it was left out, or never given.
  // A yes Deban was asked with and never answered: nobody knows, and it is looked at again from here.
  const doubtNote = () => {
    if (!shown.unsure) return null
    const again = button('live-doubt-again', t('live_reconnect'), () => {
      if (atHome) enter()
      return begin({ fresh: true })
    })
    return say('live_doubt', { id: 'live-doubt', actions: [again] })
  }
  // A yes that was given and not used: nothing records. Said where there is a start to press.
  // Not after a sentence that already says recording did not start, and what to do.
  const SAYS_NOT_STARTED = ['soundChanged', 'soundUnknown', 'pickLanguage', 'checkLanguage', 'languageElsewhere', 'languageNotSaved']
  const unstartedNote = () => (shown.unstarted && !shown.unsure && !SAYS_NOT_STARTED.includes(shown.note) ? say('live_unstarted', { id: 'live-unstarted' }) : null)

  // What the meeting's record lacks, said while it is going on and afterwards.
  const unsaved = (meeting) =>
    !meeting.recordingInCopy ? (shown.own === true ? 'live_unsaved_own' : 'live_unsaved') : meeting.recordingCopyPartial ? 'live_copy_part' : 'live_in_copy'
  // The clock of this computer, hours and minutes.
  const timeOfDay = (seconds) => {
    const at = new Date(seconds * 1000)
    return [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
  }
  const stoppedAt = (meeting) => meeting?.recordingStoppedAt ?? null
  // While the meeting goes on: why nothing is being recorded, as [key, ...filled in], or null.
  const notRecording = (meeting) =>
    stoppedAt(meeting) !== null ? ['live_rec_stopped', timeOfDay(stoppedAt(meeting))]
      : meeting?.recordingSaved === 'none' ? ['live_unrecorded']
        : null
  // What is to be said of the recording itself, likewise. A Deban that says neither how much of it
  // there is nor when it stopped is spoken of as before.
  const ofRecording = (meeting, during) => {
    const at = stoppedAt(meeting)
    const saved = meeting?.recordingSaved ?? null
    // Still in memory, waiting for room on the disk: neither lost nor only a part.
    if (meeting?.recordingHeld) return [shown.own === true ? 'live_rec_held_own' : 'live_rec_held']
    // Made good afterwards from the running copy: nothing "stopped", there is only so much of it.
    if (!during && meeting?.recordingFromCopy && at !== null) return ['live_rec_upto', timeOfDay(at)]
    // The line above has said that it stopped, or never began.
    if (during && at !== null) return saved === 'none' ? ['live_rec_before_none'] : null
    if (during && saved === 'none') return null
    // While there is a copy the recording is not called unsaved: what Deban's window says is said.
    if (meeting?.recordingInCopy && meeting.recordingFailed) return [unsaved(meeting)]
    if (saved === 'part') return at === null ? ['live_rec_part'] : ['live_rec_part_at', timeOfDay(at)]
    if (saved === 'none') return ['live_rec_none']
    if (saved === null && at !== null) return [shown.own === true ? 'live_rec_waiting_own' : 'live_rec_waiting']
    return meeting?.recordingFailed ? [unsaved(meeting)] : null
  }
  const lacks = (meeting, during = false) => {
    const recording = ofRecording(meeting, during)
    return [
      ...(meeting?.missing ?? []).map((part) => say(`live_missing_${part}`, { id: `live-missing-${part}` })),
      recording ? say(recording[0], { args: recording.slice(1), id: 'live-unsaved' }) : null,
      meeting?.linesUnsaved ? say('live_unsaved_lines', { id: 'live-unsaved-lines' }) : null
    ]
  }
  // Only where this plugin downloaded something.
  const clearLink = () =>
    shown.downloaded && !confirming
      ? h('button', { type: 'button', class: 'link', id: 'live-clear', onclick: () => ask('record.clear') }, t('live_clear'))
      : null
  function clearBox() {
    if (!shown.downloaded || !confirming) return null
    const box = h('input', { type: 'checkbox', id: 'live-clear-models', onchange: (event) => (alsoModels = event.target.checked) })
    box.checked = Boolean(confirming.models) && alsoModels
    // Why the speech model stays, or what to know before it goes: under "Details".
    const why = confirming.modelBytes && !confirming.models
      ? [t('live_clear_models_off'), confirming.why ? t(`live_clear_keeps_${['app', 'unknown', 'used'].includes(confirming.why) ? confirming.why : 'before'}`) : ''].filter(Boolean).join(' ')
      : confirming.models ? t('live_clear_elsewhere') : ''
    return h(
      'section',
      { class: 'card pad', id: 'live-clear-confirm' },
      h('p', { class: 'short' }, t('live_clear_confirm')),
      // The command an agent runs points into what is about to be deleted.
      confirming.agent ? h('p', { class: 'short', id: 'live-clear-agent' }, t('agent_clearToo')) : null,
      confirming.models ? h('label', { class: 'check' }, box, h('span', {}, t('live_clear_models', megabytes(confirming.modelBytes)))) : null,
      why ? fold('live-clear-why', why) : null,
      h(
        'div',
        { class: 'field-row' },
        deleting
          ? h('button', { type: 'button', class: 'btn danger', id: 'live-clear-yes', disabled: true }, t('live_clearing'))
          : button('live-clear-yes', t('live_clear_yes'), async () => {
              const models = confirming.models && alsoModels
              deleting = true
              redraw()
              await ask('record.clear', { confirmed: true, models })
              deleting = false
              confirming = null
              redraw()
            }, 'danger'),
        deleting ? null : button('live-clear-no', t('live_cancel'), () => {
          confirming = null
          alsoModels = false
          render()
        })
      )
    )
  }
  const clearing = () => (confirming ? clearBox() : clearLink())
  // Why something that was asked for was not done. Clearing has reasons of its own.
  const REFUSALS = { running: 'live_fail_running', busy: 'live_fail_busy', finishing: 'new_clearFinishing', unsaved: 'new_clearUnsaved', app_open: 'new_clearAppOpen', noAnswer: 'live_fail_noAnswer', disconnect: 'live_fail_disconnect', not_saved: 'live_saves_notSaved', no_audio: 'live_noAudio' }
  const NOT_RESTARTED = { unsaved: 'new_restartUnsaved', app_open: 'new_restartAppOpen', running: 'new_restartStuck' }
  const refused = () => {
    if (!refusal) return null
    const said = restarted ? NOT_RESTARTED : REFUSALS
    // With a meeting still open, what to do first is said too.
    const open = refusal === 'busy' && !restarted && shown.phase === 'meeting'
    return say(Object.hasOwn(said, refusal) ? said[refusal] : 'live_act_failed', { args: [APP], ...(open ? { then: t('sh_endFirst') } : {}) })
  }
  // Two kinds of person. With the recorder the plugin fetched for itself (`own`), nobody is told to
  // open an app to mend a fault. With one that was there already, its window is where to look.
  const own = () => shown.own === true
  // A plugin that does not say which it is has a Deban with a window.
  const theirs = () => !own()
  const lookThere = () => (theirs() ? openButton() : null)
  const retry = (id) => start(t('live_retry'), id)

  // What the Deban that shows no window says went wrong, the same thing as its menu bar icon says.
  // Left unsaid where the page says it already.
  const FAULTS = ['start', 'mic', 'computer', 'room', 'still', 'held', 'lines', 'lost', 'cut', 'ended', 'away']
  const saidHere = (code) => {
    const meeting = shown.meeting
    if (code === 'start') return pagePhase() === 'startFailed' || failedBefore()
    if (code === 'mic') return Boolean(meeting?.missing?.includes('microphone') || /^mic_/.test(sound?.notice ?? ''))
    if (code === 'computer') return Boolean(meeting?.missing?.includes('computer') || meeting?.computerSilent || /^computer_/.test(sound?.notice ?? ''))
    if (code === 'room') return Boolean(meeting && (stoppedAt(meeting) !== null || meeting.recordingSaved === 'none'))
    if (code === 'held') return Boolean(meeting?.recordingHeld)
    if (code === 'lines') return Boolean(meeting?.linesUnsaved)
    return code === 'lost' && Boolean(meeting?.recordingFailed)
  }
  // A start that failed is kept for the page: said again where no start was pressed.
  const failedBefore = () => pagePhase() === 'idle' && typeof shown.problem === 'string'
  const failedNote = () => (failedBefore() ? broken('idle') : null)
  const allowNote = () =>
    pagePhase() === 'failed' && ['pairExpired', 'pairDenied'].includes(shown.code)
      ? h(
          'div',
          { class: 'issue offline', id: 'live-home-allow', role: 'alert' },
          icon('offline', 18),
          h('p', { class: 'what short' }, t('sh_e_allow')),
          iconButton('live-home-retry', t('live_retry'), 'refresh', () => {
            enter()
            return begin({})
          })
        )
      : null
  // Deban's question can only be answered in Deban, and ends the meeting if nobody does.
  const faultNote = () => {
    if (!FAULTS.includes(shown.fault) || saidHere(shown.fault)) return null
    const still = shown.fault === 'still'
    return say(`fault_${shown.fault}`, {
      id: 'live-fault',
      ...(still ? { then: t('live_waiting'), actions: [button('live-still-open', t('new_openApp'), () => ask('record.act', { action: 'show' }), 'primary')] } : {})
    })
  }

  // The microphone may be left unset: a meeting starts all the same, and the person is told, with
  // the way to set it. While the system asks, the state still says it is not set.
  const micState = () => shown.microphone ?? shown.setup?.permissions?.microphone
  const micUnset = () => ['notAsked', 'unknown', 'denied'].includes(micState())
  // A box that was never answered is not waited for without end.
  const micWaiting = () => micUnset() && micState() !== 'denied' && Date.now() - micAsked < 60_000
  const micNote = () => {
    if (!micUnset()) return null
    const which = 'microphone'
    const way = micState() === 'denied'
      ? button('live-mic-settings', t('app_openSettings'), () => ask('record.act', { action: 'settings', which }))
      : micWaiting()
        ? asked('live-mic-waiting')
        : button('live-mic-allow', t('app_allow'), () => {
          micAsked = Date.now()
          const done = allowing(which)
          redraw()
          return done
        })
    return say('new_micUnset', { id: 'live-mic', role: 'status', actions: [way] })
  }

  // What a page was left with. After a connection was closed, only the app can open it again.
  const idleNote = () => {
    // Said already, and more, by the sentence about the yes that was not used. That something was
    // deleted needs no words: the first page is back.
    if (!shown.note || (shown.note === 'notStarted' && shown.unstarted) || ['cleared', 'clearedAll'].includes(shown.note)) return null
    const actions = shown.note === 'revoked' || shown.note === 'disconnected' ? [retry('live-again'), openButton()]
      : shown.note === 'gone' ? [openButton()] : []
    return say(`live_note_${shown.note}`, { actions })
  }

  // A meeting from before the connection was made again, still being recorded.
  const leftoverCard = () => {
    const left = shown.leftover
    if (typeof left?.id !== 'string') return null
    return say('new_oldMeeting', {
      id: 'live-leftover',
      actions: [
        button('leftover-open', t('new_keepWatching'), () => {
          dismissed = -1
          enter()
          return ask('record.open', { id: left.id })
        }, 'primary'),
        button('leftover-end', t('new_endSave'), () => ask('record.act', { action: 'end', id: left.id }))
      ]
    })
  }

  // Restarting the recorder. Where a meeting may be being recorded it ends that meeting, so the
  // person is told and asked first.
  const restart = (mayRecord) => {
    if (restarting) {
      return h(
        'div',
        { id: 'restart-confirm', class: 'ask' },
        h('p', { class: 'short', role: 'alert' }, t('new_restartAsk')),
        h(
          'div',
          { class: 'field-row' },
          button('restart-no', t('live_cancel'), () => {
            restarting = false
            redraw()
            globalThis.document?.getElementById('live-restart')?.focus()
          }),
          button('restart-yes', t('new_restartConfirm'), () => ask('record.act', { action: 'restart', confirmed: true }), 'danger')
        )
      )
    }
    return button('live-restart', t('new_restart'), () => {
      if (!mayRecord) return ask('record.act', { action: 'restart' })
      restarting = true
      redraw()
      globalThis.document?.getElementById('restart-no')?.focus()
    }, 'primary')
  }

  // The last resort: what is known of the fault, to be read by the person and then sent on. Only
  // these five things, each in the shape it should have: nothing of a meeting, no name, no path.
  const REPORT = [
    ['version', /^[0-9A-Za-z.+ -]{0,30}( \/ [0-9A-Za-z.+ -]{0,30})?$/],
    ['system', /^[0-9A-Za-z.() -]{0,40}$/],
    ['code', /^[0-9A-Za-z_.-]{0,40}$/],
    ['kind', /^[0-9A-Za-z_.-]{0,40}$/],
    ['at', /^[0-9TZ:+. -]{0,40}$/]
  ]
  async function report() {
    const answer = await request('record.report', {}).catch(() => null)
    details = REPORT.map(([key, shape]) => {
      const value = answer?.ok && typeof answer[key] === 'string' && shape.test(answer[key]) ? answer[key] : ''
      return `${t(`report_${key}`)}: ${value || '—'}`
    }).join('\n')
    copiedKey = ''
    redraw()
  }
  // The button that shows the details, and once they are shown the details and the button that copies.
  const problemDetails = (kind) => {
    if (details === null) return button('live-report-get', t('new_copyDetails'), report, kind)
    const box = h('textarea', { id: 'report-text', class: 'content', readonly: true, rows: '6', 'aria-label': t('new_copyDetails') })
    box.value = details
    return [
      box,
      copyIcon('report-put', t('report_put'), () => details)
    ]
  }
  // Only for the recorder the plugin fetched itself.
  const lastResort = () => (own() ? h('div', { class: 'pad center', id: 'live-report' }, problemDetails('link')) : null)

  // Why the recorder or its model did not come up, as far as the plugin's process can tell: the
  // sentence, whether "try again" is the thing to do, and whether to offer the problem details.
  const PROBLEMS = {
    data_too_new: { key: () => (theirs() ? 'new_reasonNewer_theirs' : 'new_reasonNewer'), help: true },
    data_damaged: { key: () => 'new_reasonDamaged', report: true },
    data_error: { key: () => 'new_reasonOpen', help: true },
    backup_space: { key: () => 'new_reasonBackupSpace', args: () => [size(shown.needBytes)], help: true },
    backup_failed: { key: () => 'new_reasonBackup', help: true },
    model_download: { key: () => 'live_models_failed', download: true, help: true },
    model_load: { key: () => 'live_models_load', help: true },
    unknown: { key: () => 'new_reasonUnknown', help: true }
  }
  // What has to be free: from 1 GB with one decimal, below that in MB, rounded up.
  const size = (bytes) => {
    const need = Number(bytes) > 0 ? Number(bytes) : 0
    return need >= 1e9 ? `${(Math.ceil(need / 1e8) / 10).toFixed(1)} GB` : `${Math.ceil(need / 1e6)} MB`
  }
  function broken(phase) {
    const named = Object.hasOwn(PROBLEMS, shown.problem) ? shown.problem : null
    // A plugin's process that names no reason: the phase says which of the two it was.
    const reason = PROBLEMS[named ?? (phase !== 'models' ? 'unknown' : shown.why === 'load' ? 'model_load' : 'model_download')]
    const again = reason.download
      ? act('live-models', 'models', t('new_redownload'), 'primary')
      : named && own() ? act('live-retry', 'restart', t('live_retry'), 'primary')
        // Given up first: while it waits, the plugin's process takes no other start.
        : button('live-retry', t('live_retry'), () => ask('record.act', { action: 'cancel' }).then(() => begin({})), 'primary')
    const key = reason.key()
    const long = t(key, ...(reason.args?.() ?? []))
    const starting = phase === 'startFailed' || phase === 'idle'
    return h(
      'div',
      { class: 'stack' },
      // Damaged data is not mended by trying again.
      say(starting ? 'live_start_failed' : key, {
        long: starting ? `${t('live_start_failed')} ${long}` : long,
        actions: [reason.report && own() ? null : again, lookThere(), phase === 'idle' ? null : cancel()]
      }),
      // Which of the two it is, is said in the words too.
      starting ? h('p', { class: 'short', id: 'live-reason' }, t(kindOf(key).short)) : null,
      refused(),
      reason.report && own() ? problemDetails('primary') : null,
      reason.help ? lastResort() : null
    )
  }

  const partingBox = () =>
    parting && shown.connected === true
      ? h(
          'section',
          { class: 'card pad', id: 'disconnect-confirm' },
          h('p', { class: 'short' }, t('disconnect_ask')),
          h(
            'div',
            { class: 'field-row' },
            button('disconnect-yes', t('disconnect'), () => ask('record.act', { action: 'disconnect' }), 'danger'),
            button('disconnect-no', t('live_cancel'), () => {
              parting = false
              redraw()
              globalThis.document?.getElementById('more')?.focus()
            })
          )
        )
      : null

  // What Deban says of the sound: one sentence, chosen there. Where it only has not heard a voice or
  // made out a word yet, the bars say enough.
  const settingsButton = (which) =>
    button(`live-settings`, t('app_openSettings'), () => ask('record.act', { action: 'settings', which }))
  const soundNotice = (bare = false) => {
    const said = noticeOf(sound)
    if (!said || ['sound_no_voice', 'sound_not_recognised'].includes(said.key)) return null
    if (/^sound_computer_waiting/.test(said.key)) return asked('live-sound')
    // What the notice about an unset microphone says already is not said a second, other way.
    if (micUnset() && ['app_micOnlyOthers', 'sound_mic_silent'].includes(said.key)) return null
    // Not allowed: what to do in the end differs for someone who had the app already.
    const key = theirs() && /^(sound_computer_(denied|deaf)|new_stillSilent)$/.test(said.key.replace('_alone', '')) ? `${said.key}_theirs` : said.key
    return say(key, {
      args: [APP],
      id: ['live_computer_silent', 'new_stillSilent', 'sound_computer_maybe'].includes(said.key) ? 'live-silent' : 'live-sound',
      actions: said.settings ? [settingsButton(said.settings)] : [],
      bare
    })
  }

  // Beside “recording” on the home page: each side that is not coming in.
  const unheard = (meeting) =>
    (sound ? ['computer', 'microphone'].filter((side) => sound[side]?.heard === 'no') : meeting.computerSilent ? ['computer'] : [])
      .map((side) => ` · ${t(side === 'computer' ? 'sh_a_maybe' : 'sh_b_silent')}`)
      .join('')

  // One side's volume, a picture and a bar. Where nothing comes in the picture is a warning.
  function meter(side, picture, name, paused) {
    const { heard } = sound[side]
    const warns = !paused && heard === 'no'
    const bar = h('i', { class: 'level' })
    const label = warns ? `${name}: ${t(side === 'computer' ? 'sh_a_maybe' : 'sh_b_silent')}` : name
    const made = h(
      'div',
      { class: warns ? 'meter alert' : 'meter', id: `meter-${side}`, role: 'meter', 'aria-label': label, title: label, 'aria-valuemin': '0', 'aria-valuemax': '1', 'aria-valuenow': '0' },
      h('span', { class: 'who', 'aria-hidden': 'true' }, icon(warns ? 'warn' : picture, 16)),
      h('span', { class: 'track', 'aria-hidden': 'true' }, bar)
    )
    bars[side] = { meter: made, bar }
    level(side)
    return made
  }
  const meters = (paused) => {
    bars = {}
    const made = [
      sound?.microphone ? meter('microphone', 'mic', t('app_microphone'), paused) : null,
      sound?.computer ? meter('computer', 'speaker', t('app_computer'), paused) : null
    ].filter(Boolean)
    return made.length ? h('div', { class: 'meters' }, made) : null
  }

  const captions = () =>
    h(
      'section',
      { class: 'card captions', 'aria-label': t('transcriptHeading') },
      h('div', { class: 'lines', id: 'live-scroll', tabindex: '0' }, count || shown.meeting?.pauses?.length ? list : null)
    )

  const fault = (...children) => [head(t('live_button')), h('div', { class: 'scroll' }, doubtNote(), ...children)]
  const scrolled = (...children) => [head(), h('div', { class: 'scroll' }, doubtNote(), ...children)]

  // In the bar of a meeting's page: all of it, or the to-dos that are ticked.
  const copyMeeting = (meeting, working) => {
    const count_ = after.ticked(meeting)
    const name = count_ ? t('copy_selected', count_) : t('copy_all')
    const done = after.copied(meeting)
    return h(
      'button',
      {
        type: 'button',
        class: done ? 'icon-btn copy done' : 'icon-btn copy',
        id: 'copy-all',
        'aria-label': name,
        title: name,
        onclick: () => {
          after.copyAll(meeting, entries, working)
          if (after.copied(meeting)) announce(t('copy_done'))
        }
      },
      icon(done ? 'check' : 'copy', 18),
      count_ && !done ? h('span', { class: 'badge', 'aria-hidden': 'true' }, String(count_)) : null
    )
  }

  function body() {
    const { meeting } = shown
    const phase = pagePhase()
    bars = {}
    startShown = false
    if (restarting && own()) return fault(inCard(restart(true)))
    if (phase === 'idle') return typeof shown.leftover?.id === 'string' ? fault(leftoverCard(), refused()) : startPage()
    if (phase === 'loading' && shown.held) return startPage(t('live_opening'), true)
    // Begun from that page: it stays until the meeting is there, and says that it does not record yet.
    if (beginning) {
      if (phase === 'checking') return startPage(t('live_opening'))
      if (phase === 'opening' || phase === 'loading') return startPage(t('live_opening'), true)
      // A newer Deban is agreed with here; an older one still asks in its own window.
      if (phase === 'waiting') return startPage(t(shown.answerIn === 'panel' || own() ? 'live_opening' : 'live_waiting'))
    }
    if (phase === 'checking') return scrolled(inCard(wait(t('s_preparing'))))
    if (phase === 'opening' || phase === 'loading') return scrolled(inCard(wait(t('s_preparing')), cancel()))
    if (phase === 'startFailed') return fault(broken(phase))
    if (phase === 'models') {
      if (shown.problem || shown.why === 'load' || shown.why === 'failed') return fault(broken(phase))
      return scrolled(inCard(h('h2', { class: 'lead', id: 'live-offer' }, t('s_model', megabytes(shown.bytes))), buttons(act('live-models', 'models', t('live_get_models'), 'primary'), cancel())))
    }
    // Once Deban is asking, the answer is given in its window: nothing to cancel here.
    if (phase === 'pairing') {
      return firstUse([
        h(
          'section',
          { class: 'card pad center' },
          shown.code ? [h('p', { class: 'lead', id: 'live-status', role: 'status' }, t('new_digits')), h('p', { id: 'live-digits', class: 'digits' }, shown.code)] : wait(t('s_preparing'))
        )
      ])
    }
    if (phase === 'waiting') return scrolled(inCard(wait(t(shown.answerIn === 'panel' || own() ? 'live_opening' : 'live_waiting'))))
    if (phase === 'setup') return setupPage()
    if (phase === 'noApp') return missingPage('live_noApp', [shown.least])
    if (phase === 'oldApp') return missingPage(theirs() ? 'live_oldApp_theirs' : 'live_oldApp', [shown.version, shown.least])
    if (phase === 'downloading') return firstUse([downloadCard(t('s_downloading'), shown.done, shown.total)])
    if (phase === 'untrusted') return scrolled(say('live_untrusted', { actions: [start(t('live_retry'))] }))
    if (phase === 'failed') {
      // A recording of an earlier run is still to be written: nothing that would end or clear it.
      if (shown.code === 'held') return fault(say('fault_held', { actions: [retry()] }), refused(), h('div', { class: 'links' }, another()))
      // Cancelled by the person: nothing to be told, only the way on.
      if (shown.code === 'aborted') return missingPage(null)
      const known = ['noAnswer', 'pairDenied', 'pairExpired', 'taken', 'notSaved', 'already_connected', 'turned_off', 'asking',
        'not_now', 'startNotNow', 'not_ready', 'unsupported', 'pair_file', 'proof', 'capture_unavailable', 'impostor',
        'noSpace', 'disk_full', 'offline', 'unavailable', 'checksum', 'signature', 'notDeban', 'insecure']
      const fetching = ['noSpace', 'offline', 'unavailable', 'checksum', 'signature', 'notDeban', 'insecure'].includes(shown.code)
      // Where the sentence is another for someone who had the app already.
      const other = theirs() && ['asking', 'already_connected', 'unsupported'].includes(shown.code)
      const key = known.includes(shown.code) ? `live_fail_${shown.code}${other ? '_theirs' : ''}` : 'live_fail_other'
      const args = known.includes(shown.code) ? [] : [shown.code]
      if (fetching) {
        const again = ['checksum', 'signature', 'notDeban', 'insecure'].includes(shown.code) ? start(t('new_redownload')) : retry()
        return firstUse([say(key, { args, actions: [again, download()] }), lastResort(), h('div', { class: 'links' }, another()), clearing()])
      }
      let actions = [retry(), download()]
      // Mended only in the app's window, or to be seen there.
      if (['turned_off', 'pairDenied', 'startNotNow'].includes(shown.code)) actions = [retry(), openButton()]
      // The recorder is started again, and asks in its window.
      if (shown.code === 'already_connected') actions = own() ? [restart(true)] : [retry(), openButton()]
      // It may be recording and not saying so: asked before it is restarted.
      if (shown.code === 'noAnswer' && own()) actions = [restart(true), retry()]
      return fault(
        say(key, { args, actions }),
        refused(),
        ['noAnswer', 'proof', 'pair_file', 'notSaved', 'capture_unavailable'].includes(shown.code) ? lastResort() : null,
        h('div', { class: 'links' }, another()),
        clearing()
      )
    }
    if (phase === 'lost') {
      return [
        head(),
        h(
          'div',
          { class: 'live' },
          doubtNote(),
          say('live_lost', { actions: [start(t('live_reconnect')), lookThere(), own() && shown.code === 'noAnswer' ? restart(true) : null] }),
          refused(),
          lastResort(),
          count ? captions() : null,
          h('div', { class: 'links' }, another())
        )
      ]
    }
    const paused = meeting?.state === 'paused'
    if (phase === 'meeting') {
      // While Deban does not answer, nothing on the page says what is being recorded.
      const quiet = shown.quiet === true
      const off = quiet ? null : notRecording(meeting)
      // Each state has a shape of its own: a dot records, two bars are paused, a square does not.
      const [shape, state_] = quiet ? ['offline', t('sh_e_maybe')]
        : paused ? ['pause', t('live_paused')]
          : off ? ['stop', t(kindOf(off[0]).short)] : ['', t('live_recording')]
      const spoken = TONGUES.includes(shown.meetingLanguage) ? t(`lang_${shown.meetingLanguage}`) : ''
      const tag = spoken ? h('span', { class: 'tongue-tag', id: 'live-language', title: t('start_language') }, globe(14), spoken) : null
      return [
        head(PANEL_NAME, tag),
        h(
          'div',
          { class: 'live' },
          quiet ? say('live_quiet', { args: [APP], id: 'live-quiet' }) : null,
          h(
            'section',
            { class: paused || quiet ? 'card controls still' : 'card controls' },
            h(
              'div',
              { class: 'control-row' },
              h(
                'span',
                { class: paused || quiet ? 'timer paused' : off ? 'timer off' : 'timer', id: 'live-status', role: 'timer', title: state_ },
                shape ? icon(shape, 14) : h('span', { class: 'dot' }),
                h('span', { class: 'sr' }, state_),
                elapsed
              ),
              h(
                'div',
                { class: 'acts' },
                paused
                  ? meeting.inDeban ? null : iconButton('live-resume', t('live_resume'), 'play', () => ask('record.act', { action: 'resume' }), 'round primary')
                  : iconButton('live-pause', t('live_pause'), 'pause', () => ask('record.act', { action: 'pause' }), 'round'),
                iconButton('live-end', t('live_end'), 'stop', end, 'round end')
              )
            ),
            quiet ? null : meters(paused)
          ),
          off ? say(off[0], { args: off.slice(1), id: paused ? 'live-stopped' : 'live-off', role: 'status' }) : null,
          meeting.inDeban ? h('div', { class: 'row', id: 'live-in-deban' }, h('p', { class: 'short' }, t('live_inDeban')), lookThere()) : null,
          micNote(),
          // Said, not shouted: it may only be a muted video. Where Deban chooses the sentence, that one
          // is shown; an older Deban only says that it may be so, and connects nothing again by itself.
          // Not while paused: Deban keeps its last sentence, which speaks of what is being recorded.
          paused || quiet ? null : sound ? soundNotice(true) : meeting.computerSilent ? say('sound_computer_maybe', { args: [APP], id: 'live-silent', role: 'status' }) : null,
          refused(),
          faultNote(),
          lacks(meeting, true),
          captions()
        )
      ]
    }
    // With lines still unwritten it may stay this way for long: what is said then is why.
    if (phase === 'finishing') {
      return [
        topBar(h, icon, { back: leave, backLabel: backWords(), heading: meeting.title || PANEL_NAME, pill: copyMeeting(meeting, true) }),
        h(
          'div',
          { class: 'scroll' },
          doubtNote(),
          meeting.linesUnsaved ? null : wait(t('live_finishing')),
          faultNote(),
          lacks(meeting),
          after.body({ meeting, lines: entries, captions: list, working: true })
        )
      ]
    }
    if (phase !== 'ended') return scrolled()
    const whole = meeting.complete && !meeting.computerSilent
    const complete = count >= meeting.total
    // Short of something: the reason that has a few words of its own picks them.
    const why = `live_why_${meeting.reason || 'unknown'}`
    const lacking = whole ? null
      : meeting.complete ? say('live_ended_silent', { id: 'live-lacking' })
        : say(['no_computer_sound', 'no_microphone'].includes(meeting.reason) ? why : 'live_incomplete', { long: t('live_incomplete', t(why)), id: 'live-lacking' })
    return [
      topBar(h, icon, {
        back: leave,
        backLabel: backWords(),
        heading: meeting.title || PANEL_NAME,
        note: meeting.startedAt ? h('p', { id: 'meeting-time' }, when(meeting.startedAt)) : null,
        pill: complete ? copyMeeting(meeting) : null
      }),
      h(
        'div',
        { class: 'scroll' },
        doubtNote(),
        lacking,
        faultNote(),
        lacks(meeting),
        own() && (deniedIn === meeting.id || meeting.computerSilent || meeting.missing?.includes('computer'))
          ? say('new_afterSilent', { id: 'live-after-silent', actions: [restart(false)] })
          : null,
        refused(),
        // Deban shows the file itself: the panel is given neither its path nor its sound.
        meeting.hasAudio ? h('div', { class: 'links' }, iconButton('live-reveal', t('live_reveal'), 'folder', () => ask('record.act', { action: 'reveal' }))) : null,
        complete ? after.body({ meeting, lines: entries, captions: list, aiSet: meeting.aiSet === true }) : wait(t('live_finishing')),
        h('div', { class: 'links' }, another())
      )
    ]
  }

  function stop() {
    clearInterval(timer)
    clearInterval(ear)
    timer = ear = null
  }

  return {
    /** The recording page is shown. */
    open() {
      opening = false
      pressable = 0
      linking = false
      stop()
      atHome = false
      drawn = ''
      skip = 0
      // A recorder that was let go while nobody was there is started again, to be ready.
      void Promise.resolve(request('record.wake', {})).catch(() => {})
      void choices()
      timer = setInterval(() => void ask(), EVERY_MS)
      ear = setInterval(() => void listen(), LEVEL_MS)
      void ask()
    },
    /** The home page is shown. */
    watch() {
      if (!atHome) after.left()
      back()
      stop()
      atHome = true
      pressable = 0
      drawn = ''
      void choices()
      timer = setInterval(() => void ask(), HOME_MS)
      // What is not coming in is said on the list too, asked for only while a meeting goes on.
      ear = setInterval(() => {
        if (pagePhase() === 'meeting') void listen()
      }, LEVEL_MS)
      void ask()
    },
    close() {
      back()
      stop()
    },
    page: () => {
      const made = body()
      if (!startShown) pressable = 0
      return made
    },
    /** Why this computer cannot record: '' when it can, null until the plugin has said. */
    machine: () => (typeof shown.machine === 'string' ? shown.machine : null),
    /** Begins another: the ended meeting is put away, and found again among the recent ones. */
    putAway() {
      if (shown.phase === 'ended') dismissed = onPage()
      // A meeting begun now is today's: the calendar goes back there.
      cal.home()
    },
    /** The page about letting agents look up meetings. */
    agentPage: () => agent.page(),
    openAgent: () => agent.open(),
    /** What the home page shows of recording. */
    home() {
      const phase = pagePhase()
      const meeting = phase === 'meeting' ? shown.meeting : null
      const paused = meeting?.state === 'paused'
      // Deban not answering: not said to record, and not said that there is no meeting.
      const quiet = phase === 'lost' || (shown.quiet === true && ['meeting', 'finishing'].includes(phase))
      const off = meeting ? notRecording(meeting) : null
      const words = quiet
        ? t('live_quietShort')
        : meeting
          ? [t(paused ? 'live_paused' : off ? kindOf(off[0]).short : 'live_recording'), ' ', homeElapsed, paused ? '' : unheard(meeting)]
          : t(phase === 'finishing' ? 'live_finishing' : 'live_button')
      const shape = quiet ? 'offline' : paused ? 'pause' : off ? 'stop' : 'live'
      // What the "…" menu offers: the app's window, always; the rest only where there is something to do.
      const menu = [
        { id: 'open-app', label: t('new_openApp'), run: () => ask('record.act', { action: 'show' }) },
        shown.connected === true
          ? {
              id: 'disconnect',
              label: t('disconnect'),
              run: () => {
                parting = true
                redraw()
                globalThis.document?.getElementById('disconnect-no')?.focus()
              }
            }
          : null,
        shown.deban && shown.deban !== 'none' ? { id: 'agent-access', label: t('agent_title'), run: () => enterAgent() } : null,
        shown.downloaded ? { id: 'live-clear', label: t('live_clear'), run: () => ask('record.clear') } : null
      ].filter(Boolean)
      return {
        // Something is being recorded: the button says so, and leads to it.
        live: Boolean(meeting) && !paused && !off && !quiet,
        label: [icon(shape, 18), h('span', {}, words)],
        menu,
        // In place of the list where it is empty.
        empty: nothingListed(),
        notes: [linkNote(), doubtNote(), allowNote(), failedNote(), idleNote(), leftoverCard(), refused(), faultNote(), partingBox(), clearBox()],
        calendar: cal.calendar(before.meetings),
        recent: cal.list(before.meetings, meeting?.id)
      }
    }
  }
}
