// The panel in a real, fresh Orca on macOS: choose a folder, drag files and a folder in, switch the
// sidebar tab and back, copy the draft and paste it. It moves the mouse, types and writes into the
// home folder, so it runs only on a throwaway GitHub Actions machine.
//
// Each of the four has a real way (mouse, keyboard, macOS dialogs, Finder) and, where one exists, a
// second way through the DevTools protocol that proves less. A failure never stops the run.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { exportText, makeFixtures } from '../../dev/make-fixtures.mjs'
import { readChosen } from '../../src/lib/reading.js'
import { attach, listTargets } from './cdp.mjs'

if (process.env.GITHUB_ACTIONS !== 'true') {
  console.error('This test takes over the mouse and keyboard. It runs only in GitHub Actions.')
  process.exit(2)
}

const APP = '/Applications/Orca.app'
const CLI = `${APP}/Contents/Resources/bin/orca`
const PORT = 9333
const OUT = process.env.OUT ?? join(process.env.RUNNER_TEMP, 'real-orca')
const HELPER = process.env.INPUT_HELPER ?? join(process.env.RUNNER_TEMP, 'input')
const WORK = join(homedir(), 'deban-test')
const SHOTS = join(OUT, 'shots')
const MARK = ' EDITED-BY-THE-TEST'
mkdirSync(SHOTS, { recursive: true })
mkdirSync(WORK, { recursive: true })

// ---- Logging and running things --------------------------------------------

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function log(...parts) {
  const line = `${new Date().toISOString().slice(11, 23)} ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}`
  console.log(line)
  appendFileSync(join(OUT, 'run.log'), `${line}\n`)
}

function sh(command, args, { timeout = 30_000, input, quiet = false } = {}) {
  const done = spawnSync(command, args, { encoding: 'utf8', timeout, input, maxBuffer: 32 * 1024 * 1024 })
  const result = { code: done.status, stdout: done.stdout ?? '', stderr: (done.stderr ?? '') + (done.error ? String(done.error) : '') }
  if (!quiet) log(`$ ${basename(command)} ${args.join(' ').slice(0, 300)} -> ${result.code}`, `${result.stdout}${result.stderr}`.slice(0, 3000))
  return result
}

