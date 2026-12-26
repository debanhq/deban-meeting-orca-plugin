// Writes one meeting record into a workspace, and nothing anywhere else. No other program is run.
import { randomBytes } from 'node:crypto'
import { link, lstat, mkdir, open, readdir, readFile, realpath, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'

export const FOLDER = 'meeting-records'
export const FOLDERS = [FOLDER, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${FOLDER}-${n}`)]
export const IGNORE_TEXT =
  "# Made by the Deban Meeting plugin for Orca. Git leaves this folder's files alone.\n*\n"
export const NAME_PATTERN = /^meeting-\d{8}-\d{6}(-[2-9])?\.md$/

export class StoreError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.code = code
    this.detail = detail
  }
}

/** A path on another machine or inside WSL, which this plugin does not write to. */
export const isNetworkPath = (text) => /^(\\\\|\/\/)/.test(text)

// Case does not tell two names apart on the usual disks of macOS and Windows.
const same = (a, b) =>
  process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase()

const inside = (root, target) => {
  const relative = path.relative(root, target)
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

const stats = async (target) => {
  try {
    return await lstat(target)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new StoreError('unreadable', error.code)
  }
}

/** The real folder of the workspace. A link on the way to the workspace itself is followed. */
export async function rootOf(workspacePath) {
  if (isNetworkPath(workspacePath)) throw new StoreError('network')
  if (!path.isAbsolute(workspacePath)) throw new StoreError('missing')
  let root
  try {
    root = await realpath(workspacePath)
  } catch (error) {
    throw new StoreError('missing', error.code)
  }
  if (isNetworkPath(root)) throw new StoreError('network')
  if (!(await stats(root))?.isDirectory()) throw new StoreError('missing')
  return root
}

/**
 * 'absent', 'ours' (made by this plugin and still marked so) or 'foreign' (somebody else's: left as
 * it is). A link that leads out of the workspace is refused outright.
 */
export async function folderState(root, folder) {
  const target = path.join(root, folder)
  const found = await stats(target)
  if (!found) return 'absent'
  if (found.isSymbolicLink()) {
    const leads = await realpath(target).catch(() => null)
    if (leads === null || !inside(root, leads)) throw new StoreError('linkOutside', folder)
    return 'foreign'
  }
  if (!found.isDirectory()) return 'foreign'
  // Windows can redirect a folder in ways lstat does not call a link.
  const real = await realpath(target).catch(() => null)
  if (real === null || !inside(root, real)) throw new StoreError('linkOutside', folder)
  if (!same(real, target)) return 'foreign'
  const ignore = path.join(target, '.gitignore')
  const mark = await stats(ignore)
  // The size is looked at first, so that somebody else's large file is not read.
  if (!mark?.isFile() || mark.size > 2 * IGNORE_TEXT.length) return 'foreign'
  return (await readFile(ignore, 'utf8')).replace(/\r\n/g, '\n') === IGNORE_TEXT ? 'ours' : 'foreign'
}

const two = (n) => String(n).padStart(2, '0')
export const fileName = (date) =>
  `meeting-${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-` +
  `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}.md`

/**
 * Where the record would go. Writes nothing. The name is made from the time of saving alone: nothing
 * from the meeting or from the chosen file is in it.
 */
export async function planDestination(workspacePath, now = new Date()) {
  const root = await rootOf(workspacePath)
  const skipped = []
  for (const folder of FOLDERS) {
    const state = await folderState(root, folder)
    if (state === 'foreign') {
      skipped.push(folder)
      continue
    }
    const base = fileName(now)
    for (let n = 1; n <= 9; n++) {
      const name = n === 1 ? base : base.replace(/\.md$/, `-${n}.md`)
      if (await stats(path.join(root, folder, name))) continue
      return { folder, name, file: path.join(root, folder, name), isNew: state === 'absent', skipped }
    }
    throw new StoreError('exists')
  }
  throw new StoreError('noFreeFolder')
}

// The whole content into a new file, flushed to the disk, or no file.
async function fill(target, content) {
  let handle
  try {
    handle = await open(target, 'wx', 0o600)
  } catch (error) {
    throw new StoreError(error.code === 'EEXIST' ? 'exists' : 'writeFailed', error.code)
  }
  try {
    await handle.writeFile(content, 'utf8')
    await handle.sync().catch((error) => {
      // Some file systems cannot flush; any other failure means the content may not be there.
      if (!['EINVAL', 'ENOTSUP', 'ENOSYS', 'EPERM'].includes(error.code)) throw error
    })
    await handle.close()
  } catch (error) {
    await handle.close().catch(() => {})
    await unlink(target).catch(() => {})
    throw new StoreError('writeFailed', error.code)
  }
}

// Creates a file that is not there yet, whole at once: written under a passing name, then given its
// own by a link, which fails on anything already by that name. A stop in between leaves no half file.
async function createNew(target, content) {
  const passing = path.join(path.dirname(target), `.${path.basename(target)}.${randomBytes(6).toString('hex')}.part`)
  await fill(passing, content)
  try {
    await link(passing, target)
  } catch (error) {
    if (error.code === 'EEXIST') throw new StoreError('exists', error.code)
    // Disks without links (FAT, some shares): written in place, still never over another file.
    await fill(target, content)
  } finally {
    await unlink(passing).catch(() => {})
  }
}

// What a write leaves behind when the process is ended in the middle of it: the passing name above.
const LEFTOVER = /^\.(\.gitignore|meeting-\d{8}-\d{6}(-[2-9])?\.md)\.[0-9a-f]{12}\.part$/
// Younger than this, it may be a write that is still going on.
const LEFTOVER_AGE = 10 * 60 * 1000

// Only in a folder of the plugin's own, only files under its own passing names.
async function sweep(directory) {
  for (const name of await readdir(directory).catch(() => [])) {
    if (!LEFTOVER.test(name)) continue
    const target = path.join(directory, name)
    const found = await lstat(target).catch(() => null)
    if (found?.isFile() && Date.now() - found.mtimeMs > LEFTOVER_AGE) await unlink(target).catch(() => {})
  }
}

/**
 * Writes `content` to the destination the person confirmed: `folder` and `name` as `planDestination`
 * gave them. Returns the file's full path. What this call made is taken away again if it fails.
 */
export async function writeRecord(workspacePath, folder, name, content) {
  if (!FOLDERS.includes(folder) || !NAME_PATTERN.test(name)) throw new StoreError('badInput')
  const root = await rootOf(workspacePath)
  const directory = path.join(root, folder)
  const ignore = path.join(directory, '.gitignore')
  let state = await folderState(root, folder)
  // Not the folder that was confirmed any more: the person looks at the new destination first.
  if (state === 'foreign') throw new StoreError('changed')
  let made = false
  try {
    if (state === 'absent') {
      try {
        await mkdir(directory)
      } catch (error) {
        throw new StoreError(error.code === 'EEXIST' ? 'changed' : 'writeFailed', error.code)
      }
      made = true
      // Before the record, so that git never sees the record unignored.
      await createNew(ignore, IGNORE_TEXT)
      state = await folderState(root, folder)
      if (state !== 'ours') throw new StoreError('changed')
    }
    await sweep(directory)
    const file = path.join(directory, name)
    await createNew(file, content)
    // The folder may have been swapped for a link between the look and the writing.
    const real = await realpath(file).catch(() => null)
    if (real === null || !same(real, file)) {
      await unlink(file).catch(() => {})
      throw new StoreError('linkOutside', folder)
    }
    return file
  } catch (error) {
    if (made) {
      // rmdir takes an empty folder only, so nothing of anybody else's can go with it.
      if ((await readFile(ignore, 'utf8').catch(() => null)) === IGNORE_TEXT) await unlink(ignore).catch(() => {})
      await rmdir(directory).catch(() => {})
    }
    throw error
  }
}
