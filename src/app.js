// The panel. Every string that comes from a file reaches the page as a text node, never as markup.
import { readChosen } from './lib/reading.js'
import { indexMeeting, searchMeetings } from './lib/search.js'
import { buildDraft, toggleTranscript, transcriptBlock, hasDecisionsOrTodos, hasTranscript, leftOutLine, sentenceNote } from './lib/draft.js'
import { parseExport, listsMayMiss } from './lib/export-parser.js'
import { pickLanguage, translator } from './lib/i18n.js'
import { SAMPLES } from './lib/sample.js'
import { noteText, unmarkedMatters } from './lib/record.js'
import { chooseNames } from './lib/subtitles.js'
import { createSend } from './send.js'

const ADDRESS = 'https://deban.app/meeting/'
const PAGE = 200
const MORE = 500
const LONG_DRAFT = 100000

const state = {
  language: 'en',
  view: 'list',
  chosen: null,
  index: [],
  repeated: new Set(),
  twins: new Set(),
  query: '',
  reading: null,
  failed: false,
  current: null,
  hits: [],
  shown: PAGE,
  focusId: null,
  listScroll: 0,
  generation: 0
}
const drafts = new Map()
let t = translator('en')

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value === true ? '' : String(value))
  }
  for (const child of children.flat()) {
    if (child !== undefined && child !== null && child !== false) node.append(child)
  }
  return node
}

const byId = (id) => document.getElementById(id)
const characters = (text) => [...text].length
// Han characters are drawn differently in Japanese and Chinese; kana settles which this is.
const scriptOf = (meeting) =>
  /[\u3040-\u30ff]/.test(`${meeting.title}${meeting.memo}${meeting.transcript[0]?.text ?? ''}`) ? 'ja' : undefined
const titleOf = (meeting) => meeting.title || t('untitled')
const isSample = (meeting) => meeting.id.startsWith('sample-')
const needsFileName = (meeting) =>
  !isSample(meeting) && (!meeting.title || meeting.title === 'Meeting' || state.repeated.has(meeting.title))
// A subtitle or text file says no date.
const dateOf = (meeting) => (meeting.date ? `${meeting.date}${meeting.dateOk ? '' : t('badDate')}` : '')
const nameAndTime = (meeting) => `${meeting.date} ${meeting.title}`
const importNotes = (meeting) => meeting.imported?.notes ?? []
// Which file a meeting came from. Two of one name and time are told apart by their folders, where
// the browser gave them.
const sourceOf = (meeting) => (state.twins.has(nameAndTime(meeting)) ? meeting.path : meeting.fileName)

function sampleMeeting() {
  return { ...parseExport(SAMPLES[state.language]), id: `sample-${state.language}`, fileName: '' }
}

// ---- Choosing files --------------------------------------------------------

const app = byId('app')
const live = h('p', { class: 'sr', 'aria-live': 'polite', id: 'live' })
const view = h('div', { id: 'view' })

function picker(id, attributes) {
  const input = h('input', {
    type: 'file',
    id,
    multiple: true,
    ...attributes,
    onchange: () => {
      const entries = [...input.files].map((file) => ({ file, path: file.webkitRelativePath || file.name }))
      // Cleared so that choosing the same folder again reads it again.
      input.value = ''
      load(entries)
    }
  })
  return input
}

const folderInput = picker('folder-input', { webkitdirectory: true })
const fileInput = picker('file-input', { accept: '.md,.markdown,.vtt,.srt,.txt' })
app.replaceChildren(folderInput, fileInput, view, live)

async function load(entries) {
  // A file being written is not left unsaid: nothing new is taken until it is done.
  if (hand.busy()) return hand.refused()
  const generation = ++state.generation
  state.reading = { done: 0, total: entries.length }
  state.failed = false
  state.view = 'list'
  render()
  try {
    const result = await readChosen(entries, {
      isStale: () => generation !== state.generation,
      onProgress: (done, total) => {
        state.reading = { done, total }
        const line = byId('progress')
        if (line) line.textContent = t('reading', Math.min(done + 1, total), total)
      }
    })
    if (!result) return
    state.chosen = result
    state.index = result.meetings.map(indexMeeting)
    const seen = new Set()
    const moments = new Set()
    state.repeated = new Set()
    state.twins = new Set()
    for (const meeting of result.meetings) {
      if (seen.has(meeting.title)) state.repeated.add(meeting.title)
      seen.add(meeting.title)
      if (moments.has(nameAndTime(meeting))) state.twins.add(nameAndTime(meeting))
      moments.add(nameAndTime(meeting))
    }
    state.query = ''
    state.focusId = null
    live.textContent = sentences(
      outcome(result),
      othersLine(result),
      result.unreadable.length ? t('unreadable', result.unreadable.length) : ''
    )
  } catch (error) {
    if (generation !== state.generation) return
    console.error(error)
    state.failed = true
  }
  state.reading = null
  state.view = 'list'
  render()
}

