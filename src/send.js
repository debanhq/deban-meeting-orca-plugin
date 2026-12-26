// Handing one meeting to an agent: choose the workspace, look at everything, then click. Nothing is
// sent to the plugin's process before a click, except the question where the file would go.
import { noteText, recordText, speakersOf, unknownCount, unmarkedMatters } from './lib/record.js'
import { sha256 } from './lib/sha256.js'
import { translator } from './lib/i18n.js'

const PIECE_BYTES = 40 * 1024
// Under Orca's five idle minutes, after which it stops the plugin's process.
const PING_MS = 2 * 60 * 1000

const randomHex = (bytes) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('')

export const AGENT_LIST = [
  { id: 'claude', name: 'Claude Code', provider: 'Anthropic' },
  { id: 'codex', name: 'Codex', provider: 'OpenAI' },
  { id: 'antigravity', name: 'Antigravity', provider: 'Google', andModels: true },
  { id: 'copilot', name: 'GitHub Copilot', provider: 'GitHub', andModels: true },
  { id: 'cursor', name: 'Cursor', provider: 'Cursor', andModels: true }
]
export const TASK_LIST = ['todos', 'plan', 'ask']

/** `text` cut into pieces of at most `limit` bytes of UTF-8, never inside a character. */
export function pieces(text, limit = PIECE_BYTES) {
  const out = []
  let from = 0
  let at = 0
  let bytes = 0
  for (const character of text) {
    const code = character.codePointAt(0)
    const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
    if (bytes + size > limit) {
      out.push(text.slice(from, at))
      from = at
      bytes = 0
    }
    bytes += size
    at += character.length
  }
  out.push(text.slice(from))
  return out
}