function osa(script, options) {
  const result = sh('osascript', ['-e', script], options)
  if (result.code !== 0) throw new Error(`osascript: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

const events = (command) => osa(`tell application "System Events" to ${command}`)
const front = (name) => events(`set frontmost of process "${name}" to true`)
const using = (modifiers) => (modifiers.length ? ` using {${modifiers.map((m) => `${m} down`).join(', ')}}` : '')
const keyCode = (code, ...modifiers) => events(`key code ${code}${using(modifiers)}`)
const typeText = (text, ...modifiers) => events(`keystroke ${JSON.stringify(text)}${using(modifiers)}`)
const KEY = { return: 36, escape: 53 }
// For the second ways, which must run even where the keyboard or the window order cannot be used.
const ifPossible = (action) => {
  try {
    action()
  } catch (error) {
    log('went on without:', error.message)
  }
}

function helper(...args) {
  const result = sh(HELPER, args.map(String), { quiet: args[0] === 'ax' })
  if (result.code !== 0) throw new Error(`input ${args[0]}: ${result.stdout}${result.stderr}`)
  return JSON.parse(result.stdout)
}

let shots = 0
function shot(name) {
  sh('screencapture', ['-x', '-t', 'jpg', join(SHOTS, `${String(++shots).padStart(2, '0')}-${name}.jpg`)], { quiet: true })
}

async function waitFor(what, check, timeout = 15_000) {
  const until = Date.now() + timeout
  let last
  for (;;) {
    try {
      const value = await check()
      if (value) return value
      last = undefined
    } catch (error) {
      last = error
    }
    if (Date.now() > until) throw new Error(`waited ${timeout} ms for ${what}${last ? `: ${last.message}` : ''}`)
    await wait(400)
  }
}

// ---- Orca ------------------------------------------------------------------

let orcaProcess
let main
let guest
let pluginKey

function orca(...args) {
  const result = sh(CLI, [...args, '--json'], { timeout: 90_000 })
  let json
  try {
    json = JSON.parse(result.stdout)
  } catch {
    json = undefined
  }
  return { ...result, json, text: `${result.stdout}\n${result.stderr}` }
}

const consoleLog = (who) => (type, text) => appendFileSync(join(OUT, `console-${who}.log`), `${type} ${text}\n`)

async function findTarget(what, matches, timeout) {
  return waitFor(what, async () => (await listTargets(PORT)).find(matches), timeout)
}

async function attachMain() {
  const target = await findTarget('the Orca window', (t) => t.type === 'page' && !t.url.startsWith('devtools:') && t.url !== 'about:blank', 90_000)
  main = await attach(target, consoleLog('orca'))
  await waitFor('Orca to finish loading', () => main.evaluate('Boolean(window.api && document.querySelector("#root")?.childElementCount)'), 60_000)
}

async function attachGuest() {
  const target = await findTarget('the plugin panel', (t) => t.url.startsWith('orca-plugin-frame:'), 30_000)
  if (guest?.target.id !== target.id) {
    guest?.close()
    guest = await attach(target, consoleLog('panel'))
  }
  return guest
}

const inGuest = (expression) => guest.evaluate(expression)
const titles = () => inGuest('[...document.querySelectorAll("#meetings button.item .name")].map((e) => e.textContent)')
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`
const exists = (cdp, selector) => cdp.evaluate(`Boolean(${query(selector)})`)

// ---- Where things are on the screen ----------------------------------------

const centre = (expression) => `(() => { const e = ${expression}; if (!e) return null; e.scrollIntoView({ block: "nearest" });
  const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`

// From a point inside a page to a point on the screen. A first guess from the window's position is
// then corrected by where the page says the pointer arrived.
async function screenPoint(cdp, local) {
  const frame = await main.evaluate(`(() => {
    const view = document.querySelector('[data-plugin-panel-surface] webview');
    const r = view?.getBoundingClientRect();
    return { x: window.screenX + (window.outerWidth - window.innerWidth) / 2, y: window.screenY + window.outerHeight - window.innerHeight,
      zoom: window.outerWidth / window.innerWidth, view: r && { x: r.x, y: r.y, width: r.width, height: r.height } } })()`)
  let origin = { x: frame.x, y: frame.y }
  let scale = frame.zoom
  if (cdp !== main) {
    if (!frame.view) throw new Error('the panel is not on screen')
    origin = { x: frame.x + frame.view.x * frame.zoom, y: frame.y + frame.view.y * frame.zoom }
    scale = (frame.view.width * frame.zoom) / (await cdp.evaluate('window.innerWidth'))
  }
  const guess = { x: origin.x + local.x * scale, y: origin.y + local.y * scale }
  await cdp.evaluate(`window.__mouse = null; if (!window.__listening) { window.__listening = true;
    addEventListener("mousemove", (e) => { window.__mouse = { x: e.clientX, y: e.clientY } }, true) }`)
  helper('move', guess.x + 1, guess.y)
  helper('move', guess.x, guess.y)
  await wait(250)
  const seen = await cdp.evaluate('window.__mouse')
  log('pointer', { window: frame, local, guess, seen })
  if (!seen) return guess
  return { x: guess.x + (local.x - seen.x) * scale, y: guess.y + (local.y - seen.y) * scale }
}

async function realClick(cdp, expression) {
  const local = await cdp.evaluate(centre(expression))
  if (!local) throw new Error(`not there: ${expression}`)
  const point = await screenPoint(cdp, local)
  helper('click', point.x, point.y)
}

async function protocolClick(cdp, expression) {
  const local = await cdp.evaluate(centre(expression))
  if (!local) throw new Error(`not there: ${expression}`)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type, x: local.x, y: local.y, button: 'left', clickCount: 1 })
  }
}