// A dropped folder arrives as an entry to walk. Entries must be taken before the handler yields.
async function walk(entry, prefix, out) {
  const path = prefix + entry.name
  try {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject))
      out.push({ file, path })
      return
    }
    const reader = entry.createReader()
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
      if (batch.length === 0) return
      for (const child of batch) {
        if (!(child.isDirectory && child.name.startsWith('.'))) await walk(child, `${path}/`, out)
      }
    }
  } catch {
    // A sandboxed frame without an origin of its own may not read a dropped folder.
    out.push({ file: null, path, folder: entry.isDirectory })
  }
}

async function takeDrop(transfer) {
  const plain = [...transfer.files].map((file) => ({ file, path: file.name }))
  const roots = [...transfer.items]
    .map((item) => (item.kind === 'file' ? item.webkitGetAsEntry?.() : null))
    .filter(Boolean)
  if (!roots.some((root) => root.isDirectory)) return load(plain)
  const entries = []
  for (const root of roots) await walk(root, '', entries)
  return load(entries)
}

const carriesFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files')
document.addEventListener('dragover', (event) => {
  if (!carriesFiles(event)) return
  event.preventDefault()
  document.body.classList.add('dragging')
})
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dragging')
})
document.addEventListener('drop', (event) => {
  document.body.classList.remove('dragging')
  if (!carriesFiles(event)) return
  event.preventDefault()
  takeDrop(event.dataTransfer)
})

// ---- The list --------------------------------------------------------------

function sourceButtons() {
  return h(
    'div',
    { class: 'row' },
    h('button', { type: 'button', class: 'primary', id: 'choose-folder', onclick: () => folderInput.click() }, t('chooseFolder')),
    h('button', { type: 'button', id: 'choose-files', onclick: () => fileInput.click() }, t('chooseFiles'))
  )
}

// `text` with every one of `words` marked.
function marked(text, words) {
  const lower = text.toLowerCase()
  const out = []
  let from = 0
  for (;;) {
    let at = -1
    let length = 0
    for (const word of words) {
      const found = lower.indexOf(word, from)
      if (found >= 0 && (at < 0 || found < at)) [at, length] = [found, word.length]
    }
    if (at < 0) break
    out.push(text.slice(from, at), h('mark', {}, text.slice(at, at + length)))
    from = at + length
  }
  out.push(text.slice(from))
  return out
}

// A snippet keeps the match in view even when the line is very long.
function snippet(text, words) {
  const lower = text.toLowerCase()
  const places = words.map((word) => lower.indexOf(word)).filter((at) => at >= 0)
  const from = Math.max(0, (places.length > 0 ? Math.min(...places) : 0) - 30)
  const cut = text.slice(from, from + 90)
  return marked(`${from > 0 ? '…' : ''}${cut}${from + 90 < text.length ? '…' : ''}`, words)
}

const PLACES = {
  title: 'whereTitle',
  memo: 'memo',
  summary: 'summary',
  decisions: 'decisions',
  todos: 'todos',
  attendees: 'attendees',
  topics: 'topics',
  responses: 'responses',
  transcript: 'transcript',
  other: 'otherTitle'
}

// Where one search result was found.
const foundIn = ({ kind, text, words }) =>
  h(
    'span',
    { class: 'snippet' },
    h('span', { class: 'where' }, t(PLACES[kind])),
    kind === 'title' ? null : [t('colon'), ...snippet(text, words)]
  )

function rowNotes(meeting) {
  return [
    importNotes(meeting).length > 0 && t('rowImportNotes', importNotes(meeting).length),
    meeting.newer && t('rowNewer'),
    meeting.other.length > 0 && t('rowOther'),
    meeting.headingsInTranscript && t('rowHeadings')
  ].filter(Boolean)
}

const COPY_ROW = { later: 'rowCopyLater', earlier: 'rowCopyEarlier', unknown: 'rowCopy' }
const COPY_PAGE = { later: 'copyLater', earlier: 'copyEarlier', unknown: 'copyUnknown' }
// Files are told apart by name where their rows would look alike.
const showsSource = (meeting) =>
  needsFileName(meeting) || state.twins.has(nameAndTime(meeting)) || Boolean(meeting.copy)

