// The panel. Every string that comes from a meeting reaches the page as a text node, never as markup.
import { createPresence, SAY_EVERY } from './lib/presence.js'
import { pickLanguage, translator } from './lib/i18n.js'
import { PANEL_NAME } from './parts.js'
import { createRecord } from './record-view.js'

const ADDRESS = 'https://deban.app/meeting/'

const state = { language: 'en', view: 'list', listScroll: 0, menu: false }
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
  // A list within a list is still elements: left as it is, it would be written out as text.
  for (const child of children.flat(Infinity)) {
    if (child !== undefined && child !== null && child !== false) node.append(child)
  }
  return node
}

const byId = (id) => document.getElementById(id)
// A copy of one of the icons written out in panel.html.
function icon(name, size) {
  const made = byId('icons').content.querySelector(`[data-icon="${name}"]`).cloneNode(true)
  if (size) {
    made.setAttribute('width', size)
    made.setAttribute('height', size)
  }
  return made
}
// The part of the home page that scrolls, where one is drawn.
const scrolled = () => view.querySelector('.scroll')

const app = byId('app')
const view = h('div', { id: 'view' })
// Said to a screen reader and not drawn. It stays in the page, so that a change to it is heard.
const spoken = h('p', { class: 'sr', role: 'status', id: 'said' })
app.replaceChildren(view, spoken)
function announce(words) {
  spoken.textContent = ''
  setTimeout(() => (spoken.textContent = words), 50)
}

// ---- The pages -------------------------------------------------------------

const brand = (...right) =>
  h(
    'header',
    { class: 'bar' },
    h('span', { class: 'mark' }, icon('leaves')),
    h('div', { class: 'brand' }, h('h1', { tabindex: -1, id: 'heading' }, PANEL_NAME)),
    ...right
  )

// Recording needs the desktop app, where the plugin has its own process.
const hosted = () => Boolean(window.orca?.plugin?.request)

// An address Orca asks about before opening, or one to select and copy where it cannot open any.
function linkTo(address, words) {
  const open = window.orca?.shell?.openExternal
  if (!open) return h('span', { class: 'address' }, address)
  return h('button', { type: 'button', class: 'link', id: 'windows-link', onclick: () => open(address).catch(console.error) }, words)
}

// A computer that cannot record: what is needed, and no button that could not be pressed.
function unsupportedView(why) {
  return [
    brand(),
    h(
      'div',
      { class: 'scroll' },
      h(
        'section',
        { class: 'card pad center', id: 'unsupported' },
        h('h2', { class: 'lead' }, t('uns_needs')),
        why === 'windows' ? h('p', {}, linkTo(t('uns_address'), t('uns_windows'))) : null
      )
    )
  ]
}

// What is said of something that went wrong stands above the calendar, which keeps its height
// whichever day is picked; the list under it scrolls, and the button to record stays at the foot.
function listView() {
  const home = record.home()
  const notes = home.notes.filter(Boolean)
  return [
    brand(moreMenu(home.menu)),
    notes.length ? h('div', { class: 'home-notes' }, notes) : null,
    h('div', { class: 'home-cal' }, home.calendar),
    h('div', { class: 'scroll', 'aria-label': t('app_recentMeetings'), role: 'region' }, home.recent ?? home.empty),
    h('footer', { class: 'foot' }, h('button', { type: 'button', class: home.live ? 'btn big rec going' : 'btn primary big rec', id: 'record', onclick: openRecord }, home.label))
  ]
}

// ---- Recording -------------------------------------------------------------

const record = createRecord({
  h,
  icon,
  t: (...args) => t(...args),
  language: () => state.language,
  render: () => render(),
  // A meeting chosen on the home page is shown on the recording page.
  enter: () => openRecord(false),
  enterAgent: () => openAgent(),
  copy: (text) => copyText(text),
  announce,
  leave: () => leaveRecord(),
  address: ADDRESS
})

// `another`: the start button was pressed, so a meeting that has ended is put away first.
function openRecord(another = true) {
  state.menu = false
  state.listScroll = scrolled()?.scrollTop ?? 0
  if (another !== false) record.putAway()
  state.view = 'record'
  render()
  record.open()
  byId('heading').focus({ preventScroll: true })
}

// Leaving the page leaves the meeting running; the status bar goes on showing it.
function leaveRecord() {
  state.view = 'list'
  render()
  if (scrolled()) scrolled().scrollTop = state.listScroll
  byId('record')?.focus({ preventScroll: true })
}