// A newer version of Orca and the tour of a first start put notices over the window, the sidebar
// included. A person closes them, and so does the test, with the mouse.
const NOTICE = '[aria-label="Dismiss update"], [aria-label="Dismiss tip"], [data-contextual-tour-dismiss]'
async function closeNotices() {
  const next = `[...document.querySelectorAll(${JSON.stringify(NOTICE)})].find((e) => e.getBoundingClientRect().width > 0)`
  for (let i = 0; i < 6 && (await main.evaluate(`Boolean(${next})`)); i++) {
    const label = await main.evaluate(`(${next}).getAttribute("aria-label")`)
    front('Orca')
    await realClick(main, next)
    await wait(800)
    log('closed a notice of Orca:', label)
  }
}

// Clicks with the real mouse. Only a step that prepares another may then go through the protocol: in
// the four checks (`onlyReal`) a click that does nothing is a failure.
async function click(cdp, expression, done, what, { onlyReal = false } = {}) {
  try {
    await closeNotices()
    front('Orca')
    await realClick(cdp, expression)
    await waitFor(what, done, 6000)
    return 'real mouse'
  } catch (error) {
    log(`real click did not do "${what}":`, error.message)
    shot(`real-click-failed-${what.replace(/\W+/g, '-')}`)
    if (onlyReal) throw new Error(`the real click did not do "${what}": ${error.message}`)
  }
  await protocolClick(cdp, expression)
  await waitFor(what, done, 8000)
  return 'protocol click (the real click did nothing)'
}

// ---- Results ---------------------------------------------------------------

const results = []

async function diagnose(name) {
  shot(`failed-${name}`)
  const save = (file, text) => writeFileSync(join(OUT, `failed-${name}-${file}`), text)
  for (const app of ['Orca', 'Finder']) {
    try {
      save(`ax-${app}.json`, JSON.stringify(helper('ax', app), null, 1))
    } catch (error) {
      log(`no accessibility tree of ${app}:`, error.message)
    }
  }
  try {
    save('targets.json', JSON.stringify(await listTargets(PORT), null, 1))
    save('orca.html', await main.evaluate('document.body.outerHTML.slice(0, 400000)'))
    save('panel.html', await inGuest('document.body.outerHTML.slice(0, 400000)'))
  } catch (error) {
    log('page dump failed:', error.message)
  }
}

async function attempt(step, way, proves, run) {
  log(`==== ${step} | ${way}`)
  const name = `${step}-${way}`.replace(/\W+/g, '-').toLowerCase()
  try {
    const detail = (await run()) ?? ''
    shot(name)
    results.push({ step, way, outcome: 'passed', proves, detail })
    log('passed', detail)
    return true
  } catch (error) {
    results.push({ step, way, outcome: 'FAILED', proves, detail: error.message })
    log('FAILED', error.stack)
    await diagnose(name)
    return false
  }
}