// A row that says there are no decisions and to-dos also says why some text was not counted.
function rowMemoNotes(meeting) {
  if (meeting.memoMayHold) return [t('memoList')]
  return [
    meeting.memoList && t('memoList'),
    meeting.memoHeadings.length > 0 && !hasDecisionsOrTodos(meeting) && !listsMayMiss(meeting) && t('memoHeadings', meeting.memoHeadings)
  ].filter(Boolean)
}

function meetingItem({ meeting, hits }) {
  // An imported file was not looked through for decisions or to-dos, so none are counted or denied.
  const counts = meeting.imported ? '' : t('counts', meeting.decisions.length, meeting.todos.length, listsMayMiss(meeting))
  // Its first words tell two files of one name apart.
  const opening = meeting.imported ? [...(meeting.transcript[0]?.text ?? '')].slice(0, 60).join('') : ''
  return h(
    'li',
    { lang: scriptOf(meeting) },
    h(
      'button',
      {
        type: 'button',
        class: 'item',
        tabindex: -1,
        'data-id': meeting.id,
        onclick: () => openMeeting(meeting, hits),
        onfocus: (event) => {
          for (const other of event.target.closest('ul').querySelectorAll('button.item')) other.tabIndex = -1
          event.target.tabIndex = 0
          state.focusId = meeting.id
        }
      },
      h('span', { class: 'name' }, isSample(meeting) ? `${t('sampleTag')} · ${meeting.title}` : titleOf(meeting)),
      dateOf(meeting) || counts ? h('span', { class: 'meta' }, [dateOf(meeting), counts].filter(Boolean).join(' · ')) : null,
      opening ? h('span', { class: 'meta opening' }, opening) : null,
      rowNotes(meeting).map((note) => h('span', { class: 'meta note' }, note)),
      rowMemoNotes(meeting).map((note) => h('span', { class: 'meta' }, note)),
      meeting.copy ? h('span', { class: 'meta' }, t(COPY_ROW[meeting.copy])) : null,
      showsSource(meeting) ? h('span', { class: 'meta' }, sourceOf(meeting)) : null,
      hits.map(foundIn)
    )
  )
}

function meetingList(results) {
  const list = h(
    'ul',
    { 'aria-label': t('meetingList'), id: 'meetings', onkeydown: moveInList },
    results.map(meetingItem)
  )
  const buttons = [...list.querySelectorAll('button.item')]
  const start = buttons.find((button) => button.getAttribute('data-id') === state.focusId) ?? buttons[0]
  if (start) start.tabIndex = 0
  return list
}

function moveInList(event) {
  const buttons = [...event.currentTarget.querySelectorAll('button.item')]
  const at = buttons.indexOf(document.activeElement)
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key]
  if (at < 0 || to === undefined) return
  event.preventDefault()
  if (to < 0) byId('search')?.focus()
  else buttons[Math.min(to, buttons.length - 1)].focus()
}

function showResults() {
  const results = searchMeetings(state.index, state.query)
  byId('results').replaceChildren(meetingList(results))
  // Says which search the rows answer.
  byId('results').setAttribute('data-query', state.query)
  byId('matches').textContent = !state.query.trim()
    ? ''
    : results.length
      ? t('matches', results.length)
      : t('noMatch')
}

let searchTimer = null
function searchBox() {
  return h('input', {
    type: 'search',
    id: 'search',
    value: state.query,
    placeholder: t('searchLabel'),
    'aria-label': t('searchLabel'),
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: (event) => {
      state.query = event.target.value
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => byId('results') && showResults(), 120)
    },
    onkeydown: (event) => {
      if (event.key !== 'ArrowDown') return
      event.preventDefault()
      byId('results').querySelector('button.item')?.focus()
    }
  })
}

// Chinese and Japanese put nothing between sentences; English puts a space.
function sentences(...parts) {
  return parts.filter(Boolean).join(state.language === 'en' ? ' ' : '')
}

// "Other" only makes sense next to meetings that are listed.
function othersLine(result) {
  if (result.others.length === 0) return ''
  return t(result.meetings.length ? 'others' : 'othersOnly', result.others.length)
}

// Files by name, each with what to know about it.
const fileList = (files, prefix) =>
  h(
    'ul',
    { class: 'problems' },
    files.map(({ path, reason, line }) =>
      h('li', {}, h('b', {}, path), h('br'), line ? t('atLine', line) : '', t(`${prefix}_${reason}`))
    )
  )

