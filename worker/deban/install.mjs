// Deban Meeting fetched by this plugin: the one release written into it, only after the person asked.
// What arrives must have the size and checksum written here and carry the developer's signature and
// Apple's notarization, or it is deleted unopened. It lives in the plugin's own folder; clearing it
// takes that away and nothing of anybody's own copy or meetings.
// The only programs run are macOS's own hdiutil, ditto, codesign, spctl, lsof and mdfind.
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, rmdir, stat, statfs, unlink, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import path from 'node:path'
import { BUILD } from './build.mjs'
import { DebanError } from './client.mjs'
import { appPlaces, findApp, REQUIREMENT, supportFolder } from './machine.mjs'

// The download, the unpacked app and the speech models, with room to spare.
export const NEEDED_BYTES = 2_500_000_000
const MAX_HOPS = 5
// Passing names of this module's own, left over only where a download was cut off.
// Deban's program that agents start to look up meetings, inside its app.
const QUERY_PROGRAM = path.join('Contents', 'Resources', 'backend', 'approot', 'app', 'agent_mcp.pyc')
const LEFTOVER = /^\.(download|mount|staging|old)-[0-9a-f]{16}(\.dmg)?$/
// Deban's models, inside its models folder, and the files each is made of (its app/models.py): the
// speech model, and the one that tells voices apart, fetched only for those who agreed to that.
// Only these names are ever removed, never a folder with anything else in it.
export const SPEECH_MODEL = 'Systran--faster-whisper-small'
export const VOICE_MODEL = 'speechbrain--spkrec-ecapa-voxceleb'
export const MODEL_FILES = Object.freeze({
  [SPEECH_MODEL]: Object.freeze(['config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt']),
  [VOICE_MODEL]: Object.freeze(['hyperparams.yaml', 'embedding_model.ckpt', 'mean_var_norm_emb.ckpt', 'classifier.ckpt', 'label_encoder.txt'])
})
// What only the app's window writes, in Deban's data folder beside the models: the person has used
// it here themselves, from wherever it was run.
const WINDOW_WRITES = ['consent.json', 'ai-connection.json', 'profile.yaml', 'glossary.txt']
// An app every Mac has where apps are put: Spotlight that does not find it cannot say what else is there.
const SPOTLIGHT_PROBE = 'com.apple.Safari'
export const SPOTLIGHT_MS = 10_000
// Each as it is kept, as it is while it comes, and Deban's note that all of them are there.
const namesOf = (model) => [...MODEL_FILES[model].flatMap((name) => [name, `${name}.part`]), '.complete']

export const runBoth = (program, args, env = {}, timeout = 300_000) =>
  new Promise((resolve, reject) =>
    execFile(program, args, { timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } }, (error, stdout, stderr) =>
      error ? reject(Object.assign(error, { stdout })) : resolve(`${stdout}${stderr}`))
  )

// lsof without a locale writes every byte outside ASCII as \xNN.
const unescaped = (line) =>
  line.replace(/(?:\\x[0-9a-f]{2})+/g, (bytes) => Buffer.from(bytes.replaceAll('\\x', ''), 'hex').toString())