// The "…" menu. It opens with Enter, Space or the down arrow; the arrows, Home and End move in it;
// Escape closes it and goes back to its button; leaving it closes it.
function moreMenu(entries) {
  const list = h(
    'div',
    { class: 'menu', role: 'menu', id: 'more-menu' },
    entries.map(({ id, label, run }) =>
      h('button', { type: 'button', role: 'menuitem', tabindex: -1, id, onclick: () => (openMenu(false, true), run()) }, label)
    )
  )
  const items = () => [...list.children]
  const opener = h(
    'button',
    {
      type: 'button',
      class: 'icon-btn',
      id: 'more',
      'aria-haspopup': 'menu',
      'aria-controls': 'more-menu',
      'aria-label': t('new_more'),
      title: t('new_more'),
      onclick: () => {
        openMenu(list.hidden)
        if (!list.hidden) items()[0].focus()
      },
      onkeydown: (event) => {
        if (event.key !== 'ArrowDown') return
        event.preventDefault()
        openMenu(true)
        items()[0].focus()
      }
    },
    icon('more', 18)
  )
  list.addEventListener('keydown', (event) => {
    const all = items()
    const at = all.indexOf(document.activeElement)
    const to = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    all[to].focus()
  })
  const wrap = h('div', { class: 'menu-wrap' }, opener, list)
  wrap.addEventListener('focusout', () =>
    // After the focus has landed. A menu that was drawn over is no longer on the page.
    setTimeout(() => wrap.isConnected && !wrap.contains(document.activeElement) && openMenu(false))
  )
  list.hidden = !state.menu
  opener.setAttribute('aria-expanded', String(state.menu))
  return wrap
}

// Reached from the "…" menu, and left as the recording page is.
function openAgent() {
  state.listScroll = scrolled()?.scrollTop ?? 0
  state.view = 'agent'
  render()
  record.openAgent()
  byId('heading').focus({ preventScroll: true })
}

function openMenu(open, back) {
  state.menu = open
  const list = byId('more-menu')
  if (!list) return
  list.hidden = !open
  byId('more').setAttribute('aria-expanded', String(open))
  if (!open && back) byId('more').focus()
}

// While an input method is putting a word together on the home or recording page, its box is not
// replaced: the letters typed so far would be left in it as they are. The page is drawn once the word
// is done.
let composing = null
let owed = false
// A click elsewhere in Orca leaves the focus where it was inside the panel: only the window is left.
globalThis.window?.addEventListener?.('blur', () => state.menu && openMenu(false))
document.addEventListener('compositionstart', (event) => (composing = event.target))
document.addEventListener('compositionend', () => {
  composing = null
  // After the box has been handed the finished word.
  if (owed) setTimeout(render)
})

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

// The parts that scroll by themselves. The captions stay with their newest line unless scrolled up.
// The parts that scroll by themselves. The captions stay with their newest line unless scrolled up.
const SCROLLERS = ['.scroll', '.live', '.lines']
let drawnView = ''
let drawnPage = ''

function render() {
  if (composing?.isConnected) return void (owed = true)
  owed = false
  // Until the plugin has said whether this computer can record, nothing to press is drawn.
  const machine = hosted() ? record.machine() : 'browser'
  const page = machine === null ? 'waiting' : machine ? 'unsupported' : state.view
  const build = { waiting: () => [brand()], unsupported: () => unsupportedView(machine), list: listView, record: record.page, agent: record.agentPage }[page]
  // The same page drawn again: what the person is in keeps the keyboard, the caret and the place.
  const again = drawnPage === page
  const held = again && view.contains(document.activeElement) ? document.activeElement : null
  const caret = typeof held?.selectionStart === 'number' ? [held.selectionStart, held.selectionEnd] : null
  const places = SCROLLERS.map((selector) => {
    const node = again ? view.querySelector(selector) : null
    return node && { top: node.scrollTop, end: node.scrollHeight - node.scrollTop - node.clientHeight < 8 }
  })
  drawnPage = page
  // The home page asks how recording goes for as long as it is shown, and so does the page that waits
  // to be told what computer this is.
  const watching = page === 'record' ? 'record' : page === 'unsupported' ? 'none' : 'list'
  if (hosted() && drawnView !== watching) {
    if (watching === 'list') record.watch()
    else if (watching === 'none') record.close()
    else if (drawnView === 'list') record.close()
    drawnView = watching
  }
  view.className = 'view panel'
  document.body.classList.add('shell')
  view.replaceChildren(...build().flat(3).filter(Boolean))
  SCROLLERS.forEach((selector, at) => {
    const node = view.querySelector(selector)
    if (!node) return
    const place = places[at]
    if (selector === '.lines' && (!place || place.end)) node.scrollTop = node.scrollHeight
    else if (place) node.scrollTop = place.top
  })
  if (held && !held.isConnected) {
    const same = held.id ? byId(held.id) : null
    same?.focus({ preventScroll: true })
    if (same && caret) same.setSelectionRange(...caret)
  }
}

document.addEventListener('click', (event) => {
  if (state.menu && !event.target.closest?.('.menu-wrap')) openMenu(false)
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.menu) return openMenu(false, true)
  // Escape also cancels an input method's composition.
  if (event.key !== 'Escape' || event.isComposing || event.target.matches('textarea')) return
  if (state.view === 'record' || state.view === 'agent') leaveRecord()
})

// Orca's language arrives just after the panel loads, together with the first theme event.
function followLanguage() {
  const language = pickLanguage(window.orca?.locale ?? navigator.language)
  if (language === state.language) return
  state.language = language
  t = translator(language)
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : language
  render()
}

document.documentElement.lang = 'en'
render()
followLanguage()
if (hosted()) {
  const here = createPresence({
    say: () => window.orca.plugin.request('record.here', {})?.catch(() => {}),
    page: document,
    frame: globalThis.requestAnimationFrame?.bind(globalThis)
  })
  setInterval(here, SAY_EVERY)
}
window.orca?.on?.('theme', followLanguage)
setTimeout(followLanguage, 500)