function problems(result) {
  return [
    result.others.length
      ? h('details', { class: 'muted', id: 'others' }, h('summary', {}, othersLine(result)), fileList(result.others, 'skip'))
      : null,
    result.overCount ? h('p', { class: 'warn' }, t('overCount', result.overCount)) : null,
    result.unreadable.length
      ? h(
          'details',
          { class: 'warn', id: 'unreadable', open: result.unreadable.length <= 5 },
          h('summary', {}, t('unreadable', result.unreadable.length)),
          fileList(result.unreadable, 'reason')
        )
      : null
  ]
}

// An address Orca asks about before opening, or one to select and copy where it cannot open any.
function linkTo(address) {
  const open = window.orca?.shell?.openExternal
  if (!open) return h('span', { class: 'address' }, address)
  return h('button', { type: 'button', class: 'link', onclick: () => open(address).catch(console.error) }, address)
}

// The one line that says what came of the last choice.
function outcome(result) {
  if (result.meetings.length) return t('listed', result.meetings.length)
  return result.unreadable.length && !result.others.length ? t('noneRead') : t('noneFound')
}

function listView() {
  const result = state.chosen
  const count = result?.meetings.length ?? 0
  return [
    h('h1', { tabindex: -1, id: 'heading' }, 'Deban Meeting'),
    count ? null : h('p', { id: 'tagline' }, t('tagline')),
    sourceButtons(),
    h('p', { class: 'muted' }, sentences(t('dropHint'), t('notRemembered'))),
    state.reading
      ? h('p', { class: 'muted', id: 'progress' }, t('reading', Math.min(state.reading.done + 1, state.reading.total), state.reading.total))
      : null,
    state.failed ? h('p', { class: 'warn' }, t('failed')) : null,
    result && !state.reading
      ? h('p', { class: count ? 'muted' : 'warn', id: 'summary' }, outcome(result))
      : null,
    result && !state.reading ? problems(result) : null,
    count
      ? [searchBox(), h('p', { class: 'muted', id: 'matches', 'aria-live': 'polite' }), h('div', { id: 'results' })]
      : null,
    !count && !state.reading
      ? [
          h('div', { class: 'card' }, meetingList([{ meeting: sampleMeeting(), hits: [] }]), h('p', { class: 'muted' }, t('sampleIntro'))),
          h('p', { class: 'muted', id: 'about' }, state.language === 'en' ? `${t('about')} ` : t('about'), linkTo(ADDRESS)),
          h('p', { class: 'muted' }, t('howExport'))
        ]
      : null
  ]
}

// ---- One meeting -----------------------------------------------------------

function openMeeting(meeting, hits) {
  state.listScroll = window.scrollY
  state.focusId = meeting.id
  state.current = meeting
  state.hits = state.query.trim() ? hits.filter((hit) => hit.kind !== 'title') : []
  const lines = state.hits.filter((hit) => hit.kind === 'transcript').map((hit) => hit.at + 50)
  state.shown = Math.max(PAGE, ...lines)
  state.view = 'meeting'
  render()
  const target = view.querySelector('.hit')
  if (target) {
    target.closest('details')?.setAttribute('open', '')
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center' })
  } else {
    window.scrollTo(0, 0)
    byId('heading').focus({ preventScroll: true })
  }
}

function backToList() {
  state.view = 'list'
  render()
  window.scrollTo(0, state.listScroll)
  const button = [...view.querySelectorAll('button.item')].find((b) => b.getAttribute('data-id') === state.focusId)
  ;(button ?? byId('heading')).focus({ preventScroll: true })
}

// The searched words that were found in this entry.
const wordsAt = (kind, at) =>
  state.hits.filter((hit) => hit.kind === kind && hit.at === at).flatMap((hit) => hit.words)

// A list row, marked and focusable when it is a line the search found.
function row(kind, at, className, ...content) {
  const found = wordsAt(kind, at).length > 0
  return h('li', { class: found ? `${className} hit` : className, tabindex: found ? -1 : undefined }, ...content)
}

const heard = (text, kind, at) => {
  const words = wordsAt(kind, at)
  return words.length > 0 ? marked(text, words) : [text]
}

function section(title, ...content) {
  return [h('h2', {}, title), ...content]
}

function bulletSection(title, kind, items) {
  if (items.length === 0) return null
  return section(title, h('ul', {}, items.map((item, at) => row(kind, at, 'text bullet', ...heard(item, kind, at)))))
}