function writeReport() {
  const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ').slice(0, 500)
  const table = [
    '| step | way | outcome | what a pass proves | detail |',
    '|---|---|---|---|---|',
    ...results.map((r) => `| ${[r.step, r.way, r.outcome, r.proves, r.detail].map(cell).join(' | ')} |`)
  ].join('\n')
  writeFileSync(join(OUT, 'report.md'), `${table}\n`)
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(results, null, 1))
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`)
}

// ---- Invented meetings -----------------------------------------------------

function filesUnder(folder) {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

// What the panel should list for these files, worked out by its own reader.
async function expected(paths, root) {
  const entries = paths.map((path) => ({ file: new File([readFileSync(path)], basename(path)), path: relative(root, path) }))
  return (await readChosen(entries)).meetings.map((m) => m.title)
}

const CHOSEN = join(WORK, 'chosen')
makeFixtures(CHOSEN)
const DRAG = join(WORK, 'drag')
const DRAGGED = ['Dragged file one.md', 'Dragged file two.md', 'Dragged folder']
mkdirSync(join(DRAG, 'Dragged folder', 'inside'), { recursive: true })
for (const [file, title] of [
  ['Dragged file one.md', 'Dragged one'],
  ['Dragged file two.md', 'Dragged two'],
  ['Dragged folder/inside/nested.md', 'Dragged from a folder']
]) {
  writeFileSync(join(DRAG, file), exportText({
    title, date: '2026-12-01 10:00', decisions: [`Keep ${title}`], todos: [`Check ${title}`],
    transcript: [{ at: 0, speaker: 'Robin', text: 'A short line.' }]
  }))
}

const sameList = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

async function listIs(want, timeout = 15_000) {
  await waitFor(`${want.length} meetings listed`, async () => (await titles()).length === want.length, timeout)
  const got = await titles()
  const missing = want.filter((title) => title && !got.includes(title))
  if (missing.length) throw new Error(`listed ${JSON.stringify(got)}, without ${JSON.stringify(missing)}`)
  return `${got.length} meetings listed; ${await inGuest('document.querySelector("#summary")?.textContent ?? ""')}`
}

// The second way in: hand the hidden file input its paths through the protocol.
async function setInput(selector, paths) {
  const { root } = await guest.send('DOM.getDocument')
  const { nodeId } = await guest.send('DOM.querySelector', { nodeId: root.nodeId, selector })
  await guest.send('DOM.setFileInputFiles', { nodeId, files: paths })
}

// Steps after a failed one still need a list to work on.
async function ensureList() {
  if ((await titles().catch(() => [])).length) return
  for (let i = 0; i < 3 && (await exists(guest, '#back')); i++) await protocolClick(guest, query('#back'))
  if ((await titles()).length) return
  await setInput('#file-input', filesUnder(CHOSEN).filter((p) => p.endsWith('.md') && !p.includes('old encoding')))
  await waitFor('a list by the second way', async () => (await titles()).length, 15_000)
}

async function openDraft() {
  if (await exists(guest, '#draft-text')) return
  await ensureList()
  if (!(await exists(guest, '#make-draft'))) {
    await click(guest, query('#meetings button.item'), () => exists(guest, '#make-draft'), 'open a meeting')
  }
  await click(guest, query('#make-draft'), () => exists(guest, '#draft-text'), 'make the draft')
}

const draftValue = () => inGuest('document.querySelector("#draft-text").value')

// ---- Setting up ------------------------------------------------------------

function launch() {
  const logFile = openSync(join(OUT, 'orca-stdout.log'), 'a')
  orcaProcess = spawn(`${APP}/Contents/MacOS/Orca`, [`--remote-debugging-port=${PORT}`], {
    stdio: ['ignore', logFile, logFile],
    detached: true,
    env: { ...process.env, DO_NOT_TRACK: '1', ORCA_TELEMETRY_DISABLED: '1' }
  })
  orcaProcess.on('exit', (code) => log('Orca ended with', code))
}

async function setUp() {
  await attempt('setup', 'permissions', 'the machine lets the test click, type and take pictures', async () => {
    const facts = helper('facts')
    if (!facts.accessibility || !facts.postEvents) throw new Error(JSON.stringify(facts))
    return JSON.stringify(facts)
  })

  await attempt('setup', 'start a fresh Orca', 'the official build starts for the first time', async () => {
    launch()
    await attachMain()
    await waitFor('the command line to reach Orca', () => orca('status').code === 0, 90_000)
    const facts = helper('facts')
    await waitFor('an Orca window to move', () => {
      events(`tell process "Orca"
        set position of window 1 to {0, 25}
        set size of window 1 to {${facts.screenWidth}, ${facts.screenHeight - 25}}
      end tell`)
      return true
    }, 30_000).catch((error) => log('window not resized:', error.message))
    await wait(3000)
    shot('first-run')
    return orca('status').stdout.slice(0, 300)
  })

  await attempt('setup', 'welcome screens', 'a new user can get past the welcome screens', async () => {
    const overlay = '[data-onboarding-overlay]'
    if (!(await exists(main, overlay))) return 'none shown'
    const skip = '[...document.querySelectorAll("[data-slot=dialog-content] button")].find((b) => b.textContent.trim() === "Skip")'
    try {
      front('Orca')
      keyCode(KEY.escape)
      await waitFor('the question whether to skip', () => main.evaluate(`Boolean(${skip})`), 8000)
      return await click(main, skip, async () => !(await exists(main, overlay)), 'skip the welcome screens')
    } catch (error) {
      log('skipping by hand failed, writing the state instead:', error.message)
      await main.evaluate('window.api.onboarding.update({ closedAt: Date.now(), outcome: "dismissed" })')
      await main.evaluate('location.reload()')
      await wait(5000)
      main.close()
      await attachMain()
      return `written through Orca's own settings call, because: ${error.message}`
    }
  })

  await attempt('setup', 'a project', 'a workspace exists, which Orca needs to show a plugin panel', async () => {
    const project = join(WORK, 'project')
    mkdirSync(project, { recursive: true })
    writeFileSync(join(project, 'README.md'), 'An empty project for the test.\n')
    const git = (...args) => sh('git', ['-C', project, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args])
    git('init', '-q')
    git('add', '-A')
    git('commit', '-qm', 'start')
    const added = orca('repo', 'add', '--path', project)
    if (added.code !== 0) throw new Error(added.text)
    return 'added'
  })

  const approveAndRun = (...args) => {
    let result = orca(...args)
    const fingerprint = result.text.match(/\bap\d+-[A-Za-z0-9_-]+/)?.[0]
    if (result.code !== 0 && fingerprint) result = orca(...args, '--approve', fingerprint)
    if (result.code !== 0) throw new Error(result.text)
    return result
  }
  const findKey = () => {
    const listed = orca('plugin', 'list')
    pluginKey = listed.text.match(/[a-z0-9-]+\.deban-meeting\b/i)?.[0]
    if (!pluginKey) throw new Error(`not listed: ${listed.text}`)
    return pluginKey
  }
  const installed = await attempt('setup', "install as the README says", 'the README\'s install command works on this commit (public repository)', async () => {
    approveAndRun('plugin', 'install', process.env.GITHUB_REPOSITORY)
    return findKey()
  })
  if (!installed) {
    await attempt('setup', 'load the checkout as a development folder', 'Orca loads the plugin; says nothing about installing it', async () => {
      approveAndRun('plugin', 'dev', 'load', process.env.GITHUB_WORKSPACE)
      return findKey()
    })
  }

  await attempt('setup', 'open the panel', 'the panel draws in the real sidebar', async () => {
    const opened = orca('plugin', 'open', pluginKey)
    if (opened.code !== 0) throw new Error(opened.text)
    await attachGuest()
    await waitFor('the choose-folder button', () => exists(guest, '#choose-folder'))
    return `${pluginKey}; ${guest.target.url.slice(0, 80)}`
  })
}