export function createInstaller({
  release = BUILD.release,
  root = supportFolder(),
  models = path.join(userInfo().homedir, ...BUILD.models),
  others = () => appPlaces().filter((place) => !place.startsWith(supportFolder() + path.sep)),
  fetching = fetch,
  run = runBoth,
  freeBytes = async (folder) => {
    const { bavail, bsize } = await statfs(folder)
    return bavail * bsize
  }
} = {}) {
  const home = path.join(root, 'app')
  const app = path.join(home, BUILD.appName)

  const exists = async (target) => Boolean(await stat(target).catch(() => null))

  // The process numbers, one for each program file of the app that lsof lists as running (0 where it
  // names none), or null where the list cannot be trusted.
  async function programs(fields) {
    let open
    try {
      open = String(await run('/usr/sbin/lsof', ['-nP', '-d', 'txt', fields], { LC_ALL: 'en_US.UTF-8' }))
    } catch (error) {
      // A list that ends with a complaint (an exit number) is still a list.
      open = String(error?.stdout ?? '')
      if (!open || typeof error?.code !== 'number') return null
    }
    const found = []
    let pid = 0
    for (const line of open.split('\n')) {
      if (/^p\d+$/.test(line)) pid = Number(line.slice(1))
      else if (unescaped(line).startsWith(`n${app}${path.sep}`)) found.push(pid)
    }
    return found
  }
  const commandOf = async (pid) => String(await run('/bin/ps', ['-ww', '-o', 'command=', '-p', String(pid)], { LC_ALL: 'en_US.UTF-8' }).catch(() => '')).trim()
  // Started by an agent with this file of the app's as its program.
  const isQuery = (command) => {
    const program = path.join(app, QUERY_PROGRAM)
    return command.includes(`${program} `) || command.endsWith(program)
  }

  async function detach(mount) {
    await run('/usr/bin/hdiutil', ['detach', mount, '-force']).catch(() => {})
  }

  // The models are kept where a Deban the person installed keeps its own, so one is this plugin's
  // to remove only where all of this holds: its folder was not there when the plugin downloaded
  // Deban, that is written down here, no other Deban is seen, Spotlight can say so, and nothing
  // shows that the person has used the app themselves. In any doubt it is taken as shared and stays.
  const marker = path.join(root, 'models-are-ours')

  async function ours() {
    try {
      const kept = JSON.parse(await readFile(marker, 'utf8')).models
      return Object.keys(MODEL_FILES).filter((model) => kept.includes(model))
    } catch {
      return []
    }
  }

  const spotlight = async (id) =>
    String(await run('/usr/bin/mdfind', [`kMDItemCFBundleIdentifier == '${id}'`], {}, SPOTLIGHT_MS)).split('\n').filter(Boolean)

  /**
   * 'app' where a Deban the person has of their own is on this Mac, where one is usually put or
   * anywhere Spotlight knows of; 'unknown' where Spotlight cannot say; '' where there is none.
   */
  async function otherDeban() {
    if (await findApp(others())) return 'app'
    try {
      if (!(await spotlight(SPOTLIGHT_PROBE)).some((line) => line.endsWith('/Safari.app'))) return 'unknown'
      const own = `${root}${path.sep}`.normalize()
      const found = await spotlight(BUILD.appId)
      return found.some((line) => !line.normalize().startsWith(own) && !line.includes('/.Trash/')) ? 'app' : ''
    } catch {
      return 'unknown' // failed, or too long about it
    }
  }

  // One that is not there now may still be: on a disk not attached, or run from its source.
  async function usedByPerson() {
    const data = path.dirname(models)
    for (const name of WINDOW_WRITES) {
      if (await lstat(path.join(data, name)).then(() => true, (error) => error.code !== 'ENOENT')) return true
    }
    let settings
    try {
      settings = await readFile(path.join(data, 'config.json'), 'utf8')
    } catch (error) {
      return error.code !== 'ENOENT'
    }
    try {
      return JSON.parse(settings).desktop_onboarded === true // the first-run page, finished in its window
    } catch {
      return true
    }
  }

  // What is there of a model, by the names it is made of. A folder reached through a link, at any
  // level, is somebody's arrangement, and so is a file that is one: nothing of it is counted or removed.
  async function filesOf(model) {
    const folder = path.join(models, model)
    const real = await realpath(folder).catch(() => null)
    if (real === null || real.normalize() !== path.resolve(folder).normalize()) return []
    if (!(await lstat(folder).catch(() => null))?.isDirectory()) return []
    const found = []
    for (const name of namesOf(model)) {
      const target = path.join(folder, name)
      const entry = await lstat(target).catch(() => null)
      if (entry?.isFile()) found.push({ target, size: entry.size })
    }
    return found
  }

  /** The models that may go with the download, what they take, and why the others stay. */
  async function modelsNow() {
    const other = await otherDeban()
    // A Deban of the person's own may use what is there from now on, also after it is gone again.
    if (other === 'app') await rm(marker, { force: true }).catch(() => {})
    const shared = other || ((await usedByPerson()) ? 'used' : '')
    const mine = shared || !(await exists(app)) ? [] : await ours()
    const going = []
    let goingBytes = 0
    let stayingBytes = 0
    for (const model of Object.keys(MODEL_FILES)) {
      const files = await filesOf(model)
      const bytes = files.reduce((sum, file) => sum + file.size, 0)
      if (mine.includes(model) && bytes) {
        going.push({ model, files })
        goingBytes += bytes
      } else stayingBytes += bytes
    }
    return { going, goingBytes, stayingBytes, why: stayingBytes ? shared || 'before' : '' }
  }

  // Written when Deban is put in place: of the models, those with nothing where they will be are
  // the ones it is going to fetch for this plugin.
  async function noteModels() {
    if ((await otherDeban()) === 'app') return rm(marker, { force: true })
    const mine = new Set(await ours())
    for (const model of Object.keys(MODEL_FILES)) {
      const there = await lstat(path.join(models, model)).then(() => true, (error) => error.code !== 'ENOENT')
      if (!there) mine.add(model)
    }
    await writeFile(marker, JSON.stringify({ models: [...mine] }), { mode: 0o600 })
  }

  async function sizeOf(folder) {
    let total = 0
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      const target = path.join(folder, entry.name)
      if (entry.isDirectory()) total += await sizeOf(target)
      else if (entry.isFile()) total += (await stat(target).catch(() => ({ size: 0 }))).size
    }
    return total
  }

  // Only under this module's own passing names.
  async function sweep() {
    for (const name of await readdir(root).catch(() => [])) {
      if (!LEFTOVER.test(name)) continue
      const target = path.join(root, name)
      if (name.startsWith('.mount-')) await detach(target)
      // Cut off while one app was taking another's place: with none in place, the old one goes back.
      if (name.startsWith('.old-') && !(await exists(app))) {
        await mkdir(home, { recursive: true, mode: 0o700 }).catch(() => {})
        await rename(target, app).catch(() => {})
        continue
      }
      await rm(target, { recursive: true, force: true }).catch(() => {})
    }
  }

  // Every step of the way over https, wherever it is sent on to.
  async function request(signal) {
    let address = release.url
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      if (new URL(address).protocol !== 'https:') throw new DebanError('insecure')
      const response = await fetching(address, { redirect: 'manual', signal })
      if (response.status === 200 && response.body) return response
      const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
      if (!next) throw new DebanError('unavailable', response.status)
      address = new URL(next, address).href
    }
    throw new DebanError('unavailable')
  }

  async function fetchTo(file, signal, progress) {
    const response = await request(signal)
    const hash = createHash('sha256')
    const handle = await open(file, 'wx', 0o600)
    let done = 0
    try {
      for await (const chunk of response.body) {
        done += chunk.length
        if (done > release.size) throw new DebanError('checksum')
        hash.update(chunk)
        await handle.writeFile(chunk)
        progress(done, release.size)
      }
    } finally {
      await handle.close()
    }
    if (done !== release.size || hash.digest('hex') !== release.sha256) throw new DebanError('checksum')
  }

  async function checked(found) {
    try {
      await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', `-R=${REQUIREMENT}`, found])
      const verdict = await run('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=4', found])
      if (!/source=Notarized Developer ID/.test(verdict)) throw new DebanError('signature')
    } catch {
      throw new DebanError('signature')
    }
    const plist = await readFile(path.join(found, 'Contents', 'Info.plist'), 'utf8').catch(() => '')
    const entry = (key) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1]
    if (entry('CFBundleIdentifier') !== BUILD.appId || entry('CFBundleShortVersionString') !== release.version) {
      throw new DebanError('notDeban')
    }
  }

  return {
    /** What a click would download, or null while there is nothing published to name. */
    offer: () =>
      release.size && release.sha256
        ? { version: release.version, bytes: release.size, modelBytes: BUILD.modelBytes, host: new URL(release.url).host }
        : null,

    /** Whether the person has let agents look up meetings: Deban's own switch, read from its settings. */
    async agentOn() {
      try {
        return JSON.parse(await readFile(path.join(path.dirname(models), 'config.json'), 'utf8')).agent_access === true
      } catch {
        return false
      }
    },

    /** Whether there is something of this plugin's to clear. */
    present: () => exists(app),

    /** What a download that was cut off left. */
    sweep,

    /**
     * Whether any program of the downloaded app is running, whether or not it listens. The program
     * an agent has started to look up meetings is not one: it records nothing and holds nothing that
     * would be lost, so it neither keeps the app from being changed nor is ever ended.
     */
    async running() {
      if (!(await exists(app))) return false
      const found = await programs('-Fpn')
      // A list cut short, or none at all, says nothing: then nothing is removed.
      if (!found) return true
      for (const pid of found) {
        if (!(pid > 1) || !isQuery(await commandOf(pid))) return true
      }
      return false
    },

    /** The programs of the downloaded app that are running, each with its command line. */
    async processes() {
      const found = await programs('-Fpn')
      const all = await Promise.all([...new Set(found ?? [])].filter((pid) => pid > 1).map(async (pid) => ({ pid, command: await commandOf(pid) })))
      return all.filter(({ command }) => !isQuery(command))
    },

    /** The process of the run the person has opened, as the app noted it, or 0. */
    async openedByPerson() {
      return Number((await readFile(path.join(root, 'opened-by-person'), 'utf8').catch(() => '')).trim()) || 0
    },

    /**
     * What the app says is not yet written: '' for nothing; 'busy', also on disk, so that it may be
     * told to end though not made to; 'memory', in memory alone, so that it is not even told to.
     */
    async unwritten() {
      if (!(await exists(path.join(root, 'unwritten')))) return ''
      return (await exists(path.join(root, 'recoverable'))) ? 'busy' : 'memory'
    },

    /** Whether Deban, started, is still waiting for an earlier run to finish writing. */
    async waiting() {
      const pid = Number((await readFile(path.join(root, 'waiting'), 'utf8').catch(() => '')).trim())
      if (!(pid > 1)) return false
      try {
        process.kill(pid, 0)
        return true
      } catch (error) {
        // Not allowed to signal it: it is there.
        return error.code === 'EPERM'
      }
    },

    /**
     * For the question before clearing: how large each thing is, whether models may go, and why any
     * stay ('app': a Deban of the person's own is here; 'unknown': Spotlight cannot say; 'used': the
     * person has used the app themselves; 'before': not known to be the plugin's).
     */
    async sizes() {
      const { going, goingBytes, stayingBytes, why } = await modelsNow()
      const models = going.length > 0
      return { appBytes: await sizeOf(home), modelBytes: models ? goingBytes : stayingBytes, models, why }
    },

    /** The downloaded copy's own path, to tell it from the person's own. */
    path: app,

    // `before` runs once the new app is checked and before it takes the old one's place: thrown
    // from there, nothing is changed.
    async download({ signal, progress = () => {}, before } = {}) {
      if (!release.size || !release.sha256) throw new DebanError('unavailable')
      await mkdir(root, { recursive: true, mode: 0o700 })
      await sweep()
      if ((await freeBytes(root)) < NEEDED_BYTES) throw new DebanError('noSpace')
      const tag = () => randomBytes(8).toString('hex')
      const image = path.join(root, `.download-${tag()}.dmg`)
      const mount = path.join(root, `.mount-${tag()}`)
      const staging = path.join(root, `.staging-${tag()}`)
      try {
        try {
          await fetchTo(image, signal, progress)
        } catch (error) {
          if (error instanceof DebanError) throw error
          throw new DebanError(signal?.aborted ? 'aborted' : error.code === 'ENOSPC' ? 'noSpace' : 'offline')
        }
        await mkdir(mount, { mode: 0o700 })
        await mkdir(staging, { mode: 0o700 })
        const copy = path.join(staging, BUILD.appName)
        await run('/usr/bin/hdiutil', ['attach', image, '-nobrowse', '-noautoopen', '-readonly', '-mountpoint', mount])
        try {
          await run('/usr/bin/ditto', [path.join(mount, BUILD.appName), copy])
        } finally {
          await detach(mount)
        }
        await checked(copy)
        if (signal?.aborted) throw new DebanError('aborted')
        await before?.()
        if (signal?.aborted) throw new DebanError('aborted')
        await mkdir(home, { recursive: true, mode: 0o700 })
        // The one in place is set aside, not removed, until the new one is there.
        const old = path.join(root, `.old-${tag()}`)
        const had = await exists(app)
        if (had) await rename(app, old)
        try {
          await rename(copy, app)
        } catch (error) {
          if (had) await rename(old, app)
          throw error
        }
        await rm(old, { recursive: true, force: true }).catch(() => {})
        await noteModels().catch(() => {}) // not written down, they are taken as shared
        return app
      } finally {
        await rm(image, { force: true }).catch(() => {})
        await rm(staging, { recursive: true, force: true }).catch(() => {})
        await rm(mount, { recursive: true, force: true }).catch(() => {})
      }
    },

    /**
     * Takes away the downloaded app, and, if asked, the models that are the plugin's own: file by
     * file, and a folder only once it is empty. Meetings, recordings and settings are Deban's and stay.
     */
    async clear({ models: alsoModels = false } = {}) {
      const going = alsoModels ? (await modelsNow()).going : []
      await sweep()
      await rm(home, { recursive: true, force: true })
      for (const { model, files } of going) {
        for (const file of files) await unlink(file.target).catch((error) => { if (error.code !== 'ENOENT') throw error })
        await rmdir(path.join(models, model)).catch(() => {}) // something else is in it, and stays
      }
      return { removedModels: going.length > 0 }
    }
  }
}