const transcriptRow = (entry, at) =>
  row(
    'transcript',
    at,
    'text entry',
    entry.time ? h('span', { class: 'time' }, `${entry.time} `) : null,
    entry.speaker ? h('b', {}, `${entry.speaker} `) : null,
    // In an imported file, a passage nobody is named for says so.
    !entry.speaker && state.current.imported ? h('span', { class: 'unknown muted' }, `${t('recNoSpeaker')} `) : null,
    ...heard(entry.text, 'transcript', at),
    entry.translation ? h('div', { class: 'translation' }, ...heard(entry.translation, 'transcript', at)) : null
  )

// A record without a transcript is one thing; a transcript that could not be found is another.
const noTranscript = (meeting) => t(meeting.transcriptUnread ? 'transcriptUnread' : 'noTranscript')

function transcriptSection(meeting) {
  const lines = meeting.transcript
  const elsewhere = sentenceNote(meeting, t)
  if (lines.length === 0) {
    return section(t('transcript'), h('p', { class: 'muted', id: 'no-transcript' }, elsewhere || noTranscript(meeting)))
  }
  const list = h('ul', { id: 'transcript', tabindex: -1 }, lines.slice(0, state.shown).map(transcriptRow))
  const more = h('div', { class: 'row' })
  const append = (upTo) => {
    const from = state.shown
    state.shown = Math.min(upTo, lines.length)
    list.append(...lines.slice(from, state.shown).map((entry, i) => transcriptRow(entry, from + i)))
    buttons()
    if (!more.firstChild) list.focus({ preventScroll: true })
  }
  const buttons = () => {
    const left = lines.length - state.shown
    if (left <= 0) return more.replaceChildren()
    if (more.firstChild) {
      more.firstChild.textContent = t('showMore', Math.min(MORE, left))
      return
    }
    more.replaceChildren(
      h('button', { type: 'button', id: 'show-more', onclick: () => append(state.shown + MORE) }, t('showMore', Math.min(MORE, left))),
      h('button', { type: 'button', id: 'show-all', onclick: () => append(lines.length) }, t('showAll'))
    )
  }
  buttons()
  const note = meeting.headingsInTranscript ? h('p', { class: 'warn', id: 'headings-note' }, t('headingsNote')) : null
  const outside = elsewhere ? h('p', { class: 'muted', id: 'sentences-outside' }, elsewhere) : null
  return section(`${t('transcript')} (${t('lineCount', lines.length)})`, outside, note, list, more)
}

// The names read as speakers, each with a box to take it out again.
function speakersSection(meeting) {
  const { found, off } = meeting.imported
  const unmarked = unmarkedMatters(meeting) ? h('p', { class: 'muted', id: 'unmarked-turn' }, t('unmarkedTurn')) : null
  if (found.length === 0) return [h('p', { id: 'speakers' }, t('speakersNone')), unmarked]
  const toggle = (name, at) => (event) => {
    const next = new Set(meeting.imported.off)
    if (event.target.checked) next.delete(name)
    else next.add(name)
    chooseNames(meeting, next)
    render()
    byId(`speaker-${at}`)?.focus()
  }
  const boxes = h(
    'fieldset',
    { id: 'speakers' },
    h('legend', {}, t('speakersChoose')),
    h(
      'div',
      { class: 'names' },
      found.map((name, at) =>
        h(
          'label',
          { class: 'check' },
          h('input', { type: 'checkbox', id: `speaker-${at}`, 'data-name': name, checked: !off.has(name), onchange: toggle(name, at) }),
          h('span', {}, name)
        )
      )
    ),
    h('p', { class: 'muted' }, t('speakersRule'))
  )
  return [boxes, unmarked]
}