// ---- The four --------------------------------------------------------------

async function chooseFolder() {
  const want = await expected(filesUnder(CHOSEN), WORK)
  // The two ways of choosing are shown once asked for.
  if (await inGuest(`document.getElementById('choose-folder')?.closest('[hidden]') !== null`)) await protocolClick(guest, query('#import-toggle'))
  const passed = await attempt('1 choose folder', 'real', 'a click opens the macOS dialog, and the folder picked there is read', async () => {
    const sheet = () => helper('ax', 'Orca').some((row) => row.AXRole === 'AXSheet' || row.AXSubrole === 'AXDialog')
    const how = await click(guest, query('#choose-folder'), sheet, 'open the folder dialog', { onlyReal: true }).catch((error) => {
      log(error.message)
      return 'the accessibility tree showed no dialog, typed the path anyway'
    })
    await wait(1500)
    shot('folder-dialog')
    typeText('g', 'command', 'shift')
    await wait(1200)
    typeText(CHOSEN)
    await wait(1200)
    shot('folder-path-typed')
    keyCode(KEY.return)
    await wait(1500)
    shot('folder-picked')
    keyCode(KEY.return)
    return `${how}; ${await listIs(want, 20_000)}`
  })
  if (passed) return
  await attempt('1 choose folder', 'second way', 'the panel in real Orca reads a chosen folder; NOT that the dialog opens', async () => {
    ifPossible(() => { front('Orca'); keyCode(KEY.escape); keyCode(KEY.escape) })
    try {
      await setInput('#folder-input', [CHOSEN])
      return await listIs(want)
    } catch (error) {
      log('a folder path was not taken, handing over the files one by one:', error.message)
      await setInput('#file-input', filesUnder(CHOSEN))
      await waitFor('a list', async () => (await titles()).length)
      return `files one by one (no folder structure): ${(await titles()).length} listed`
    }
  })
}

