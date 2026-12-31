// One meeting at a time, as the panel and the status bar see it. Deban does the recording and asks
// the person before any of it; this asks, watches and passes the captions on. It logs nothing.
import { lstat, readFile } from 'node:fs/promises'
import { release, userInfo } from 'node:os'
import path from 'node:path'
import { connected, DebanError, exchange, PORT } from './client.mjs'
import { BUILD } from './build.mjs'
import { createInstaller } from './install.mjs'
import { findApp, genuine, MIN_VERSION, newEnough, openApp, showApp, unsupported } from './machine.mjs'
import { pairWith, prepareSecret } from './pairing.mjs'

const SECRET = 'deban-connection'
const ITEM = 'recording'
const SOUND = ['microphone', 'computer']
// The languages a meeting can be in, as Deban names them.
export const MEETING_LANGUAGES = ['ja', 'zh', 'en']
const tongueOf = (value) => (MEETING_LANGUAGES.includes(value) ? value : '')
// A command goes to the clipboard and from there into a terminal: one line of plain text or none.
const AGENTS = ['claude', 'codex', 'orca']
const oneLine = (value) => typeof value === 'string' && value.length > 0 && value.length <= 4000 && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)
// What Deban says of letting agents look up meetings, or null where it says nothing of it.
export const agentOf = (said) => {
  if (typeof said?.on !== 'boolean' || said.available !== true) return null
  const commands = said.on && AGENTS.every((name) => oneLine(said.commands?.[name]))
    ? Object.fromEntries(AGENTS.map((name) => [name, said.commands[name]]))
    : null
  return { on: said.on, problem: said.problem === 'move' ? 'move' : said.problem ? 'other' : '', ...(commands ? { commands } : {}) }
}
const MANIFEST = new URL('../../orca-plugin.json', import.meta.url)
// The program the plugin started: Deban's own launcher, with the plugin's word after it.
const STARTED_HERE = / --orca( |$)/
// Lines in one answer to the panel; a panel message holds far more, this keeps each one quick.
const PANEL_LINES = 200
// What Deban's copy without a window may say went wrong. Nothing else reaches the page.
const FAULTS = ['start', 'mic', 'computer', 'room', 'still', 'held', 'lines', 'lost', 'cut', 'ended', 'away']
const faultIn = (answer) => (FAULTS.includes(answer?.fault) ? answer.fault : undefined)
// What Deban says of the microphone, as the page knows it: a question still up is not yet an answer.
const microphoneIn = (said) =>
  said === 'asking' ? 'notAsked' : ['granted', 'denied', 'notAsked', 'unknown'].includes(said) ? said : undefined
// With Deban's own three minutes of nobody, about ten minutes after the last use.
export const REST_AFTER = 6.5 * 60_000
// How long a click that carried a yes waits for the recorder and its model to be ready. Timed here: a
// panel out of sight may have its timers slowed or stopped.
export const HOLD_FOR = 60_000
// While one of these lasts the plugin is at work, and the wait is counted from its end.
const AT_WORK = new Set(['checking', 'downloading', 'opening', 'pairing', 'loading', 'waiting', 'meeting', 'finishing'])
// Where the person's choice about saving the sound is kept, for the copy this plugin fetched.
// Under these the panel may be on its start page: nothing under way, or a meeting that is over.
const START_PAGE = new Set(['idle', 'ended', 'failed'])
const SOUND_CHOICE = 'sound'
// What Deban last said of the meeting's language: whether it takes one from here, and which one.
const TONGUE_KEPT = 'language'
const BUSY = new Set(['checking', 'downloading', 'opening', 'pairing', 'loading', 'models', 'startFailed', 'waiting', 'meeting', 'finishing'])

const WORDS = {
  en: { recording: '● Recording', stopped: '⚠ Recording stopped', unrecorded: '⚠ Not recording', paused: '❚❚ Paused', finishing: 'Finishing…', lost: `${BUILD.names.en} not reachable`, unstarted: '⚠ This recording didn’t start', unsure: '⚠ May be recording', quiet: '⚠ Not reachable for now' },
  zh: { recording: '● 录音中', stopped: '⚠ 录音已停', unrecorded: '⚠ 没有录音', paused: '❚❚ 已暂停', finishing: '收尾中…', lost: `连不上 ${BUILD.names.zh}`, unstarted: '⚠ 这次录音没开始', unsure: '⚠ 不确定在不在录音', quiet: '⚠ 暂时连不上' },
  'zh-Hant': { recording: '● 錄音中', stopped: '⚠ 錄音已停', unrecorded: '⚠ 沒有錄音', paused: '❚❚ 已暫停', finishing: '收尾中…', lost: `連不上 ${BUILD.names['zh-Hant']}`, unstarted: '⚠ 這次錄音沒開始', unsure: '⚠ 不確定在不在錄音', quiet: '⚠ 暫時連不上' },
  ja: { recording: '● 録音中', stopped: '⚠ 録音停止', unrecorded: '⚠ 録音なし', paused: '❚❚ 一時停止', finishing: '仕上げ中…', lost: `${BUILD.names.ja} に接続できません`.replace('テスト に', 'テストに'), unstarted: '⚠ 今回の録音は開始できませんでした', unsure: '⚠ 録音中か不明', quiet: '⚠ 一時的に接続不可' }
}

// A start Deban was asked for and has not said the outcome of, written down so that the plugin
// started again still knows of it.
const ASKING = 'asking'

// A meeting is looked at once a second, and each look is given this long. Two looks in a row with no
// answer, this long after the last one that had one, and nothing goes on saying it records: within
// about ten seconds of a Deban that is stuck or gone, and never for one slow answer.
export const LOOK_TIMEOUT = 3500
export const QUIET_AFTER = 6000

export const clock = (seconds) => {
  const two = (n) => String(Math.floor(n)).padStart(2, '0')
  const whole = Math.max(0, Math.floor(seconds))
  return `${whole >= 3600 ? `${Math.floor(whole / 3600)}:` : ''}${two((whole % 3600) / 60)}:${two(whole % 60)}`
}

const list = (value) => (Array.isArray(value) ? value : [])

// There is still a recording to come: held in memory until there is room on the disk, or stopped
// during the meeting with what came before not there yet. Deban says so once it is written.
const stillToWrite = (meeting) =>
  meeting.recordingHeld || (meeting.recordingStoppedAt !== null && (meeting.recordingSaved === null || meeting.recordingSaved === 'none'))