/** The pages of the hand-off. `panel` gives what they share with the rest of the panel. */
export function createSend({ h, byId, t, language, render, copyText, leave, titleOf }) {
  // The choices stay from one meeting to the next; the rest belongs to one hand-off.
  const picked = { workspaceId: '', agent: 'claude', task: 'todos' }
  let send = null

  const request = async (name, input, options) => {
    for (;;) {
      try {
        return await window.orca.plugin.request(name, input, options)
      } catch (error) {
        // Refused before it ran, so asking again cannot do anything twice.
        if (error?.code !== 'rate_limited') throw error
        await new Promise((resolve) => setTimeout(resolve, error.retryAfterMs ?? 1000))
      }
    }
  }

  const available = () => Boolean(window.orca?.plugin?.request)
  const agentOf = (id) => AGENT_LIST.find((agent) => agent.id === id)
  // "main" alone says nothing: the project and branch go with it.
  const nameOf = (workspace) =>
    [workspace.name, workspace.project, workspace.branch].filter((part, at, all) => part && all.indexOf(part) === at).join(' · ')

  function errorText({ code, detail }) {
    const known = ['stale', 'mismatch', 'badInput', 'noWorkspace', 'remote', 'network', 'missing', 'linkOutside', 'noFreeFolder', 'exists', 'changed', 'unreadable', 'writeFailed', 'tooLarge', 'incomplete']
    return t(known.includes(code) ? `err_${code}` : 'err_failed', detail || '')
  }

  // Shows the page again if it is still the one that asked.
  const update = (own, changes) => {
    if (send !== own) return
    Object.assign(own, changes)
    render()
    byId('heading')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }

  async function loadWorkspaces() {
    const own = send
    update(own, { workspaces: null, error: '' })
    try {
      const answer = await request('workspaces')
      if (!answer.ok) return update(own, { workspaces: [], error: errorText(answer) })
      const usable = answer.workspaces.filter((workspace) => !workspace.why)
      if (!usable.some((workspace) => workspace.id === picked.workspaceId)) {
        picked.workspaceId = usable.length === 1 ? usable[0].id : ''
      }
      update(own, { workspaces: answer.workspaces, truncated: answer.truncated })
    } catch (error) {
      console.error(error)
      update(own, { workspaces: [], error: errorText({ code: 'failed', detail: error?.code }) })
    }
  }

  function open(meeting) {
    send = { meeting, step: 'pick', workspaces: null, truncated: false, error: '', busy: false }
    if (available()) loadWorkspaces()
    else {
      send.workspaces = []
      send.error = t('needsDesktop')
      render()
    }
  }

  async function review() {
    const own = send
    if (own.busy) return
    own.busy = true
    own.error = ''
    render()
    const used = language()
    const choice = { ...picked }
    try {
      // The text on the page and the file are one and the same string, and the plugin's process is
      // told its fingerprint with the question where it would go.
      const content = recordText(own.meeting, translator(used), () => randomHex(4))
      const bytes = new TextEncoder().encode(content).length
      const plan = await request('plan', { ...choice, language: used, digest: sha256(content), bytes })
      if (!plan.ok) return update(own, { busy: false, error: errorText(plan) })
      update(own, { busy: false, step: 'confirm', plan, choice, content })
      const beat = setInterval(() => {
        if (send !== own || own.plan !== plan || own.step !== 'confirm') return clearInterval(beat)
        request('ping', { planId: plan.planId }).catch(() => {})
      }, PING_MS)
    } catch (error) {
      console.error(error)
      update(own, { busy: false, error: errorText({ code: 'failed', detail: error?.code }) })
    }
  }

  async function write(launch) {
    const own = send
    // One click at a time: the second of a double click finds this set.
    if (own.busy) return
    own.busy = true
    own.error = ''
    render()
    const { content, plan } = own
    const parts = pieces(content)
    const uploadId = randomHex(16)
    const progress = (text) => {
      const line = byId('send-progress')
      if (line && send === own) line.textContent = text
    }
    let asked = false
    try {
      for (let index = 0; index < parts.length; index++) {
        progress(t('sending', index + 1, parts.length))
        const answer = await request('upload', { uploadId, index, chunks: parts.length, text: parts[index] })
        if (!answer.ok) return update(own, { busy: false, error: errorText(answer) })
      }
      progress(t('writing'))
      asked = true
      const result = await request('save', { planId: plan.planId, uploadId, chunks: parts.length, launch }, { timeoutMs: 120000 })
      if (!result.ok) return update(own, { busy: false, error: errorText(result) })
      update(own, { busy: false, step: 'done', result, asked: launch })
    } catch (error) {
      console.error(error)
      // After the request to save, silence says nothing about what happened: no button to repeat it.
      if (asked) update(own, { busy: false, step: 'unknown' })
      else update(own, { busy: false, error: errorText({ code: 'failed', detail: error?.code }) })
    }
  }

  const back = (label, onclick) =>
    h('button', { type: 'button', class: 'link', id: 'back', onclick, disabled: send.busy }, label)
  const heading = (text) => h('h1', { tabindex: -1, id: 'heading' }, text)
  const problem = () => (send.error ? h('p', { class: 'warn', id: 'send-error', role: 'alert' }, send.error) : null)

  function choiceList(name, items, current, choose) {
    return h(
      'ul',
      { class: 'choices', id: name },
      items.map(({ value, label, note, disabled }) => {
        const input = h('input', {
          type: 'radio',
          name,
          value,
          disabled,
          onchange: () => choose(value)
        })
        input.checked = value === current
        return h(
          'li',
          {},
          h('label', { class: disabled ? 'check off' : 'check' }, input, h('span', {}, label, note ? h('span', { class: 'meta block' }, note) : null))
        )
      })
    )
  }

  function pickPage() {
    const { meeting, workspaces } = send
    const agents = h(
      'select',
      { id: 'agent', onchange: (event) => (picked.agent = event.target.value) },
      AGENT_LIST.map((agent) => h('option', { value: agent.id }, agent.name))
    )
    agents.value = picked.agent
    const next = h('button', { type: 'button', class: 'primary', id: 'review', onclick: review }, t('next'))
    next.disabled = !picked.workspaceId || send.busy
    return [
      back(t('backToMeeting'), leave),
      heading(t('pickTitle')),
      h('p', { class: 'muted' }, titleOf(meeting)),
      h('h2', {}, t('pickWorkspace')),
      workspaces === null ? h('p', { class: 'muted', id: 'loading' }, t('loadingWorkspaces')) : null,
      workspaces?.length === 0 && !send.error ? h('p', { class: 'muted' }, t('noWorkspaces')) : null,
      workspaces?.length
        ? choiceList(
            'workspace',
            workspaces.map((workspace) => ({
              value: workspace.id,
              label: nameOf(workspace),
              note: workspace.why ? `${t(`why_${workspace.why}`)} ${workspace.path}` : workspace.path,
              disabled: Boolean(workspace.why)
            })),
            picked.workspaceId,
            (value) => {
              picked.workspaceId = value
              next.disabled = false
            }
          )
        : null,
      send.truncated ? h('p', { class: 'muted' }, t('moreWorkspaces')) : null,
      problem(),
      available()
        ? h('div', { class: 'row' }, h('button', { type: 'button', id: 'reload', onclick: loadWorkspaces }, t('reload')))
        : null,
      h('h2', {}, t('pickAgent')),
      agents,
      h('h2', {}, t('pickTask')),
      choiceList(
        'task',
        TASK_LIST.map((task) => ({ value: task, label: t(`task_${task}`) })),
        picked.task,
        (value) => (picked.task = value)
      ),
      h('p', { class: 'muted' }, t('taskNote')),
      h('div', { class: 'row' }, next)
    ]
  }

  // A part that is closed until somebody wants it.
  const fold = (id, label, ...content) => h('details', { id }, h('summary', {}, label), ...content)

  // Short, with the two buttons always in sight: what decides the click first, the rest behind it.
  function confirmPage() {
    const { meeting, plan, content, choice, workspaces } = send
    const agent = agentOf(choice.agent)
    const workspace = workspaces.find((candidate) => candidate.id === choice.workspaceId)
    const provider = agent.andModels ? t('andModels', agent.provider) : agent.provider
    const size = [...content].length
    const area = h('textarea', { id: 'content', readonly: true, spellcheck: 'false', 'aria-label': t('contentTitle', size) })
    area.value = content
    const more = h('button', {
      type: 'button',
      class: 'link',
      id: 'more-content',
      'aria-controls': 'content',
      onclick: () => {
        send.full = !send.full
        sized()
      }
    })
    const sized = () => {
      area.classList.toggle('full', Boolean(send.full))
      more.setAttribute('aria-expanded', String(Boolean(send.full)))
      more.textContent = t(send.full ? 'showLessContent' : 'showAllContent')
    }
    sized()
    const notes = meeting.imported?.notes ?? []
    const unknown = unknownCount(meeting)
    const buttons = [
      h('button', { type: 'button', class: 'primary', id: 'save-launch', disabled: send.busy, onclick: () => write(true) }, t('saveAndLaunch')),
      h('button', { type: 'button', id: 'save-only', disabled: send.busy, onclick: () => write(false) }, t('saveOnly'))
    ]
    return [
      back(t('backToPick'), () => {
        send.step = 'pick'
        send.error = ''
        render()
      }),
      heading(t('confirmTitle')),
      h('p', { id: 'summary-line' }, t('summaryLine', nameOf(workspace), agent.name, provider, t(`task_${choice.task}`))),
      h(
        'div',
        { class: 'warn', id: 'full-access' },
        h('p', {}, h('b', {}, `${t('fullAccessTitle')}${language() === 'en' ? '.' : '。'}`), language() === 'en' ? ' ' : '', t('fullAccessShort')),
        fold('full-access-more', t('more'), h('p', {}, t('fullAccessMore')))
      ),
      h('p', { id: 'provider' }, t('toService', provider), language() === 'en' ? ' ' : '', t('savedOnlyStays')),
      h('p', { class: 'path', id: 'file-path' }, `${plan.folder}/${plan.name}`),
      fold('about-folder', t('aboutFolder'), h('p', { class: 'muted', id: 'ignored' }, t(plan.isNew ? 'ignoredNew' : 'ignoredOurs'))),
      plan.skipped.length ? h('p', { class: 'warn', id: 'skipped-folders' }, t('skippedFolders', plan.skipped.join(', '))) : null,
      meeting.imported
        ? h(
            'p',
            { id: 'confirm-speakers' },
            speakersOf(meeting).length ? t('speakers', speakersOf(meeting)) : t('noSpeakerRead'),
            unknown ? [' ', h('span', { class: 'block' }, t('unknownPassages', unknown))] : null
          )
        : null,
      unmarkedMatters(meeting) ? h('p', { class: 'muted', id: 'confirm-unmarked' }, t('unmarkedTurn')) : null,
      notes.length
        ? h(
            'div',
            { class: 'warn' },
            fold('confirm-notes', t('importNotesCount', notes.length), h('ul', {}, notes.map((note) => h('li', {}, noteText(note, t)))))
          )
        : null,
      h('h2', {}, t('contentTitle', size)),
      area,
      more,
      fold('told', t('promptTitle'), h('p', { class: 'path text', id: 'prompt' }, plan.prompt)),
      h(
        'div',
        { class: 'actions' },
        problem(),
        h('p', { class: 'muted', id: 'send-progress', role: 'status' }),
        h('p', { class: 'warn', id: 'busy-note', role: 'alert', hidden: true }, t('busyWriting')),
        h('div', { class: 'row' }, buttons)
      )
    ]
  }

  function donePage() {
    const { result, choice, asked, workspaces } = send
    const agent = agentOf(choice.agent)
    const workspace = workspaces.find((candidate) => candidate.id === choice.workspaceId)
    const copied = h('p', { class: 'muted', id: 'copied', role: 'status' })
    const sentence = h('p', { class: 'path text', id: 'sentence' }, result.sentence)
    const what = result.launched
      ? h('p', { id: 'launched' }, t('launched', agent.name, workspace ? nameOf(workspace) : ''))
      : asked
        ? h('p', { class: 'warn', id: 'launch-failed' }, t('launchFailed', agent.name, result.launchError ?? ''))
        : h('p', { id: 'not-launched' }, t('notLaunched'))
    return [
      back(t('backFromDone'), leave),
      heading(t('savedTitle')),
      h('p', { class: 'path', id: 'file-path' }, result.file),
      what,
      sentence,
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            class: result.launched ? '' : 'primary',
            id: 'copy-sentence',
            onclick: () => {
              copied.textContent = copyText(result.sentence) ? t('sentenceCopied') : t('copyFailed')
            }
          },
          t('copySentence')
        )
      ),
      copied
    ]
  }

  const unknownPage = () => [
    back(t('backFromDone'), leave),
    heading(t('pickTitle')),
    h('p', { class: 'warn', id: 'no-answer', role: 'alert' }, t('noAnswer')),
    h('p', { class: 'path' }, send.plan.file)
  ]

  return {
    open,
    meeting: () => send?.meeting,
    busy: () => Boolean(send?.busy),
    refused: () => byId('busy-note')?.removeAttribute('hidden'),
    page: () => ({ pick: pickPage, confirm: confirmPage, done: donePage, unknown: unknownPage })[send.step]()
  }
}