function finderItem(name) {
  const row = helper('ax', 'Finder').find(
    (r) => r.w > 0 && ([r.AXFilename, r.AXTitle, r.AXValue, r.AXDescription].some((text) => text === name || text === name.replace(/\.md$/, '')) || r.AXURL?.replace(/\/$/, '').endsWith(`/drag/${name}`))
  )
  if (!row) return null
  return { x: row.x + row.w / 2, y: row.y + row.h / 2, row }
}

const watchDrops = () => inGuest(`window.__drops = []; if (!window.__watching) { window.__watching = true;
  for (const type of ["dragenter", "drop"]) addEventListener(type, (e) => window.__drops.push({ type, types: [...e.dataTransfer.types],
    files: e.dataTransfer.files.length }), true) }`)
const drops = () => inGuest('JSON.stringify([...new Map((window.__drops ?? []).map((d) => [d.type, d])).values()])')

async function dragIn() {
  const want = await expected(filesUnder(DRAG), DRAG)
  const dropPoint = () => inGuest('({ x: window.innerWidth / 2, y: Math.min(window.innerHeight / 2, 400) })')
  const passed = await attempt('2 drag in', 'real', 'two files and a folder dragged from the Finder arrive in the panel and are read', async () => {
    for (let i = 0; i < 3 && (await exists(guest, '#back')); i++) await protocolClick(guest, query('#back'))
    await closeNotices()
    const to = await screenPoint(guest, await dropPoint())
    await watchDrops()
    osa(`tell application "Finder"
      activate
      close every window
      open (POSIX file ${JSON.stringify(DRAG)} as alias)
      delay 1
      set current view of front Finder window to icon view
      set arrangement of icon view options of front Finder window to arranged by name
      set bounds of front Finder window to {0, 60, 480, 440}
    end tell`)
    await wait(1500)
    typeText('a', 'command')
    await wait(500)
    shot('finder-selected')
    const from = await waitFor('the file in the Finder window', () => finderItem(DRAGGED[0]), 10_000)
    log('drag from', from, 'to', to)
    if (to.x < 480) throw new Error(`the drop point ${JSON.stringify(to)} is under the Finder window`)
    helper('drag', from.x, from.y, to.x, to.y)
    await wait(1500)
    shot('after-drop')
    try {
      return await listIs(want)
    } catch (error) {
      throw new Error(`${error.message}; the panel saw ${await drops()}`)
    } finally {
      front('Orca')
    }
  })
  if (passed) return
  await attempt('2 drag in', 'second way', 'the panel\'s drop handling in real Orca, folder included; NOT that macOS and Orca deliver a Finder drag to it', async () => {
    ifPossible(() => front('Orca'))
    await watchDrops()
    const at = await dropPoint()
    const data = { items: [], files: DRAGGED.map((name) => join(DRAG, name)), dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) await guest.send('Input.dispatchDragEvent', { type, ...at, data })
    try {
      return await listIs(want)
    } catch (error) {
      throw new Error(`${error.message}; the panel saw ${await drops()}`)
    }
  })
}