function meetingView() {
  const meeting = state.current
  const written = meeting.summary.length + meeting.decisions.length + meeting.todos.length > 0
  const inMemo = wordsAt('memo', 0)
  return [
    h('button', { type: 'button', class: 'link', id: 'back', onclick: backToList }, t('backToList')),
    h('h1', { tabindex: -1, id: 'heading' }, titleOf(meeting)),
    h('p', { class: 'muted' }, [dateOf(meeting), sourceOf(meeting)].filter(Boolean).join(' · ')),
    isSample(meeting) ? h('p', { class: 'warn' }, sentences(`${t('sampleTag')}${state.language === 'en' ? '.' : '。'}`, t('sampleIntro'))) : null,
    h(
      'div',
      { class: 'row' },
      // The sample is invented; nothing of it is written anywhere.
      isSample(meeting) ? null : h('button', { type: 'button', class: 'primary', id: 'hand-off', onclick: openSend }, t('handOff')),
      h('button', { type: 'button', class: isSample(meeting) ? 'primary' : '', id: 'make-draft', onclick: openDraft }, t('makeDraft'))
    ),
    meeting.imported ? speakersSection(meeting) : null,
    importNotes(meeting).length
      ? h(
          'div',
          { class: 'warn', id: 'import-notes' },
          h('b', {}, t('importNotes')),
          h('ul', {}, importNotes(meeting).map((note) => h('li', {}, noteText(note, t))))
        )
      : null,
    meeting.attendees.length
      ? h(
          'p',
          { class: 'muted', id: 'attendees' },
          t('attendees'),
          t('colon'),
          meeting.attendees.flatMap((name, at) => [at ? t('nameGap') : '', ...heard(name, 'attendees', at)])
        )
      : null,
    meeting.copy ? h('p', { class: 'muted', id: 'copy-note' }, t(COPY_PAGE[meeting.copy])) : null,
    meeting.newer ? h('p', { class: 'warn', id: 'newer' }, t('newerNote')) : null,
    meeting.other.length ? h('p', { class: 'warn', id: 'other-warn' }, t('otherWarn')) : null,
    meeting.disordered ? h('p', { class: 'warn', id: 'disordered' }, t('disordered')) : null,
    !meeting.imported && !hasDecisionsOrTodos(meeting) && !listsMayMiss(meeting)
      ? h('p', { class: 'muted', id: 'none' }, t('noDecisionsOrTodos'))
      : null,
    meeting.renamedHeadings.length
      ? h('p', { class: 'muted', id: 'renamed' }, t('renamedHeadings', meeting.renamedHeadings))
      : null,
    written ? h('p', { class: 'muted', id: 'author' }, t(meeting.mayBeFromMemo ? 'aiNoteMemo' : 'aiNote')) : null,
    meeting.memo
      ? section(
          t('memo'),
          h('p', { class: inMemo.length ? 'text hit' : 'text', tabindex: -1 }, ...heard(meeting.memo, 'memo', 0)),
          meeting.memoHeadings.length
            ? h('p', { class: 'muted', id: 'memo-headings' }, t('memoHeadings', meeting.memoHeadings))
            : null,
          meeting.memoMayHold || meeting.memoList ? h('p', { class: 'muted', id: 'memo-list' }, t('memoList')) : null,
          meeting.memoSentences ? h('p', { class: 'muted', id: 'memo-sentences' }, t('memoSentences')) : null
        )
      : null,
    bulletSection(t('summary'), 'summary', meeting.summary),
    bulletSection(t('decisions'), 'decisions', meeting.decisions),
    meeting.todos.length
      ? section(
          t('todos'),
          h('ul', {}, meeting.todos.map((item, at) =>
            row('todos', at, item.done ? 'text todo done' : 'text todo', ...heard(item.text, 'todos', at), item.done ? ` (${t('doneMark')})` : null)
          ))
        )
      : null,
    meeting.other.length
      ? section(
          t('otherTitle'),
          h('p', { class: 'muted' }, t('otherNote')),
          h('ul', { id: 'other' }, meeting.other.map((part, at) =>
            row(
              'other',
              at,
              'other',
              h('b', {}, part.heading === null ? t('otherStart') : t('otherUnder', part.heading)),
              part.maybeMemo ? h('p', { class: 'muted' }, t('maybeMemo')) : null,
              part.lines.length
                ? h('p', { class: 'text' }, ...heard(part.lines.join('\n'), 'other', at))
                : h('p', { class: 'muted' }, t('otherEmpty'))
            )
          ))
        )
      : null,
    meeting.topics.length
      ? h(
          'details',
          {},
          h('summary', {}, t('topics')),
          h('ul', {}, meeting.topics.map((topic, at) =>
            row('topics', at, 'text', h('b', {}, ...heard(topic.title, 'topics', at)), h('ul', {}, topic.points.map((point) => h('li', { class: 'text bullet' }, ...heard(point, 'topics', at)))))
          ))
        )
      : null,
    meeting.responses.length
      ? h(
          'details',
          {},
          h('summary', {}, t('responses')),
          h('p', { class: 'muted' }, t('responsesNote')),
          h('ul', {}, meeting.responses.map((item, at) => row('responses', at, 'text bullet', ...heard(item, 'responses', at))))
        )
      : null,
    transcriptSection(meeting)
  ]
}

// ---- The task draft --------------------------------------------------------

