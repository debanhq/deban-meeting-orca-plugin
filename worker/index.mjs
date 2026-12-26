// The plugin's background process. It writes a file or starts an agent only when the panel asks
// after the person clicked, checks everything the panel says, opens no connection and logs nothing
// about a meeting.
//
// What the person confirmed is remembered here with a fingerprint of the content, and only that is
// written. Orca may stop this process after five idle minutes, which forgets it: the panel says it is
// still looking while the page is open, and a forgotten confirmation is refused.
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { LANGUAGES, TASKS, promptFor } from './prompt.mjs'
import { StoreError, isNetworkPath, planDestination, writeRecord } from './store.mjs'

export const AGENTS = ['claude', 'codex', 'antigravity', 'copilot', 'cursor']
export const MAX_BYTES = 10 * 1024 * 1024
export const MAX_CHUNKS = 1024

const ID = /^[a-z0-9]{16,64}$/

function check(condition) {
  if (!condition) throw new StoreError('badInput')
}

const local = (workspace) => workspace.hostId === null || workspace.hostId === 'local'
const reachable = (workspace) =>
  !local(workspace) ? 'remote' : isNetworkPath(workspace.path) ? 'network' : ''

const failure = (error) => ({
  ok: false,
  code: error instanceof StoreError ? error.code : 'failed',
  detail: error instanceof StoreError ? error.detail : String(error?.code ?? error?.name ?? '')
})

export function handlers(host, { now = () => new Date() } = {}) {
  const plans = new Map()
  const uploads = new Map()
  // One click, one result: a second request for the same upload gets the answer of the first.
  const runs = new Map()

  async function workspaceOf(id) {
    check(typeof id === 'string' && id.length > 0 && id.length <= 1024)
    const { workspaces } = await host.call('workspace.list')
    const workspace = workspaces.find((candidate) => candidate.id === id)
    if (!workspace) throw new StoreError('noWorkspace')
    const why = reachable(workspace)
    if (why) throw new StoreError(why)
    return workspace
  }

  function choices(input) {
    check(AGENTS.includes(input?.agent) && TASKS.includes(input.task) && LANGUAGES.includes(input.language))
    return input
  }

  const relative = (folder, name) => `${folder}/${name}`

  async function save({ planId, uploadId, chunks, launch }) {
    check(typeof launch === 'boolean')
    const plan = plans.get(planId)
    if (!plan) throw new StoreError('stale')
    const upload = uploads.get(uploadId)
    if (!upload || upload.chunks !== chunks || upload.parts.size !== chunks) throw new StoreError('incomplete')
    const content = Array.from({ length: chunks }, (_, at) => upload.parts.get(at)).join('')
    const same = Buffer.byteLength(content) === plan.bytes && createHash('sha256').update(content, 'utf8').digest('hex') === plan.digest
    if (!same) throw new StoreError('mismatch')
    const { agent, task, language, folder, name } = plan
    const workspace = await workspaceOf(plan.workspaceId)
    const file = await writeRecord(workspace.path, folder, name, content)
    uploads.delete(uploadId)
    // One confirmation writes one file.
    plans.delete(planId)
    const sentence = promptFor(file, task, language)
    const saved = { ok: true, file, launched: false, sentence }
    if (!launch) return saved
    try {
      await host.call('agent.launch', {
        workspaceId: workspace.id,
        agent,
        prompt: promptFor(relative(folder, name), task, language)
      })
    } catch (error) {
      // The file is there. The person is told where, and what to do.
      return { ...saved, launchError: String(error?.message ?? error?.code ?? '').slice(0, 300) }
    }
    return { ...saved, launched: true }
  }

  const answered = (run) => async (input) => {
    try {
      return await run(input)
    } catch (error) {
      return failure(error)
    }
  }

  return {
    workspaces: answered(async () => {
      const { workspaces, truncated } = await host.call('workspace.list')
      return {
        ok: true,
        truncated,
        workspaces: workspaces.map((workspace) => ({
          id: workspace.id,
          name: workspace.name,
          project: workspace.project ?? '',
          branch: workspace.branch ?? '',
          path: workspace.path,
          why: reachable(workspace)
        }))
      }
    }),

    // Looks only: where the file would go and what the agent would be told. What the person is about
    // to confirm is noted with the fingerprint of the content.
    plan: answered(async (input) => {
      const { agent, task, language } = choices(input)
      const { digest, bytes } = input
      check(typeof digest === 'string' && /^[0-9a-f]{64}$/.test(digest))
      check(Number.isInteger(bytes) && bytes > 0)
      if (bytes > MAX_BYTES) throw new StoreError('tooLarge')
      const workspace = await workspaceOf(input.workspaceId)
      const { folder, name, file, isNew, skipped } = await planDestination(workspace.path, now())
      const planId = randomBytes(16).toString('hex')
      while (plans.size >= 20) plans.delete(plans.keys().next().value)
      plans.set(planId, { workspaceId: workspace.id, agent, task, language, folder, name, digest, bytes })
      return {
        ok: true,
        planId,
        agent,
        folder,
        name,
        file,
        isNew,
        skipped,
        ignoreFile: path.join(path.dirname(file), '.gitignore'),
        prompt: promptFor(relative(folder, name), task, language),
        sentence: promptFor(file, task, language)
      }
    }),

    // Asked while the page that asks for the click is open, so that the process is not idle.
    ping: answered(async (input) => ({ ok: true, known: plans.has(input?.planId) })),

    // The record arrives in pieces, because one panel message holds 64 KiB.
    upload: answered(async (input) => {
      const { uploadId, index, chunks, text } = input ?? {}
      check(typeof uploadId === 'string' && ID.test(uploadId))
      check(Number.isInteger(chunks) && chunks >= 1 && chunks <= MAX_CHUNKS)
      check(Number.isInteger(index) && index >= 0 && index < chunks)
      check(typeof text === 'string' && !text.includes('\u0000'))
      let upload = uploads.get(uploadId)
      if (!upload) {
        // Two are kept: the one being sent and one that was left behind.
        while (uploads.size >= 2) uploads.delete(uploads.keys().next().value)
        upload = { chunks, parts: new Map(), bytes: 0 }
        uploads.set(uploadId, upload)
      }
      check(upload.chunks === chunks)
      upload.bytes += Buffer.byteLength(text) - Buffer.byteLength(upload.parts.get(index) ?? '')
      if (upload.bytes > MAX_BYTES) {
        uploads.delete(uploadId)
        throw new StoreError('tooLarge')
      }
      upload.parts.set(index, text)
      return { ok: true }
    }),

    save: answered(async (input) => {
      check(typeof input?.planId === 'string' && ID.test(input.planId))
      check(typeof input.uploadId === 'string' && ID.test(input.uploadId))
      // By confirmation, so that a second click gets the answer of the first and does nothing more.
      const { planId } = input
      let run = runs.get(planId)
      if (!run) {
        run = save(input)
        runs.set(planId, run)
        // A refusal wrote nothing, so it may be asked again.
        run.catch(() => runs.delete(planId))
      }
      return run
    })
  }
}

export default async function activate(orca) {
  for (const [name, handler] of Object.entries(handlers(orca.host))) orca.panels.handle(name, handler)
}