async function switchTab() {
  await attempt('3 switch tab and back', 'real', 'list and edited draft survive a visit to another sidebar tab', async () => {
    for (let i = 0; i < 3 && (await exists(guest, '#back')); i++) await protocolClick(guest, query('#back'))
    await ensureList()
    const before = await titles()
    await openDraft()
    ifPossible(() => front('Orca'))
    await realClick(guest, query('#draft-text')).catch((error) => log('click into the draft:', error.message))
    await inGuest('(() => { const a = document.querySelector("#draft-text"); a.focus(); a.setSelectionRange(a.value.length, a.value.length) })()')
    typeText(MARK)
    await waitFor('the typed words', async () => (await draftValue()).includes(MARK), 5000)
    const edited = await draftValue()
    await inGuest('window.__alive = true')
    const panelId = guest.target.id
    shot('before-switch')

    const items = await main.evaluate('[...document.querySelectorAll("[data-activity-item-id]")].map((e) => e.dataset.activityItemId + " " + (e.getAttribute("aria-label") ?? ""))')
    log('sidebar tabs', items)
    const surface = '[data-plugin-panel-surface]'
    const away = await click(main, query('[data-activity-item-id="explorer"]'), async () => !(await exists(main, surface)), 'show the explorer tab', { onlyReal: true })
    await wait(2000)
    shot('other-tab')
    const back = await click(main, query(`[data-activity-plugin-key="${pluginKey}"]`), () => exists(main, surface), 'show the plugin tab', { onlyReal: true })
    await wait(1500)
    await attachGuest()
    if (guest.target.id !== panelId || !(await inGuest('window.__alive === true'))) throw new Error('the panel was loaded again')
    if ((await draftValue()) !== edited) throw new Error(`the draft changed: ${JSON.stringify(await draftValue())}`)
    shot('after-switch')
    await protocolClick(guest, query('#back'))
    await protocolClick(guest, query('#back'))
    if (!sameList(await titles(), before)) throw new Error(`the list changed: ${JSON.stringify(await titles())}`)
    await openDraft()
    if ((await draftValue()) !== edited) throw new Error('the edit was lost on the way back from the list')
    return `typed on the keyboard; away by ${away}, back by ${back}; same page, same ${before.length} meetings, same draft of ${edited.length} characters`
  })
}