function draftFor(meeting) {
  let draft = drafts.get(meeting.id)
  // An untouched draft is made anew each time, from the names as they are ticked now and in the
  // interface language; an edited one stays as it was written.
  if (!draft || draft.text === draft.generated) {
    const include = draft ? draft.include : !hasDecisionsOrTodos(meeting) && hasTranscript(meeting)
    const text = buildDraft(meeting, { includeTranscript: include, t })
    draft = { include, text, generated: text, language: state.language, backup: draft?.backup ?? null }
    drafts.set(meeting.id, draft)
  }
  return draft
}

function openDraft() {
  state.view = 'draft'
  render()
  window.scrollTo(0, 0)
  byId('heading').focus({ preventScroll: true })
}

function backToMeeting(from = 'make-draft') {
  state.view = 'meeting'
  state.hits = []
  state.shown = PAGE
  render()
  window.scrollTo(0, 0)
  byId(typeof from === 'string' ? from : 'make-draft').focus({ preventScroll: true })
}

// ---- Handing it to an agent ------------------------------------------------

const hand = createSend({
  h,
  byId,
  t: (...args) => t(...args),
  language: () => state.language,
  render: () => state.view === 'send' && render(),
  copyText: (text) => copyText(text),
  leave: () => backToMeeting('hand-off'),
  titleOf
})

function openSend() {
  state.view = 'send'
  hand.open(state.current)
  window.scrollTo(0, 0)
  byId('heading').focus({ preventScroll: true })
}

function copyText(text) {
  let done = false
  const put = (event) => {
    event.clipboardData.setData('text/plain', text)
    event.preventDefault()
    done = true
  }
  document.addEventListener('copy', put)
  try {
    document.execCommand('copy')
  } catch (error) {
    console.error(error)
  } finally {
    document.removeEventListener('copy', put)
  }
  return done
}