/** `system` holds everything that touches the computer, so tests can stand in for it. */
export function createSession(host, system = {}) {
  const {
    port = PORT,
    machine = () => unsupported(),
    find = () => findApp(),
    open = (appPath, pairName) => openApp(appPath, undefined, pairName),
    show = (appPath) => showApp(appPath),
    isDeban = () => genuine(port),
    prepare = () => prepareSecret(),
    pair = (prepared, show, locale) => pairWith(prepared, { port, show, sleep, locale }),
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    tick = 1000,
    // Deban takes a plugin that says nothing for minutes to be gone.
    beatEvery = 30000,
    restAfter = REST_AFTER,
    holdFor = HOLD_FOR,
    lookTimeout = LOOK_TIMEOUT,
    quietAfter = QUIET_AFTER,
    installer = createInstaller(),
    meetings = null,
    // Whether an AI service was ever set up in this Deban: whether its file is there. Not read.
    aiSet = () => lstat(path.join(userInfo().homedir, ...BUILD.models.slice(0, -1), 'ai-connection.json')).then(() => true, () => false),
    kill = (pid, signal) => process.kill(pid, signal),
    quitAnywhere = BUILD.quitAnywhere,
    downloadPage = BUILD.downloadPage
  } = system

  let view = { phase: 'idle' }
  let lines = []
  // Raised whenever the lines are replaced, so the panel starts over.
  let revision = 0
  let language = 'en'
  let call = null
  let watching = 0
  let seconds = 0
  let run = 0
  // Whether there is a downloaded Deban to clear, as last looked.
  let downloaded = false
  let downloading = null
  let beating = null
  let silentLast = false
  let pausesTold = '[]'
  // What the panel was last told of the ended meeting being watched.
  let told = null
  // Whether the Deban in use is the copy this plugin downloaded, the only one it may quit, and
  // whether that one says it can be: it was started for the plugin and nobody has opened it.
  let ours = false
  let quittable = false
  // For the panel. Whether the Deban in use is the copy this plugin downloaded, which shows no window;
  // whether a key is kept; where consent is given ('panel', or 'window' for a Deban from before; null
  // while not known); and whether Deban has an AI service that was never agreed to.
  let own = false
  let keyKept = false
  let answerIn = null
  let aiPending = false
  // What the Deban that shows no window says went wrong, one of FAULTS.
  let fault
  // Why it could not start, as its last status said: for the page, where no start was pressed.
  let startProblem
  // Whether Deban may use the microphone, as it last said.
  let microphone
  // For the details of a problem: numbers and words of ours, nothing of a meeting.
  let appVersion = ''
  // When the settings of the computer's sound were last opened from the panel, when Deban was last
  // made to look again since, and whether such a look is out.
  let settingsAt = 0
  let lookedAt = 0
  let relooking = false
  // The app's file name, which is what the system's boxes and settings call it.
  let appName = ''
  let lastStatus = 0
  // A meeting still going in Deban that the page is not looking at.
  let leftover = null
  let quitting = false
  // Raised to end the looking-out for a Deban that was asked to quit.
  let leaving = 0
  // A Deban that could not load its model was asked to quit: the next start waits for it to be gone.
  let reloading = false
  // The person asked for a download that named the speech model too.
  let wantModels = false
  // The earlier meeting being looked at again, so that "try again" goes back to it and to no new one.
  let reopening = null
  // When the panel was last used, as it says and as every click does, or when work last went on; and
  // whether Deban was left alone since, so that it may have gone.
  let usedAt = now()
  let letGo = false
  // The click that carried a yes, until its meeting is there: when it was made, by which load of the
  // panel, and whether Deban has been asked. `unstarted` once a yes was not used, until the next
  // click. `pending` is a request Deban has not answered for, `unsure` once no answer can be had, so
  // that nobody can say whether it records. `warned` is which of the two the status bar says.
  let hold = null
  let unstarted = false
  let pending = null
  let unsure = false
  let warned = ''
  const loads = new Set()
  // A yes for an older Deban, which asks in its own window; the run a `begin` is under; and how many
  // things that take Deban or its files away are going on.
  let wanted = false
  let beginRun = 0
  let undoing = 0
  const stillHeld = () => hold !== null && now() - hold.at <= holdFor
  const forgetClick = () => {
    clearTimeout(hold?.timer)
    hold = null
  }
  const holdFrom = (load) => {
    forgetClick()
    hold = { at: now(), load, timer: setTimeout(() => drop(), holdFor) }
    hold.timer.unref?.()
  }
  const warn = (which) => {
    warned = which
    void status(WORDS[language][which], 'warning')
  }
  const unwarn = (which) => {
    if (warned !== which) return
    warned = ''
    void status('', 'neutral', false)
  }
  const clearUnstarted = () => {
    unstarted = false
    unwarn('unstarted')
  }
  /** Nothing was started by a yes: said on the page and in the status bar. */
  function notStarted() {
    // With an earlier request still unanswered it cannot be said that nothing records.
    if (unsure) return
    unstarted = true
    warn('unstarted')
  }
  const asking = (value) => {
    pending = value
    return host.call('storage.set', { key: ASKING, value }).catch(() => {})
  }
  function markUnsure() {
    unsure = true
    unstarted = false
    warn('unsure')
  }
  /** What became of the request is known again. */
  function settled() {
    unsure = false
    unwarn('unsure')
    void asking(null)
  }
  // Whether the page the yes was pressed on said the sound is saved, or nothing of it (undefined).
  let keeping
  // The meeting language picked on that page ('' for none), and the one Deban last said it remembers,
  // or the one the running meeting was begun in. Deban is told only as a meeting is begun.
  let picked = ''
  let spokenIn = ''
  // The one a start under way was sent with, kept once that meeting is there.
  let sentTongue = ''
  // As last heard, kept in the plugin's storage: what the start page shows while Deban cannot be asked,
  // as after Orca was started again and the recorder had gone by itself.
  let tongueKept
  let tongueRead = null
  // The switch for agents, as Deban last said it, with the commands once it has given them.
  let agent = null
  /** A yes pressed while something is under way: it goes with that, or is said to have started nothing. */
  function join(load, saves, tongue) {
    // A meeting is there, or Deban has been asked for one: that is what the page shows.
    if (view.phase === 'meeting' || view.phase === 'waiting' || hold?.sent) return
    // One start at a time: a yes from another panel, or with the switch the other way, changes nothing
    // of the one under way. The meeting's page says what that one was begun with. The same yes pressed
    // again only counts the minute anew.
    if (hold && (saves !== keeping || tongue !== picked || (load && hold.load && load !== hold.load))) return
    if (beginRun === run && ['checking', 'opening', 'pairing', 'loading'].includes(view.phase)) {
      keeping = saves
      picked = tongue
      wanted = true
      clearUnstarted()
      return holdFrom(load)
    }
    notStarted()
  }
  /** What takes Deban or its files away: no yes is held across it, and none is taken during it. */
  async function takingDown(step) {
    drop(true)
    // Asked and not answered, and about to be taken down: in doubt until that says otherwise.
    if (pending && !unsure) {
      forgetClick()
      markUnsure()
    }
    undoing += 1
    try {
      return await step()
    } finally {
      undoing -= 1
    }
  }
  /** The yes is not used. The page says so, and the status bar too unless it was the person's doing. */
  function drop(byPerson = false) {
    // Once Deban has been asked, only its answer says what became of the yes.
    if (!hold || hold.sent) return
    forgetClick()
    if (view.phase === 'loading') delete view.held
    if (byPerson) return void (unstarted = true)
    notStarted()
  }
  // With nobody there, and a Deban this plugin may let go of, nothing is said to it and it leaves by
  // its own rule: three minutes with nobody, and not while it records, finishes or still holds
  // something to be written.
  const resting = () => ours && quittable && now() - usedAt >= restAfter
  function here() {
    const was = resting()
    usedAt = now()
    // Back: what Deban says now is looked at at once.
    if (was) beat().catch(() => {})
  }
  // What this Deban takes beyond the first interface, whether its next meeting saves its sound, and
  // the language it was last told.
  let takes = new Set()
  let savesAudio
  let spoke = ''
  // Whether Deban answered when last asked. Which Deban there is, as far as anybody looked: 'own'
  // (the fetched copy), 'theirs' (an app the person installed) or 'none'. And the choice about saving
  // the sound kept for the fetched copy: `unsent` where it was made while Deban could not be told.
  let answering = false
  let deban
  let choice
  let choiceRead = null
  const readChoice = () =>
    (choiceRead ??= host.call('storage.get', { key: SOUND_CHOICE }).then(({ value }) => {
      choice ??= { on: value?.on === true, ...(value?.unsent === true ? { unsent: true } : {}) }
    }).catch(() => {
      choiceRead = null
    }))
  const remember = (next) => {
    choice = next
    void host.call('storage.set', { key: SOUND_CHOICE, value: next }).catch(() => {})
  }
  const readTongue = () =>
    (tongueRead ??= host.call('storage.get', { key: TONGUE_KEPT }).then(({ value }) => {
      if (typeof value?.takes === 'boolean') tongueKept ??= { takes: value.takes, language: tongueOf(value.language) }
    }).catch(() => {
      tongueRead = null
    }))
  const noteTongue = (supported, language) => {
    if (tongueKept && tongueKept.takes === supported && tongueKept.language === language) return
    tongueKept = { takes: supported, language }
    void host.call('storage.set', { key: TONGUE_KEPT, value: tongueKept }).catch(() => {})
  }
  // What the page shows of it, and so what a yes pressed on it goes with: what Deban says now, or,
  // while it cannot be asked, what it last said. Nothing where there is no Deban or it was never heard.
  const tongueShown = () => {
    const now_ = answering && keyKept ? { takes: takes.has('meeting_language'), language: spokenIn } : deban === 'none' ? undefined : tongueKept
    if (!now_) return {}
    return now_.takes ? { meetingLanguage: now_.language } : { languageInDeban: true }
  }
  // A choice made and not yet told to Deban is kept over what Deban says.
  const noteSaving = () => {
    if (deban !== 'own' || typeof savesAudio !== 'boolean') return
    void readChoice().then(() => {
      if (!hold && choice && !choice.unsent && choice.on !== savesAudio) remember({ on: savesAudio })
    })
  }
  const fallenSilent = () => {
    answering = false
    savesAudio = undefined
  }
  // What the start page shows: true or false for its switch, or nothing where only Deban knows and it
  // cannot be said here. It never says that only the text is kept unless that is what will happen.
  const savingShown = () => {
    // While a yes is under way, what was on the page when it was given.
    if (hold && typeof keeping === 'boolean') return keeping
    if (answering) {
      if (!takes.has('saved_audio')) return undefined
      return deban === 'own' && choice?.unsent ? choice.on : savesAudio
    }
    return deban === 'own' || deban === 'none' ? choice?.on : undefined
  }
  const heard = (status) => {
    answering = true
    takes = new Set(list(status?.features))
    savesAudio = takes.has('saved_audio') && typeof status.saves_audio === 'boolean' ? status.saves_audio : undefined
    noteSaving()
    answerIn = list(status?.features).includes('consent') ? 'panel' : 'window'
    aiPending = status?.ai_pending === true
    fault = faultIn(status)
    startProblem = status?.start_failed === true ? whyNot(status) : undefined
    microphone = microphoneIn(status?.microphone) ?? microphone
    spokenIn = tongueOf(status?.meeting_language)
    noteTongue(takes.has('meeting_language'), spokenIn)
    const said = takes.has('agent_access') ? agentOf(status?.agent_access) : null
    // A status need not carry the commands: those given before stay while the switch stays on.
    agent = said && said.on && !said.commands && agent?.commands ? { ...said, commands: agent.commands } : said
    quittable = status?.quittable === true
    // Somebody opened Deban meanwhile: it stays.
    if (!quittable) quitting = false
  }
  const using = (app) => {
    ours = Boolean(app) && (quitAnywhere || app.path === installer.path)
    own = Boolean(app) && app.path === installer.path
    deban = !app ? 'none' : own ? 'own' : 'theirs'
    appVersion = app?.version ?? appVersion
    if (app?.path) appName = app.path.split('/').pop().replace(/\.app$/i, '')
    quitting = false
  }
  // The copy this plugin downloaded speaks the panel's language: names, the menu bar, its window. A
  // Deban the person installed keeps the language they chose in it.
  // Deban takes the panel's language as zh, ja or en, and Traditional Chinese only where it says so:
  // otherwise its names and windows are in Simplified.
  const forDeban = () => (language !== 'zh-Hant' || takes.has('locale_zh_hant') ? language : 'zh')
  const inLanguage = () => {
    if (!own || !call || !takes.has('locale') || spoke === forDeban()) return
    const asked = (spoke = forDeban())
    call('POST', '/v1/locale', { locale: asked }).catch(() => {
      if (spoke === asked) spoke = ''
    })
  }
  const lookAtDownload = async () => {
    downloaded = await installer.present().catch(() => false)
  }

  const atWork = () => {
    const { permissions, models } = view.setup ?? {}
    return AT_WORK.has(view.phase) || Boolean(view.meeting?.linesUnsaved) || permissions?.computer === 'asking'
      || permissions?.microphone === 'asking' || ['downloading', 'loading'].includes(models?.state)
  }
  const set = (phase, more = {}) => {
    const worked = atWork()
    view = { phase, ...more }
    if (worked || atWork()) usedAt = now()
  }
  const stale = (mine) => mine !== run

  async function status(text, tone, visible = true) {
    // While it says that nothing records, or that nobody knows, nothing else takes its place or puts
    // it away.
    if (warned && text !== WORDS[language][warned]) return
    try {
      await host.call('statusBar.update', visible ? { id: ITEM, text, tone, visible } : { id: ITEM, visible })
    } catch {
      // The browser client has no status bar.
    }
  }

  const listening = system.listening ?? (async () => {
    try {
      return (await exchange(port, 'GET', '/v1/hello')).status === 200
    } catch {
      return false
    }
  })

  async function remembered() {
    const { value } = await host.call('secrets.get', { key: SECRET })
    let found = null
    try {
      const { id, key } = JSON.parse(value)
      if (/^[0-9a-f]{32}$/.test(id) && /^[0-9a-f]{64}$/.test(key)) found = { id, key }
    } catch {
      // Nothing kept, or not what is kept here.
    }
    keyKept = found !== null
    return found
  }
  const forget = () => {
    keyKept = false
    // What was known over that connection is no longer shown.
    takes = new Set()
    fallenSilent()
    pastRead = null
    return host.call('secrets.delete', { key: SECRET }).catch(() => {})
  }
  const callerFor = ({ id, key }) => connected({ port, id, key: Buffer.from(key, 'hex'), now })

  /** Waits for the port; false when the run has been given up meanwhile. */
  async function portOpen(mine) {
    for (let waited = 0; !(await listening()); waited++) {
      if (waited >= 60) {
        // Deban waits for an earlier run to finish writing a recording, and says so itself.
        if (!(await installer.waiting?.())) throw new DebanError('noAnswer')
        fault = 'held'
        throw new DebanError('held')
      }
      await sleep(500)
      if (stale(mine)) return false
    }
    return true
  }

  /** A working connection, pairing if there is none or Deban has revoked it. */
  async function connect(mine, prepared, asking = (code) => !stale(mine) && set('pairing', { code })) {
    const saved = await remembered()
    if (saved) {
      const known = callerFor(saved)
      try {
        const answer = await known('GET', '/v1/status')
        await prepared?.discard()
        return { known, answer }
      } catch (error) {
        if (error.code !== 'not_authorised') throw error
        await forget()
      }
    }
    asking('')
    const connection = await pair(prepared ?? (await prepare()), asking, own ? forDeban() : undefined)
    // Refused where the computer has no key store: nothing is kept in plain text.
    await host.call('secrets.set', { key: SECRET, value: JSON.stringify(connection) })
    keyKept = true
    const fresh = callerFor(connection)
    return { known: fresh, answer: await fresh('GET', '/v1/status') }
  }

  async function begin(mine, again) {
    beginRun = mine
    set('checking')
    const why = machine()
    if (why) return set('unsupported', { why })
    await lookAtDownload()
    const app = await find()
    using(app)
    if (!app) return set('noApp', { least: MIN_VERSION, offer: installer.offer() })
    // Another copy is never fetched beside the person's own: that one is theirs to update.
    if (!newEnough(app.version)) {
      return set('oldApp', { version: app.version, least: MIN_VERSION, offer: app.path === installer.path ? installer.offer() : null })
    }
    if (reloading) {
      // Still on its way out, it would only say again that it could not load the model.
      set('opening')
      for (let waited = 0; waited < 60 && (await listening()); waited++) {
        await sleep(500)
        if (stale(mine)) return
      }
      reloading = false
    }
    let prepared = null
    try {
      if (!(await listening())) {
        set('opening')
        // Before Deban is started: an app already running opens its port only for a fresh file.
        prepared = await prepare()
        // Named to the copy this plugin downloaded, while the plugin has no key: that copy, if
        // nothing was ever connected to it, takes this file without asking. Deban decides.
        await open(app.path, app.path === installer.path && !(await remembered()) ? prepared.name : undefined)
        if (!(await portOpen(mine))) return
      } else if (again && !(await isDeban())) {
        // Pressed again with somebody else on the port: told once more that the plugin wants
        // it, Deban takes it again when that one has gone.
        prepared = await prepare()
        await open(app.path)
        await sleep(2 * tick)
        if (stale(mine)) return
      }
      // Before anything is said to it.
      if (!(await isDeban())) return set('untrusted')
      let { known, answer } = await connect(mine, prepared)
      if (stale(mine)) return
      call = known
      heard(answer)
      // Said after every connecting: Deban may have been started again since.
      spoke = ''
      inLanguage()
      if (unsure) {
        const left = await whatBecame(answer)
        if (stale(mine)) return
        if (left.meeting) {
          settled()
          return watch(mine, left.meeting)
        }
        // Still being started: waited for, and never asked a second time.
        if (left.request) return waitFor(mine, left.request)
        // With a yes, Deban is asked again: it refuses a second meeting while one records or starts.
        if (hold === null) {
          if (left.unknown) return set('idle')
          settled()
          notStarted()
        }
      }
      if (answer.meeting) return watch(mine, answer.meeting)
      // An older Deban asks in its own window: the yes is given there.
      if (answerIn === 'window') forgetClick()
      if (answerIn === 'panel' && list(answer.features).includes('setup')) return await setUp(mine, answer)
      while (!answer.ready) {
        if (answer.start_failed === true || ['waiting', 'downloading', 'failed'].includes(answer.models?.state)) drop()
        // Nobody there, and nothing coming by itself: left until a click.
        if (resting() && !wantModels && (answer.start_failed === true || ['waiting', 'failed'].includes(answer.models?.state))) return set('idle')
        // Deban could not start: its own window says why. Not a model to be fetched again.
        if (answer.start_failed === true) set('startFailed', whyNot(answer))
        else await prepareModels(answer.models)
        await sleep(2 * tick)
        if (stale(mine)) return
        answer = await call('GET', '/v1/status')
        if (stale(mine)) return
        heard(answer)
      }
      // A meeting is asked for only with the person's "consent obtained — start". Where that is given
      // in the panel, it is not used past the limit, or once something else had to be done first.
      if (answerIn === 'panel' ? !stillHeld() : !wanted) {
        drop()
        return set('idle')
      }
      await ask(mine)
    } finally {
      await prepared?.discard()
    }
  }

  /**
   * Deban started for the plugin does not fetch its speech model by itself: the person's click does,
   * the one that named it. Where they have made none yet, one is offered.
   */
  async function prepareModels(models) {
    const state = models?.state
    // The files are all there and will not load: fetching them again changes nothing.
    const broken = state === 'failed' && models.reason === 'load'
    if (wantModels && !broken && (state === 'waiting' || state === 'failed')) {
      wantModels = false
      await call('POST', '/v1/models/download', {})
      return set('loading')
    }
    if (state === 'waiting' || state === 'failed') {
      const problem = broken ? 'model_load' : state === 'failed' ? 'model_download' : undefined
      return set('models', { why: broken ? 'load' : state, bytes: models.total || BUILD.modelBytes, ...(problem ? { problem } : {}) })
    }
    set('loading', state === 'downloading' ? { done: models.done, total: models.total } : {})
  }

  /**
   * What a first meeting needs, from a Deban that can say it: whether sound may be recorded, the
   * speech model, and what others call the person. The page shows it while anything is left; the
   * meeting is then asked for by a click made on that page, never by one made before.
   */
  async function setUp(mine, status) {
    let shown = false
    for (let looked = 0; ; looked++) {
      const known = await call('GET', '/v1/setup')
      if (stale(mine)) return
      let { permissions } = known
      microphone = microphoneIn(permissions.microphone) ?? microphone
      // While Deban looks again it is still shown as not allowed, and no box is written of.
      if (permissions.computer !== 'asking') relooking = false
      else if (relooking) permissions = { ...permissions, computer: 'denied' }
      // macOS does not tell Deban that the computer's sound has been allowed: it finds out by
      // trying. So it is made to try, now and then, for some minutes after the settings were opened.
      if (permissions.computer === 'denied' && !relooking && settingsAt && now() - settingsAt < 300_000 && now() - lookedAt >= 5_000) {
        lookedAt = now()
        relooking = true
        await call('POST', '/v1/setup/permission', { which: 'computer' }).catch(() => (relooking = false))
      }
      // The Mac app says whether the microphone may be used within moments of Deban's start.
      if (permissions.microphone === 'unknown' && !shown && looked < 3) {
        await sleep(tick)
        continue
      }
      const model = status.ready ? 'ready' : status.models?.state ?? 'loading'
      if (wantModels && (model === 'waiting' || (model === 'failed' && status.models.reason !== 'load'))) {
        wantModels = false
        await call('POST', '/v1/models/download', {})
      }
      // The microphone may be left for later: the meeting then says it was not recorded. The
      // computer's sound has to have been asked about.
      const ready = status.ready === true && permissions.microphone !== 'unknown'
        && !['notAsked', 'asking', 'denied'].includes(permissions.computer)
      // A yes counts only soon after its click.
      if (ready && !shown) {
        if (stillHeld()) return ask(mine)
        drop()
        return set('idle')
      }
      // A yes just given, and nothing for the person to do but wait while the model is read into
      // memory, as after a Deban that had gone: that yes still holds, and no second click is asked,
      // whether or not the panel is in sight. Past a minute, after back or cancel, or with anything
      // else to wait for, it is clicked again.
      const onlyLoading = !ready && model === 'loading' && status.start_failed !== true
        && permissions.microphone !== 'unknown' && !['notAsked', 'asking'].includes(permissions.computer)
      if (!shown && onlyLoading && stillHeld()) {
        set('loading', { held: true })
        await sleep(tick)
        if (stale(mine)) return
        status = await call('GET', '/v1/status')
        if (stale(mine)) return
        heard(status)
        if (status.meeting) return watch(mine, status.meeting)
        continue
      }
      drop()
      // Nobody there, nothing being asked of the person and nothing being fetched: left until a click.
      const asking = permissions.computer === 'asking' || permissions.microphone === 'asking'
      if (shown && resting() && !asking && !['downloading', 'loading'].includes(model)) return set('idle')
      shown = true
      if (status.start_failed === true) set('startFailed', whyNot(status))
      else {
        const { done, total, reason } = status.models ?? {}
        set('setup', { setup: { ready, permissions, models: { state: model, done, total, ...(reason ? { reason } : {}) } } })
      }
      await sleep(tick)
      if (stale(mine)) return
      status = await call('GET', '/v1/status')
      if (stale(mine)) return
      heard(status)
      if (status.meeting) return watch(mine, status.meeting)
    }
  }

  /** The page's clicks about setting up, as Deban takes them; what is not one of them is refused. */
  function setting(action, input) {
    if (!SOUND.includes(input?.which)) throw new DebanError('badInput')
    return [`/v1/setup/${action}`, { which: input.which }]
  }

  // Why Deban could not start, in its word for it.
  const whyNot = (status) => ({
    problem: typeof status.problem === 'string' ? status.problem : 'unknown',
    ...(Number.isFinite(status.need_bytes) ? { needBytes: status.need_bytes } : {})
  })

  /** What Deban says now over the connection there is, or null where it cannot be asked. */
  async function ownStatus() {
    const saved = await remembered()
    if (!saved || !(await listening()) || !(await isDeban())) {
      fallenSilent()
      return null
    }
    try {
      const known = callerFor(saved)
      const status = await known('GET', '/v1/status')
      call = known
      heard(status)
      return status
    } catch {
      fallenSilent()
      return null
    }
  }
  // Which Deban there is, and the choice kept, without opening or saying anything.
  async function lookAround() {
    await readChoice()
    await readTongue()
    if (BUSY.has(view.phase)) return
    const app = await find().catch(() => null)
    if (BUSY.has(view.phase)) return
    own = Boolean(app) && app.path === installer.path
    deban = !app ? 'none' : own ? 'own' : 'theirs'
    appVersion = app?.version ?? appVersion
  }
  // What quitting now would cut short or lose.
  const holds = (status) => status.holding ?? (status.meeting ? 'recording' : null)

  async function gone(halfSeconds) {
    for (let waited = 0; await installer.running(); waited++) {
      if (waited >= halfSeconds) return false
      await sleep(500)
    }
    return true
  }

  /** Asks the downloaded copy to quit, which saves what it has first, and waits for it to be gone. */
  async function quitOwn() {
    await call('POST', '/v1/quit', {})
    if (!(await gone(120))) throw new DebanError('running')
    call = null
  }

  /**
   * What may be ended of a downloaded copy that answers nothing: the launcher this plugin started,
   * where the person has not opened it since.
   */
  async function endable() {
    const running = await installer.processes()
    const opened = await installer.openedByPerson()
    if (running.some((each) => each.pid === opened)) throw new DebanError('app_open')
    // Ending it would lose what it holds in memory alone: not even asked to.
    if ((await installer.unwritten()) === 'memory') throw new DebanError('unsaved')
    const launchers = running.filter((each) => STARTED_HERE.test(each.command))
    // No launcher left, and something still not written: its service is at it.
    if (!launchers.length) throw new DebanError((await installer.unwritten()) ? 'unsaved' : 'app_open')
    return launchers
  }

  /**
   * The launcher is asked to end, and its service then saves and follows; only what is still there
   * after that is made to, and nothing while a recording is being written or held in memory.
   */
  async function endOwn(launchers) {
    const send = (pid, signal) => {
      try {
        kill(pid, signal)
      } catch {
        // Gone meanwhile.
      }
    }
    for (const { pid } of launchers) send(pid, 'SIGTERM')
    if (await gone(60)) return
    if (await installer.unwritten()) throw new DebanError('unsaved')
    for (const { pid } of await installer.processes()) send(pid, 'SIGKILL')
    if (!(await gone(20))) throw new DebanError('running')
  }

  /**
   * "Restart the recording program", on a click, for the downloaded copy alone. One that answers is
   * asked to quit; while it records that takes a yes, and without one the meeting is only looked at
   * again. One that answers nothing is ended only with a yes where it may be recording.
   */
  async function restart(input) {
    const app = await find()
    if (!app || app.path !== installer.path) throw new DebanError('app_open')
    using(app)
    const status = await ownStatus()
    if (status) {
      if (status.quittable !== true) throw new DebanError('app_open')
      const holding = holds(status)
      // Not written yet, and only in memory: restarting would lose it, yes or no.
      if (holding === 'unsaved') throw new DebanError('unsaved')
      if (holding && input?.confirmed !== true) {
        if (status.meeting && view.phase !== 'meeting') guarded((mine) => watch(mine, status.meeting))
        throw new DebanError('confirm_restart')
      }
      run += 1
      await quitOwn()
    } else if (await installer.running()) {
      // Nothing can be asked of it, so it may be recording, whatever the page shows: a yes first.
      const launchers = await endable()
      if (input?.confirmed !== true) throw new DebanError('confirm_restart')
      await endOwn(launchers)
    }
    // Then as after any start without a consent: opened, connected, and shown where it stands.
    call = null
    leftover = null
    reopening = null
    lines = []
    revision += 1
    set('checking')
    wanted = false
    guarded((mine) => begin(mine))
  }

  // Whether an error is Deban's own answer: then the request was not carried out.
  const refused = (error) => error.status >= 400 && error.status < 500 && error.code !== 'impostor'

  /** No answer to a request that may have been carried out: nobody is told that nothing records. */
  function unanswered(mine) {
    if (stale(mine)) return overtaken()
    forgetClick()
    markUnsure()
    set('idle')
  }

  /**
   * A request was sent and the step that sent it is no longer listening, whatever the reason: in
   * doubt, and Deban asked what is so as soon as the step that took over is done, not at the next
   * greeting.
   */
  function overtaken() {
    // Whoever took over has already said what became of it.
    if (!pending) return
    if (!unsure) markUnsure()
    // With no step after it, its page is not left waiting for an answer nobody reads.
    if (latestRun !== run && (view.phase === 'checking' || view.phase === 'waiting')) set('idle')
    void latest.then(() => beat()).catch(() => {})
  }

  /** The request has its answer: from here the yes is spoken of by what the answer was. */
  async function answered() {
    if (hold) hold.sent = false
    await asking(null)
  }

  /**
   * What the page said of saving the sound, made so in Deban before a meeting is asked for: null once
   * it is, or why not. The person's own app is not overruled: changed there meanwhile, it is shown.
   */
  async function keepSound(on) {
    if (!takes.has('saved_audio')) return 'soundUnknown'
    try {
      if (deban !== 'own') {
        const status = await call('GET', '/v1/status')
        heard(status)
        return status.saves_audio === on ? null : 'soundChanged'
      }
      const said = await call('POST', '/v1/setup/saves_audio', { on })
      if (said.saves_audio !== on) return 'soundFailed'
      savesAudio = on
      remember({ on })
      return null
    } catch (error) {
      return error.code === 'not_saved' ? 'soundDisk' : 'soundFailed'
    }
  }

  async function ask(mine) {
    if (typeof keeping === 'boolean') {
      set('checking')
      // Until Deban has what the yes that stands was pressed over: the one held may have run out
      // and another been given while Deban was being told.
      let why
      for (let on; !why && typeof keeping === 'boolean' && keeping !== on;) {
        on = keeping
        why = await keepSound(on)
        if (stale(mine)) return
      }
      // Taken back or run out while Deban was told: nothing is asked for.
      if (answerIn === 'panel' ? !stillHeld() : !wanted) {
        drop()
        return set('idle')
      }
      if (why) {
        forgetClick()
        notStarted()
        return set('idle', { note: why })
      }
    }
    if (hold) {
      hold.sent = true
      clearTimeout(hold.timer)
    }
    const agreed = answerIn === 'panel'
    // What was on the page is what is recorded in. A yes from a page that showed no language, where
    // Deban takes one, or showed one Deban can no longer take, starts nothing: the page now shows how
    // it is, and the person presses again.
    const takesTongue = takes.has('meeting_language')
    if (takesTongue !== Boolean(picked)) {
      forgetClick()
      notStarted()
      return set('idle', { note: !takesTongue ? 'languageElsewhere' : spokenIn ? 'checkLanguage' : 'pickLanguage' })
    }
    const tongue = picked
    sentTongue = tongue
    // Before it is sent: once it is on its way nothing calls it back, and neither page can cancel.
    // With the consent in the request there is nothing to wait for the person to do.
    set(agreed ? 'checking' : 'waiting')
    // Whether an earlier request is still unaccounted for, and what was written down of it.
    const doubted = unsure
    const earlier = pending
    // Written down before it is sent.
    await asking({ request: null })
    if (stale(mine)) return asking(earlier)
    let asked
    try {
      asked = await call('POST', '/v1/meeting/start', { ...(agreed ? { consent: true } : {}), ...(own && takes.has('locale') ? { locale: forDeban() } : {}), ...(tongue ? { meeting_language: tongue } : {}) })
    } catch (error) {
      if (stale(mine)) return overtaken()
      if (!error.unsent && !refused(error)) return unanswered(mine)
      // Refused as one already under way: that may be the earlier one, so nothing more is known.
      if (doubted && error.code === 'not_now') {
        await asking(earlier)
        return unanswered(mine)
      }
      await answered()
      if (doubted) await asking(earlier)
      // A start refused. Deban gives no reason on purpose, a meeting of the person's own among them,
      // so it is said apart from a connection it would not take yet, and never that nothing records.
      if (error.code === 'not_now' && error.status === 409) throw new DebanError('startNotNow', 409)
      throw error
    }
    if (stale(mine)) {
      // Its number is what Deban can be asked by.
      if (pending) await asking({ request: asked.request })
      return overtaken()
    }
    // Taken, so the earlier one is not recording.
    if (tongue) spokenIn = tongue
    unsure = false
    unwarn('unsure')
    await asking({ request: asked.request })
    await follow(mine, asked.request)
  }

  /** A request made before and not answered for, which Deban still has in hand. */
  async function waitFor(mine, request) {
    if (hold) {
      hold.sent = true
      clearTimeout(hold.timer)
    }
    unsure = false
    unwarn('unsure')
    set(answerIn === 'panel' ? 'checking' : 'waiting')
    await follow(mine, request)
  }

  /**
   * What became of a request that got no answer, asked of a Deban that answers again: its meeting,
   * the request still in hand, not knowable yet, or nothing at all.
   */
  async function whatBecame(status) {
    if (status.meeting) return { meeting: status.meeting }
    if (pending?.request) {
      try {
        const request = await call('GET', `/v1/request/${pending.request}`)
        if (request.status === 'waiting' || request.status === 'starting') return { request: pending.request }
        if (request.status === 'started') return { meeting: request.meeting }
      } catch (error) {
        // Not in its hands any more, as after it was started again.
        if (error.code !== 'not_found') return { unknown: true }
      }
    }
    if (status.holding === 'recording') return { unknown: true }
    // Without its number nothing tells a start still coming from one that never arrived: Deban carries
    // a start out before it answers and lists the meeting only once it records, however long that takes.
    return pending && !pending.request ? { unknown: true } : {}
  }

  async function follow(mine, id) {
    let failures = 0
    for (;;) {
      await sleep(tick)
      if (stale(mine)) return overtaken()
      let request
      try {
        request = await call('GET', `/v1/request/${id}`)
        failures = 0
        if (stale(mine)) return overtaken()
      } catch (error) {
        // One bad answer is not the end of it: the person may be about to agree.
        if (error.code === 'not_authorised' || error.code === 'not_found' || ++failures >= 5) return unanswered(mine)
        continue
      }
      if (request.status === 'waiting' || request.status === 'starting') continue
      if (request.status === 'started') {
        if (sentTongue) noteTongue(true, sentTongue)
        forgetClick()
        await asking(null)
        return watch(mine, request.meeting, true)
      }
      await answered()
      // Deban could not write down the language picked, so it began nothing.
      if (request.status === 'failed' && request.reason === 'not_saved' && takes.has('meeting_language')) {
        forgetClick()
        notStarted()
        return set('idle', { note: 'languageNotSaved' })
      }
      if (request.status === 'failed') throw new DebanError(request.reason || 'failed')
      if (request.status === 'cancelled') {
        forgetClick()
        return set('idle', { note: 'ownMeeting' })
      }
      drop()
      return set('idle', { note: 'notStarted' })
    }
  }

  async function readAll(id, after) {
    const got = []
    let last = after
    for (;;) {
      const page = await call('GET', `/v1/meeting/${id}?after=${last}`, undefined, { timeout: lookTimeout })
      got.push(...page.lines)
      if (!page.more) return { ...page, lines: got }
      last = page.lines[page.lines.length - 1].id
    }
  }

  const described = (id, page, total) => ({
    id,
    title: page.title,
    startedAt: page.started_at,
    total,
    state: page.state,
    reason: page.reason ?? '',
    inDeban: page.state === 'paused' && page.reason === 'paused_in_deban',
    recordingFailed: page.recording_failed === true,
    // Not written yet, and Deban still has its running copy: whole, or only the first part.
    // A Deban that does not say has neither, and the recording is spoken of as not saved.
    recordingInCopy: page.recording_in_copy === true,
    recordingCopyPartial: page.recording_copy_partial === true,
    // What there is of the recording, and when it stopped during the meeting for lack of room.
    // Null while that is not settled, and from a Deban that does not say.
    recordingSaved: ['full', 'part', 'none'].includes(page.recording_saved) ? page.recording_saved : null,
    recordingStoppedAt: Number.isFinite(page.recording_stopped_at) ? page.recording_stopped_at : null,
    // Only in memory until there is room: not to be called lost, and quitting would lose it.
    recordingHeld: page.recording_held === true,
    // The part was made from the running copy after a crash: that time is how far it goes, no stop.
    recordingFromCopy: page.recording_from_copy === true,
    // Heard, and not yet written into Deban's database: it goes on trying, and does not quit meanwhile.
    linesUnsaved: page.unsaved_lines > 0,
    // Only a maybe, and only while the meeting goes on: nothing is marked as missing for it.
    computerSilent: page.computer_silent === true,
    missing: list(page.missing_audio).filter((part) => part === 'computer' || part === 'microphone'),
    // Fixed for this meeting when it began; null from a very old one, absent from a Deban that does not say.
    ...(typeof page.saves_audio === 'boolean' ? { savesAudio: page.saves_audio } : {}),
    hasAudio: page.has_audio === true,
    // Each pause: where it falls among the lines, and when it began and ended by the clock.
    pauses: list(page.pauses).filter((each) => Number.isFinite(each?.at) && Number.isFinite(each.from))
      .map((each) => ({ at: each.at, from: each.from, to: Number.isFinite(each.to) ? each.to : null }))
  })

  const outcome = (page) => ({ complete: page.state === 'final', summary: list(page.summary), decisions: list(page.decisions), todos: list(page.todos) })

  /** One look at the meeting; true when there is nothing more to watch. */
  async function look(mine, id) {
    let page = await readAll(id, lines.length ? lines[lines.length - 1].id : 0)
    if (stale(mine)) return true
    fault = faultIn(page)
    const ended = page.state === 'final' || page.state === 'incomplete'
    const held = lines.slice()
    lines.push(...page.lines)
    // Deban removes echoes and corrects lines while it runs; once it has ended, read it all again.
    if (ended || lines.length !== page.line_count) {
      page = await readAll(id, 0)
      if (stale(mine)) return true
      // The panel is told to start over only when what it holds is no longer so: drawn again for
      // nothing, a page loses what the person is typing. Lines only added are handed on as they are.
      const outcomeNow = ended ? JSON.stringify([page.state, page.reason, page.summary, page.decisions, page.todos, page.lines]) : null
      const changed = ended ? outcomeNow !== told
        : held.some((line, at) => JSON.stringify(line) !== JSON.stringify(page.lines[at]))
      told = outcomeNow
      lines = page.lines
      if (changed) revision += 1
    }
    const pausesNow = JSON.stringify(page.pauses ?? [])
    if (pausesNow !== pausesTold) {
      pausesTold = pausesNow
      revision += 1
    }
    if (unsure && (page.state === 'recording' || page.state === 'paused')) settled()
    const meeting = described(id, page, lines.length)
    // Deban stops saying "maybe silent" once the meeting is over: what it last said while it ran
    // is kept, so that such a meeting is not called complete.
    if (page.state === 'recording' || page.state === 'paused') silentLast = meeting.computerSilent
    if (ended) {
      const entry = await meetings?.find?.(id).catch(() => null)
      if (silentLast && entry?.silent !== true) await meetings?.silent?.(id).catch(() => {})
      meeting.computerSilent = silentLast || entry?.silent === true
      await meetings?.counted?.(id, lines.length).catch(() => {})
      set('ended', { meeting: { ...meeting, ...outcome(page), aiSet: await aiSet() } })
      await status('', 'neutral', false)
      // With lines or the recording still unwritten it is looked at again: what the panel says of them
      // must change once they are written.
      return !meeting.linesUnsaved && !stillToWrite(meeting)
    }
    if (page.state === 'finishing') {
      set('finishing', { meeting })
      await status(`${meeting.linesUnsaved ? '⚠ ' : ''}${WORDS[language].finishing}`, meeting.linesUnsaved ? 'warning' : 'neutral')
    } else {
      set('meeting', { meeting: { ...meeting, ...(seconds === null ? {} : { seconds }) } })
      // It records: whatever was said of a yes before is no longer so. The status bar is written below.
      unstarted = false
      warned = ''
      const paused = page.state === 'paused'
      // Not recorded any more, or not at all: the words are still written, and no time is counted.
      const off = meeting.recordingStoppedAt !== null ? 'stopped' : meeting.recordingSaved === 'none' ? 'unrecorded' : ''
      const lacking = meeting.missing.length > 0 || meeting.computerSilent || meeting.linesUnsaved
      const word = WORDS[language][paused ? 'paused' : off || 'recording']
      const time = off || seconds === null ? '' : ` ${clock(seconds)}`
      await status(`${lacking && !word.startsWith('⚠') ? '⚠ ' : ''}${word}${time}`, paused || lacking || off ? 'warning' : 'danger')
    }
    return false
  }

  async function watch(mine, id, fresh) {
    const own = ++watching
    // A yes that did not make this meeting, only found it.
    let found = hold !== null && !hold.sent
    forgetClick()
    lines = []
    revision += 1
    let before = now()
    let failures = 0
    let recording = false
    silentLast = false
    told = null
    pausesTold = '[]'
    // How long has been recorded is counted only for a meeting watched from its start. Deban does not
    // say it while it records, and the time since the start would count the pauses too: none is shown.
    seconds = fresh ? 0 : null
    let first = true
    // When a look last had its answer.
    let answeredAt = now()
    while (own === watching && !stale(mine)) {
      try {
        const done = await look(mine, id)
        if (found && !stale(mine)) {
          found = false
          if (view.phase !== 'meeting') notStarted()
        }
        // A meeting just begun from here is noted: its number and when, no word of it.
        if (first && fresh && view.meeting) await meetings?.started(id, { startedAt: view.meeting.startedAt }).catch(() => {})
        if (first && fresh && view.meeting?.startedAt) seconds = Math.max(0, now() / 1000 - view.meeting.startedAt)
        first = false
        if (done) return
        answeredAt = now()
        failures = 0
        keptLooking = 0
        recording = view.phase === 'meeting' && view.meeting.state === 'recording'
      } catch (error) {
        // Revoked in Deban, or the meeting deleted there: there is nothing left to watch.
        if (error.code === 'not_authorised' || error.code === 'not_found') {
          await status('', 'neutral', false)
          if (error.code === 'not_authorised') await forget()
          return set('idle', { note: error.code === 'not_authorised' ? 'revoked' : 'gone' })
        }
        if (++failures >= 5) {
          // Looked at only for a recording still to be written: the page of the ended meeting stays.
          if (view.phase === 'ended' && !view.meeting.linesUnsaved) return
          // Out of reach, and still looked for: it is picked up the moment it answers.
          if (view.phase !== 'lost') {
            set('lost', { meeting: { id, total: lines.length } })
            keptLooking = mine
            await status(WORDS[language].lost, 'warning')
          }
        } else if (failures >= 2 && now() - answeredAt >= quietAfter && ['meeting', 'finishing'].includes(view.phase) && !view.quiet) {
          view = { ...view, quiet: true }
          await status(WORDS[language].quiet, 'warning')
        }
      }
      // An ended meeting is only waiting for its last lines to be written: no need to ask so often.
      await sleep(view.phase === 'ended' ? 5 * tick : tick)
      const after = now()
      if (recording && seconds !== null) seconds += (after - before) / 1000
      before = after
    }
  }

  /** Says no more that Deban is quitting once its port has shut, however long the saving takes. */
  async function seeItGo(mine) {
    while (quitting && mine === leaving) {
      await sleep(tick)
      if (mine !== leaving || (await listening())) continue
      quitting = false
      quittable = false
    }
  }

  async function act(action, input) {
    here()
    if (action === 'restart') return takingDown(() => restart(input))
    // Only on a click: opens it as the person would, with its window.
    if (action === 'show') {
      const app = await find()
      if (app) await show(app.path)
      return
    }
    if (['permission', 'settings', 'name'].includes(action)) {
      const [path, body] = setting(action, input)
      if (action === 'settings' && input?.which === 'computer') settingsAt = now()
      // A question already up, or asked a moment ago: there is nothing to say about that.
      if (call) {
        await call('POST', path, body).catch((error) => {
          if (error.code !== 'asking' && error.code !== 'not_now') throw error
        })
        if (action === 'permission' && input?.which === 'microphone') void followMicrophone().catch(() => {})
      }
      return
    }
    // Only while nothing has been asked of the person in Deban: a question left there is
    // answered there.
    if (action === 'quit') {
      if (!call || !quittable || !ours) return
      // Deban ends the plugin's meeting itself, finishes writing it, and then goes.
      const unready = view.phase === 'models'
      await call('POST', '/v1/quit', {})
      quittable = false
      quitting = true
      // Where it could not get its speech model ready, there is nothing left to wait for.
      if (unready) {
        reloading = true
        run += 1
        set('idle')
      }
      void seeItGo(++leaving)
      return
    }
    if (action === 'disconnect') return takingDown(disconnect)
    if (action === 'update') return update()
    if (action === 'agent_open') return openAgent()
    if (action === 'agent_access') return setAgent(input?.on === true)
    if (action === 'models') {
      // The loop that is waiting for Deban asks for it.
      if (view.phase === 'models' || view.phase === 'setup') wantModels = true
      return
    }
    if (action === 'cancel') {
      drop(true)
      wantModels = false
      if (view.phase === 'downloading') downloading?.abort()
      else if (!['opening', 'loading', 'models', 'startFailed', 'setup'].includes(view.phase)) return
      run += 1
      set('idle')
      return
    }
    // Only on the person's press: the setting the desktop app has too, for the next meeting.
    if (action === 'saves_audio') {
      const on = input?.on === true
      await readChoice()
      if (answering && call && takes.has('saved_audio')) {
        try {
          const said = await call('POST', '/v1/setup/saves_audio', { on })
          savesAudio = said.saves_audio === true
          if (deban === 'own') remember({ on: savesAudio })
          return
        } catch (error) {
          // It never got there: kept for when the meeting is begun.
          if (!error.unsent) throw error
          fallenSilent()
        }
      }
      if (deban === 'own' || deban === 'none') remember({ on, unsent: true })
      return
    }
    // Deban itself shows the file in the Finder: neither its path nor its sound comes here.
    if (action === 'reveal') {
      if (call && view.meeting?.id && takes.has('saved_audio')) await call('POST', `/v1/meeting/${view.meeting.id}/reveal`, {})
      return
    }
    // The one the page shows, or the one it offers as still going.
    const offered = action === 'end' && leftover && input?.id === leftover.id
    const id = offered ? leftover.id : view.meeting?.id
    if (!call || !id || !['pause', 'resume', 'end'].includes(action)) return
    if (offered) leftover = null
    try {
      await call('POST', `/v1/meeting/${id}/${action}`)
    } catch (error) {
      // Already ended, or paused in Deban meanwhile: the next look shows it.
      if (error.code !== 'not_running' && error.code !== 'paused_in_deban') throw error
    }
  }

  /**
   * The person, on the panel: the key stops in Deban first, and only then is it forgotten here. A
   * Deban that is not running is started for that, this being a click. A meeting going on is Deban's
   * and goes on.
   */
  async function disconnect() {
    const saved = await remembered()
    if (!saved) return
    // Deban says whether one of ours is still being recorded; the page may be behind it.
    let during = ['meeting', 'lost'].includes(view.phase)
    try {
      if (!(await listening())) {
        const app = await find()
        await open(app.path)
        if (!(await portOpen(run))) throw new DebanError('noAnswer')
      }
      if (!(await isDeban())) throw new DebanError('untrusted')
      const answer = await callerFor(saved)('POST', '/v1/disconnect', {})
      // Not written down, it has done nothing: the key stays on both sides.
      if (answer.saved === false) throw new DebanError('disconnect')
      if (typeof answer.recording === 'boolean') during = answer.recording
    } catch (error) {
      // A key Deban no longer knows is as good as given up.
      if (error.code !== 'not_authorised') throw new DebanError('disconnect')
    }
    await forget()
    run += 1
    call = null
    reopening = null
    lines = []
    revision += 1
    // It will not be asked again: what it said as it let go is the last word on a request.
    if (pending || unsure) {
      settled()
      if (!during) notStarted()
    }
    set('idle', { note: during ? 'disconnected_recording' : 'disconnected' })
    await status('', 'neutral', false)
  }

  /** A meeting recorded earlier, read again from Deban: nothing is started there. */
  async function reread(mine, id) {
    set('checking')
    const app = await find()
    const stillLeaving = quitting
    using(app)
    quitting = stillLeaving
    if (!app) return set('noApp', { least: MIN_VERSION, offer: installer.offer() })
    let prepared = null
    try {
      if (!(await listening())) {
        set('opening')
        // Started again, it is not on its way out any more.
        quitting = false
        prepared = await prepare()
        await open(app.path)
        if (!(await portOpen(mine))) return
      }
      if (!(await isDeban())) return set('untrusted')
      ;({ known: call } = await connect(mine, prepared))
    } finally {
      await prepared?.discard()
    }
    if (stale(mine)) return
    await watch(mine, id)
  }

  async function lookAtMicrophone() {
    const { permissions } = await call('GET', '/v1/setup')
    microphone = microphoneIn(permissions.microphone) ?? microphone
  }

  // After the click that asks for it, where no setup page is being watched: until it is answered.
  async function followMicrophone() {
    for (let looked = 0; looked < 60 && call && view.phase !== 'setup'; looked++) {
      await sleep(tick)
      await lookAtMicrophone()
      if (microphone === 'granted' || microphone === 'denied') return
    }
  }

  /**
   * While the plugin is on, a Deban it is connected to hears from it, so that one left behind can
   * tell. Nothing is started, and nothing is said to anyone not connected to before.
   */
  async function beat() {
    // A step under way, or a meeting being watched, is word enough.
    if (BUSY.has(view.phase)) return
    // A meeting out of reach is still looked for; otherwise nothing is said while nobody is there.
    if (view.phase !== 'lost' && !unsure && resting()) {
      letGo = true
      return
    }
    const saved = await remembered()
    if (!saved) return
    if (!(await listening())) {
      fallenSilent()
      quittable = false
      quitting = false
      fault = undefined
      startProblem = undefined
      microphone = undefined
      fault = (await installer.waiting?.()) ? 'held' : undefined
      return
    }
    if (!(await isDeban())) return
    try {
      const known = callerFor(saved)
      const status = await known('GET', '/v1/status')
      heard(status)
      call = known
      inLanguage()
      // Asked for the setup, Deban asks its app again: given in the system's settings meanwhile, it is seen.
      if (microphone && microphone !== 'granted' && list(status.features).includes('setup')) await lookAtMicrophone()
      // A request with no answer: Deban within reach again says what became of it.
      if (unsure) {
        const left = await whatBecame(status)
        if (!unsure || BUSY.has(view.phase)) return
        if (left.meeting) {
          settled()
          return void guarded((mine) => watch(mine, left.meeting))
        }
        if (left.request) return void guarded((mine) => waitFor(mine, left.request))
        if (!left.unknown) {
          settled()
          notStarted()
        }
      }
      // Said not to record, and it does: a start that took Deban longer than anyone waited.
      if (status.meeting && unstarted && !BUSY.has(view.phase)) return void guarded((mine) => watch(mine, status.meeting))
      if (status.meeting && view.phase === 'idle') {
        const page = await known('GET', `/v1/meeting/${status.meeting}?after=999999999`)
        leftover = { id: status.meeting, startedAt: page.started_at }
      } else leftover = null
      // Still being looked for by the watch that lost it: left to that one.
      if (keptLooking === run) return
      // Reached again: the meeting that was lost is picked up. Nothing on this way may open Deban
      // or ask to be connected, as reading a meeting again on a click may: should Deban go at this
      // moment, it is only said to be out of reach.
      if (view.phase !== 'lost' || !view.meeting?.id) return
      const app = await find().catch(() => null)
      // Pressed meanwhile: what the person asked for goes on.
      if (view.phase !== 'lost') return
      const lost = view.meeting.id
      const stillLeaving = quitting
      using(app)
      quitting = stillLeaving
      reopening = lost
      guarded((mine) => {
        set('checking')
        return watch(mine, lost)
      })
    } catch (error) {
      if (error.code === 'not_authorised') await forget()
    }
  }

  // As last read, kept while Deban is left alone.
  let pastRead = null
  let latest = Promise.resolve()
  let latestRun = 0
  // The run whose watch goes on looking for a meeting out of reach.
  let keptLooking = 0
  /** Runs a step, and shows what went wrong with it. */
  function guarded(step) {
    const mine = ++run
    const done = step(mine).then(() => {
      // Whatever else it came to, a yes that did not become a meeting is said.
      if (!stale(mine) && !hold?.sent) drop()
    }).catch(async (error) => {
      if (stale(mine)) return
      lastStatus = error instanceof DebanError ? error.status : 0
      set('failed', { code: error instanceof DebanError ? error.code : 'failed' })
      await status('', 'neutral', false)
      drop()
    })
    latest = done
    latestRun = mine
    return done
  }

  async function clearDownloads({ confirmed = false, models = false }) {
    // The port is not enough: a Deban the person opened, or one disconnected, has it shut.
    const up = await installer.running()
    // Each says why it really is: "it records" only where Deban has said that it does.
    if (!up && (await listening())) throw new DebanError((await isDeban()) ? 'app_open' : 'noAnswer')
    if (up) {
      // Running, it is asked to quit first, and only where nothing would be cut short or lost.
      const status = await ownStatus()
      // Not connected to, as after a request that nobody allowed: what it is doing is not known.
      if (!status) throw new DebanError('noAnswer')
      if (status.quittable !== true) throw new DebanError('app_open')
      const holding = holds(status)
      if (holding) throw new DebanError(holding === 'recording' ? 'running' : holding)
    }
    // With what there was to download, so that the two sizes are told apart.
    if (!confirmed) return { confirm: { ...(await installer.sizes()), ...(installer.offer()?.bytes ? { download: installer.offer().bytes } : {}), ...(own && (await installer.agentOn?.()) ? { agent: true } : {}) } }
    if (up) {
      run += 1
      // Asked to quit and still there: why is not known.
      await quitOwn().catch((error) => {
        throw error.code === 'running' ? new DebanError('noAnswer') : error
      })
      // Ended, so nothing records.
      if (unsure) {
        settled()
        notStarted()
      }
    }
    const result = await installer.clear({ models })
    await lookAtDownload()
    set('idle', { note: result.removedModels ? 'clearedAll' : 'cleared' })
    return result
  }

  async function fetchThenBegin(mine) {
    downloading = new AbortController()
    set('downloading', { done: 0, total: installer.offer()?.bytes ?? 0 })
    try {
      await installer.download({
        signal: downloading.signal,
        progress: (done, total) => !stale(mine) && set('downloading', { done, total })
      })
    } finally {
      await lookAtDownload()
    }
    if (stale(mine)) return
    wantModels = true
    await begin(mine)
  }

  // Whether the copy this plugin downloaded is older than the one this version downloads. The
  // person's own app is never replaced.
  const outdated = () => {
    const offered = installer.offer()
    return deban === 'own' && Boolean(offered) && Boolean(appVersion) && !newEnough(appVersion, offered.version)
  }

  // The switch is worked only in the copy the plugin downloaded.
  async function setAgent(on) {
    if (!call || !own || !takes.has('agent_access')) return
    agent = agentOf(await call('POST', '/v1/setup/agent_access', { on }))
  }
  /** The page about agents is opened: its copy is started where it is gone, and read again. */
  async function openAgent() {
    await lookAround()
    if (BUSY.has(view.phase)) return
    if (!(await listening())) {
      if (!own || undoing || !(await remembered())) return
      await startBehind()
    }
    if (!(await ownStatus())) return
    // Already on: the commands are given in answer to the switch being set, to what it is already.
    if (own && agent?.on && !agent.problem && !agent.commands) await setAgent(true)
  }

  /** Throws where the running downloaded copy may not be ended now: recording, unsaved, opened. */
  async function mayEnd() {
    if (!(await installer.running())) return false
    const status = await ownStatus()
    if (!status) throw new DebanError('noAnswer')
    if (status.quittable !== true) throw new DebanError('app_open')
    const holding = holds(status)
    if (holding) throw new DebanError(holding === 'recording' ? 'running' : holding)
    return true
  }

  /**
   * The new recorder is fetched and checked while the old one stays as it is; only then, and only
   * where nothing would be cut short, is the old one quit and replaced. Meetings and settings are
   * not in the app and are not touched. Whatever fails, the old one is still there.
   */
  async function replace(mine) {
    downloading = new AbortController()
    set('downloading', { done: 0, total: installer.offer()?.bytes ?? 0 })
    try {
      await installer.download({
        signal: downloading.signal,
        progress: (done, total) => !stale(mine) && set('downloading', { done, total }),
        before: async () => {
          if (stale(mine)) throw new DebanError('aborted')
          if (await mayEnd()) await quitOwn()
        }
      })
    } catch (error) {
      if (stale(mine)) return
      lastStatus = error instanceof DebanError ? error.status : 0
      return set('idle', { note: error.code === 'app_open' ? 'updateOpened' : ['running', 'unsaved', 'noAnswer'].includes(error.code) ? 'updateBusy' : error.code === 'noSpace' ? 'updateNoSpace' : 'updateFailed' })
    } finally {
      await lookAtDownload()
    }
    if (stale(mine)) return
    // Nothing known of the old one holds for the new.
    call = null
    takes = new Set()
    spokenIn = ''
    fallenSilent()
    await begin(mine)
  }

  async function update() {
    await lookAround()
    if (BUSY.has(view.phase) || !outdated()) return
    // Said before anything is fetched, where it could not be changed now anyway.
    const barred = await mayEnd().then(() => '', (error) => (error.code === 'app_open' ? 'updateOpened' : 'updateBusy'))
    if (BUSY.has(view.phase)) return
    if (barred) return set('idle', { note: barred })
    wanted = false
    forgetClick()
    reopening = null
    void guarded(replace)
  }

  /** Starts a Deban that was let go of, with nothing on the page changed and nothing asked of it. */
  async function startBehind() {
    const app = await find()
    if (!app) return
    const prepared = await prepare()
    try {
      await open(app.path)
      for (let waited = 0; waited < 60 && !(await listening()); waited++) await sleep(500)
    } finally {
      await prepared?.discard()
    }
    await beat()
  }

  return {
    /** The person asked for the download that was shown. Then goes on as Start does. */
    download({ language: used } = {}) {
      here()
      if (WORDS[used]) language = used
      if (BUSY.has(view.phase) || !view.offer) return { finished: Promise.resolve() }
      wanted = false
      return { finished: guarded(fetchThenBegin) }
    },

    /**
     * Removes the downloaded app, in two steps: first what there is to remove and how large, then,
     * once the person has agreed, the removing. Never while the downloaded Deban runs.
     */
    async clear(input = {}) {
      // In a meeting that Deban answers for and that records, that is the reason to give. A paused one
      // records nothing: it is refused as any step still going is.
      if (view.phase === 'meeting' && !view.quiet && view.meeting?.state !== 'paused') throw new DebanError('running')
      if (BUSY.has(view.phase)) throw new DebanError('busy')
      return input.confirmed === true ? takingDown(() => clearDownloads(input)) : clearDownloads(input)
    },

    /** Starts, or with a meeting already there, shows it. The panel then asks for `state`. */
    start({ language: used, fresh = false, consent = false, saves, meetingLanguage, load } = {}) {
      here()
      // A press that is the first heard of a panel loaded again: the yes held from before is not used.
      if (load && !loads.has(load)) {
        loads.add(load)
        if (hold && hold.load !== load) drop()
      }
      if (WORDS[used]) language = used
      // No way out of here drops a yes without a word. Being disconnected, cleared or restarted, what
      // is begun now would be taken down with it.
      if (consent && undoing) {
        notStarted()
        return { finished: Promise.resolve() }
      }
      if (BUSY.has(view.phase)) {
        if (consent) join(load, saves, tongueOf(meetingLanguage))
        return { finished: Promise.resolve() }
      }
      // Pressed on a page about a meeting that is there: back to that one, with nothing asked of
      // Deban that would record. A new meeting is asked for from the start card only.
      const back = fresh ? null
        : view.phase === 'lost' ? view.meeting?.id
        : ['failed', 'noApp', 'oldApp', 'untrusted'].includes(view.phase) ? reopening : null
      const again = view.phase === 'untrusted'
      lines = []
      revision += 1
      if (back) {
        // A yes sent this way starts nothing: said, unless that meeting turns out to be recording.
        if (consent) notStarted()
        reopening = back
        return { finished: guarded((mine) => reread(mine, back)) }
      }
      reopening = null
      keeping = consent ? saves : undefined
      picked = consent ? tongueOf(meetingLanguage) : ''
      wantModels = false
      quitting = false
      wanted = consent
      forgetClick()
      clearUnstarted()
      if (consent) holdFrom(load)
      return { finished: guarded((mine) => begin(mine, again)) }
    },

    state({ from = 0, rev = -1, language: used, load, left, seen } = {}) {
      if (WORDS[used]) language = used
      inLanguage()
      // A load not heard from before, while a click waits: the panel that was clicked was loaded again.
      if (load && !loads.has(load)) {
        loads.add(load)
        if (hold && hold.load !== load) drop()
      }
      // The person went back from the recording page. What the status bar already said of a yes not
      // used has been there with that page, and goes; one still to come is said when it comes.
      if (left === true) {
        if (warned === 'unstarted') clearUnstarted()
        drop(true)
      }
      // The page saying a yes was not used is in front of the person.
      if (seen === true) unwarn('unstarted')
      const start = rev === revision && Number.isInteger(from) && from >= 0 ? from : 0
      return { ok: true, machine: machine(), ...view, ...(unstarted ? { unstarted } : {}), ...(unsure ? { unsure } : {}), ...(typeof savingShown() === 'boolean' ? { savesAudio: savingShown() } : {}), ...(deban ? { deban } : {}), ...tongueShown(), ...(answering && keyKept ? (own && agent ? { agent } : { agentElsewhere: true }) : {}), ...(START_PAGE.has(view.phase) && outdated() ? { update: { bytes: installer.offer().bytes } } : {}), ...(appName ? { appName } : {}), ...(leftover && view.phase === 'idle' ? { leftover } : {}), downloaded, page: downloadPage, own, connected: keyKept, answerIn, aiPending, ...(fault ? { fault } : {}), ...(microphone ? { microphone } : {}), ...(startProblem && view.phase === 'idle' ? startProblem : {}), quit: quittable && ours, quitting, rev: revision, from: start, lines: lines.slice(start, start + PANEL_LINES) }
    },

    act,

    /** What may be copied to ask for help: versions, the system, a code, a kind and the time. */
    async report() {
      const { version } = JSON.parse(await readFile(MANIFEST, 'utf8'))
      return {
        ok: true,
        version: `${version} / ${appVersion}`,
        system: `macOS (Darwin ${release()})`,
        code: lastStatus ? String(lastStatus) : '',
        kind: String(view.code ?? view.problem ?? startProblem?.problem ?? view.why ?? view.phase),
        at: new Date(now()).toISOString()
      }
    },

    /**
     * The meetings this plugin's downloaded copy recorded for it before, as after the plugin was
     * removed and installed again. `elsewhere` where Deban is the person's own, which lists none.
     */
    async past() {
      await lookAround()
      // A connection kept from before is read over at once, with nothing opened and nothing asked.
      if (!resting() && (!call || !answering) && !BUSY.has(view.phase) && (await ownStatus())) inLanguage()
      const before = () => pastRead && { ...pastRead, live: false }
      if (!call || !keyKept || resting()) return before()
      if (!(await listening())) {
        fallenSilent()
        return before()
      }
      // A Deban from before these lists none of them.
      if (answering && !takes.has('past_meetings')) return { meetings: [], elsewhere: true, live: true }
      try {
        const said = await call('GET', '/v1/meetings')
        pastRead = said.available === true
          ? { meetings: list(said.meetings).filter((each) => /^[0-9a-f]{32}$/.test(each?.id)), more: said.more === true }
          : { meetings: [], elsewhere: true }
      } catch {
        // What was read before stays.
        return before()
      }
      return { ...pastRead, live: true }
    },

    /** The title and line count of some of our meetings, read now and kept nowhere. Opens nothing. */
    async titles(ids) {
      const known = new Map()
      if (!call || !keyKept) return known
      // Left alone, or gone by itself since: not asked, which is not the same as having no title.
      if (resting() || !(await listening())) return Object.assign(known, { unread: true })
      const notFound = new Set()
      for (const id of ids) {
        try {
          // Past every line: what is asked for is what is said about the meeting.
          const page = await call('GET', `/v1/meeting/${id}?after=999999999`)
          known.set(id, { ...(page.title ? { title: page.title } : {}), ...(typeof page.title_by === 'string' ? { titleBy: page.title_by } : {}), ...(Number.isFinite(page.started_at) ? { startedAt: page.started_at } : {}), ...(Number.isFinite(page.duration) ? { duration: page.duration } : {}), lineCount: page.line_count })
        } catch (error) {
          // Deleted in Deban, or of an earlier connection. Deban gives the same answer for both.
          if (error.code === 'not_found') notFound.add(id)
        }
      }
      return Object.assign(known, { notFound })
    },

    /** The two sound levels and what to say of them, over the connection there is. Opens nothing. */
    async level() {
      if (!call || !keyKept || (view.phase !== 'meeting' && resting()) || !(await listening())) return { ok: false }
      try {
        const { meeting, microphone, computer, notice } = await call('GET', '/v1/sound')
        return { ok: true, id: meeting ?? null, ...(microphone ? { microphone } : {}), ...(computer ? { computer } : {}), notice: notice ?? null }
      } catch {
        return { ok: false }
      }
    },

    review(id, { language: used } = {}) {
      here()
      if (WORDS[used]) language = used
      if (BUSY.has(view.phase)) return { finished: Promise.resolve() }
      reopening = id
      return { finished: guarded((mine) => reread(mine, id)) }
    },

    /** After Orca starts the plugin again: a meeting of ours may still be running in Deban. */
    async resume() {
      const at = run
      // What a download that was cut off left behind.
      await installer.sweep?.().catch(() => {})
      await lookAtDownload()
      await lookAround()
      // Stopped with a request still out: nobody knows what became of it until Deban says.
      const left = (await host.call('storage.get', { key: ASKING }).catch(() => null))?.value
      // Kept even where something was asked for while this was read.
      if (left && !pending) {
        pending = left
        markUnsure()
      } else await status('', 'neutral', false)
      if (machine() || !(await remembered()) || !(await listening()) || !(await isDeban())) return
      // Something was asked for while it looked: that one finds the meeting itself.
      if (at !== run) return
      const mine = ++run
      call = callerFor(await remembered())
      using(await find().catch(() => null))
      const answer = await call('GET', '/v1/status')
      heard(answer)
      if (stale(mine)) return
      if (!unsure) return void (answer.meeting && watch(mine, answer.meeting).catch(() => {}))
      const found = await whatBecame(answer)
      if (stale(mine)) return
      if (found.meeting) {
        settled()
        watch(mine, found.meeting).catch(() => {})
      }
      else if (found.request) void guarded((mine) => waitFor(mine, found.request))
      else if (!found.unknown) {
        settled()
        notStarted()
      }
    },

    beat,

    here,

    /** The recording page is opened: a Deban let go of is started again, with nothing that records. */
    // `names`: the home page has meetings whose names it could not read, so the plugin's own copy,
    // gone by itself, is started for that, with nothing that records.
    async wake({ names = false } = {}) {
      here()
      await lookAround()
      if (!letGo && !(names && own && !undoing)) {
        // Read again over the connection there is, with nothing opened: the page may be drawn before
        // anything else has asked, and the setting it shows may have been changed in Deban's window.
        if (!BUSY.has(view.phase) && view.phase !== 'setup' && (await ownStatus())) inLanguage()
        return
      }
      if (BUSY.has(view.phase) || view.phase === 'setup') return
      letGo = false
      const at = run
      if (!(await remembered())) return
      if (await listening()) {
        if (await ownStatus()) inLanguage()
        return
      }
      // Something else was asked for meanwhile: it starts Deban itself.
      if (at !== run) return
      // Only started, behind whatever page is up: nothing is under way that a click would meet.
      startBehind().catch(() => {})
    },

    /** From when Orca starts the plugin until it stops it. */
    keepAlive() {
      clearInterval(beating)
      beating = setInterval(() => void beat().catch(() => {}), beatEvery)
    },

    /** Ends the watching, not the meeting: that is Deban's and goes on. */
    stop() {
      run += 1
      leaving += 1
      forgetClick()
      clearInterval(beating)
    }
  }
}