async function copyAndPaste() {
  let draft = ''
  const difference = (got) => {
    if (got === draft) return null
    let at = 0
    while (at < draft.length && got[at] === draft[at]) at++
    return `differs at ${at}: ${got.length} characters for ${draft.length}; ${JSON.stringify(got.slice(at, at + 60))}`
  }
  const copy = async (press) => {
    await openDraft()
    draft = await draftValue()
    sh('pbcopy', [], { input: 'nothing was copied' })
    const how = await press(() => sh('pbpaste', [], { quiet: true }).stdout !== 'nothing was copied')
    const got = sh('pbpaste', [], { quiet: true }).stdout
    writeFileSync(join(OUT, 'clipboard.txt'), got)
    writeFileSync(join(OUT, 'draft.txt'), draft)
    if (difference(got)) throw new Error(difference(got))
    return `${how}; ${got.length} characters, identical; the panel says: ${await inGuest('document.querySelector("#copied").textContent')}`
  }
  const copied = await attempt('4 copy', 'real', 'a real click on Copy puts the whole draft on the macOS clipboard', () =>
    copy((done) => click(guest, query('#copy'), done, 'copy the draft', { onlyReal: true })))
  if (!copied) {
    await attempt('4 copy', 'second way', "the panel's copy code works in real Orca; NOT that a person's click reaches the button", () =>
      copy(async (done) => {
        await protocolClick(guest, query('#copy'))
        await waitFor('the draft on the clipboard', done, 8000)
        return 'protocol click'
      }))
  }

  await attempt('4 paste', 'into TextEdit', 'what was copied pastes unchanged into another app', async () => {
    const file = join(WORK, 'pasted-textedit.txt')
    writeFileSync(file, '')
    sh('open', ['-a', 'TextEdit', file])
    await wait(3000)
    front('TextEdit')
    typeText('v', 'command')
    await wait(1500)
    shot('textedit-pasted')
    typeText('s', 'command')
    await wait(1500)
    const got = readFileSync(file, 'utf8')
    sh('killall', ['TextEdit'])
    if (difference(got)) throw new Error(difference(got))
    return `${got.length} characters, identical`
  })

  await attempt('4 paste', "into a terminal in Orca", 'the draft can be handed to what runs in an Orca terminal', async () => {
    const file = join(WORK, 'pasted-terminal.txt')
    log('longest line in bytes', Math.max(...draft.split('\n').map((line) => Buffer.byteLength(line))))
    front('Orca')
    const screen = '[...document.querySelectorAll(".xterm-screen")].find((e) => e.getBoundingClientRect().width > 0)'
    if (!(await main.evaluate(`Boolean(${screen})`))) {
      typeText('t', 'command')
      await waitFor('a terminal', () => main.evaluate(`Boolean(${screen})`), 20_000)
      await wait(4000)
    }
    await closeNotices()
    front('Orca')
    await realClick(main, screen)
    await wait(500)
    typeText(`cat > ${file}`)
    keyCode(KEY.return)
    await wait(1500)
    typeText('v', 'command')
    await wait(2000)
    shot('terminal-pasted')
    keyCode(KEY.return)
    await wait(500)
    typeText('d', 'control')
    await wait(1500)
    const got = readFileSync(file, 'utf8')
    if (got.replace(/\n+$/, '') !== draft.replace(/\n+$/, '')) throw new Error(difference(got) ?? 'line ends differ')
    return `${got.length} characters, identical apart from the final line end`
  })
}

async function afterwards() {
  await attempt('extra', 'Orca\'s own picture of the panel', 'a second picture, drawn by Orca', async () => {
    const taken = orca('plugin', 'shot', pluginKey, '--out', join(SHOTS, 'orca-plugin-shot.png'))
    if (taken.code !== 0) throw new Error(taken.text)
  })
  const logs = orca('plugin', 'logs', pluginKey ?? 'none.deban-meeting')
  writeFileSync(join(OUT, 'plugin-logs.json'), logs.text)
  await attempt('extra', 'remove as the README says', "the README's uninstall command works", async () => {
    const removed = orca('plugin', 'uninstall', 'debanhq.deban-meeting')
    if (removed.code !== 0) throw new Error(`installed key was ${pluginKey}: ${removed.text}`)
  })
}

// ---- The run ---------------------------------------------------------------

function end(code) {
  writeReport()
  try {
    if (orcaProcess) process.kill(-orcaProcess.pid)
  } catch (error) {
    log('Orca was already gone:', error.message)
  }
  process.exit(code)
}

setTimeout(() => {
  log('out of time')
  results.push({ step: 'run', way: '', outcome: 'FAILED', proves: '', detail: 'out of time after 14 minutes' })
  end(1)
}, 14 * 60_000)

log('files', { chosen: filesUnder(CHOSEN).length, drag: filesUnder(DRAG).length })
for (const part of [setUp, chooseFolder, dragIn, switchTab, copyAndPaste, afterwards]) {
  try {
    await part()
  } catch (error) {
    log(`${part.name} broke off:`, error.stack)
    results.push({ step: part.name, way: '', outcome: 'FAILED', proves: '', detail: error.message })
    await diagnose(part.name)
  }
}

// Green only when each of the four passed by its real way.
const four = ['1 choose folder', '2 drag in', '3 switch tab and back', '4 copy', '4 paste']
end(four.every((step) => results.some((r) => r.step === step && r.way !== 'second way' && r.outcome === 'passed')) ? 0 : 1)