function draftView() {
  const meeting = state.current
  const draft = draftFor(meeting)
  const block = transcriptBlock(meeting, translator(draft.language))
  const status = h('p', { class: 'muted', id: 'draft-status', role: 'status' })
  const total = h('p', { class: 'muted', id: 'total' })
  const leftOut = h('p', { class: 'muted', id: 'left-out' })
  const long = h('p', { class: 'warn', id: 'too-long' }, t('tooLong'))
  // Said of an edited draft that no longer agrees with the meeting: it is not thrown away unasked.
  const stale = h(
    'div',
    { class: 'warn', id: 'stale-draft', role: 'alert' },
    h('p', {}, t('draftStale')),
    h('button', { type: 'button', id: 'redo-draft', onclick: () => startOver() }, t('redoDraft'))
  )
  let comparedWith = null
  let asTickedNow = ''
  const thin = h('p', { class: 'warn', id: 'thin' }, t('thin'))
  const copied = h('p', { class: 'muted', id: 'copied', role: 'status' })
  const restart = h('div', { class: 'row', id: 'restart' })
  const label = h('span', { id: 'include-label' })
  const area = h('textarea', {
    id: 'draft-text',
    spellcheck: 'false',
    lang: scriptOf(meeting),
    'aria-label': t('draftLabel'),
    oninput: () => {
      draft.text = area.value
      copied.textContent = ''
      refresh()
    }
  })
  area.value = draft.text
  const include = h('input', {
    type: 'checkbox',
    id: 'include-transcript',
    disabled: !block,
    onchange: () => change(include.checked)
  })
  include.checked = draft.include

  function refresh() {
    const length = characters(draft.text)
    label.textContent = draft.include && block ? t('includeTranscriptCount', characters(block)) : t('includeTranscript')
    total.textContent = t('total', length)
    long.hidden = length <= LONG_DRAFT
    thin.hidden =
      hasDecisionsOrTodos(meeting) || listsMayMiss(meeting) || meeting.memoHeadings.length > 0 || draft.include
    leftOut.textContent = leftOutLine(meeting, draft.include && Boolean(block), t)
    leftOut.hidden = !leftOut.textContent
    const edited = draft.text !== draft.generated
    if (comparedWith !== draft.generated) {
      comparedWith = draft.generated
      asTickedNow = buildDraft(meeting, { includeTranscript: draft.include, t: translator(draft.language) })
    }
    stale.hidden = !edited || asTickedNow === draft.generated
    const wanted = `${edited}${Boolean(draft.backup)}`
    // Rebuilt only when what it offers changes, so typing does not move focus.
    if (restart.getAttribute('data-state') === wanted) return
    restart.setAttribute('data-state', wanted)
    restart.replaceChildren(
      ...[
        edited ? h('button', { type: 'button', id: 'start-over', onclick: askStartOver }, t('startOver')) : null,
        draft.backup ? h('button', { type: 'button', id: 'undo-start-over', onclick: undoStartOver }, t('undoStartOver')) : null
      ].filter(Boolean)
    )
  }

  function change(want) {
    const written = translator(draft.language)
    const fresh = buildDraft(meeting, { includeTranscript: want, t: written })
    copied.textContent = ''
    status.textContent = ''
    if (draft.text === draft.generated) {
      draft.text = fresh
    } else {
      const result = toggleTranscript(draft.text, meeting, want, written)
      if (!result.ok) {
        include.checked = draft.include
        status.textContent = t('cannotToggle')
        return
      }
      draft.text = result.text
      status.textContent = sentences(t(want ? 'added' : 'removed'), result.requestKept ? t('requestKept') : '')
    }
    draft.include = want
    draft.generated = fresh
    area.value = draft.text
    refresh()
  }

  function askStartOver() {
    const confirm = h('button', { type: 'button', id: 'confirm-start-over', onclick: startOver }, t('confirmStartOver'))
    restart.setAttribute('data-state', 'asking')
    restart.replaceChildren(confirm)
    confirm.focus()
  }

  function startOver() {
    draft.backup = { text: draft.text, include: draft.include, language: draft.language, generated: draft.generated }
    draft.language = state.language
    draft.text = draft.generated = buildDraft(meeting, { includeTranscript: draft.include, t })
    area.value = draft.text
    status.textContent = ''
    refresh()
    area.focus()
  }

  function undoStartOver() {
    const { text, include: had, language, generated } = draft.backup
    draft.backup = null
    draft.include = include.checked = had
    draft.language = language
    draft.text = area.value = text
    // What it was made from comes back with it, so that the notice does too.
    draft.generated = generated
    status.textContent = ''
    refresh()
    area.focus()
  }

  refresh()
  return [
    h('button', { type: 'button', class: 'link', id: 'back', onclick: backToMeeting }, t('backToMeeting')),
    h('h1', { tabindex: -1, id: 'heading' }, t('draftTitle')),
    h('p', { class: 'muted' }, [titleOf(meeting), dateOf(meeting), state.twins.has(nameAndTime(meeting)) ? meeting.path : ''].filter(Boolean).join(' · ')),
    isSample(meeting) ? h('p', { class: 'warn' }, t('sampleTag')) : null,
    // The same meeting in two files must not be handed over twice.
    meeting.copy ? h('p', { class: 'warn', id: 'draft-copy' }, sentences(t(COPY_PAGE[meeting.copy]), t('twice'))) : null,
    stale,
    area,
    h('label', { class: 'check' }, include, label),
    !block ? h('p', { class: 'muted' }, noTranscript(meeting)) : null,
    status,
    leftOut,
    total,
    long,
    thin,
    restart,
    h('p', { class: 'warn', id: 'ai-notice' }, t('aiNotice')),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        {
          type: 'button',
          class: 'primary',
          id: 'copy',
          onclick: () => {
            const done = copyText(draft.text)
            copied.textContent = done ? t('copied', characters(draft.text)) : t('copyFailed')
            if (!done) area.select()
          }
        },
        t('copy')
      )
    ),
    h('p', { class: 'muted' }, t('pasteNote')),
    copied
  ]
}

// ---- Rendering -------------------------------------------------------------

function render() {
  const build = { list: listView, meeting: meetingView, draft: draftView, send: hand.page }[state.view]
  view.className = 'view'
  view.lang = state.view === 'list' || state.view === 'send' ? '' : (scriptOf(state.current) ?? '')
  if (!view.lang) view.removeAttribute('lang')
  view.replaceChildren(...build().flat(3).filter(Boolean))
  if (state.view === 'list' && state.chosen?.meetings.length) showResults()
}

document.addEventListener('keydown', (event) => {
  // Escape also cancels an input method's composition and clears the search box.
  if (event.key !== 'Escape' || event.isComposing || event.target.matches('textarea, input[type=search]')) return
  if (state.view === 'draft') backToMeeting()
  else if (state.view === 'send') !hand.busy() && backToMeeting('hand-off')
  else if (state.view === 'meeting') backToList()
})

// Orca's language arrives just after the panel loads, together with the first theme event.
function followLanguage() {
  const language = pickLanguage(window.orca?.locale ?? navigator.language)
  if (language === state.language) return
  state.language = language
  t = translator(language)
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : language
  if (state.current && isSample(state.current)) state.current = sampleMeeting()
  render()
}

document.documentElement.lang = 'en'
render()
followLanguage()
window.orca?.on?.('theme', followLanguage)
setTimeout(followLanguage, 500)
