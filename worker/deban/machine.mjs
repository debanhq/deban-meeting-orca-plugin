// Whether this computer can record, where Deban Meeting is on it, starting it, and making sure that
// what answers on the port is Deban. The only programs run are macOS's own open, lsof and codesign.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { cpus, release, userInfo } from 'node:os'
import path from 'node:path'
import { BUILD } from './build.mjs'

export const MIN_VERSION = BUILD.minVersion
export const REQUIREMENT = `anchor apple generic and certificate leaf[subject.OU] = "${BUILD.team}"`

/** '' when recording can work here, or why not: windows, linux, intel, oldMac. */
export function unsupported({ platform = process.platform, system = release(), processor = cpus()[0]?.model ?? '' } = {}) {
  // Windows comes later.
  if (platform === 'win32') return 'windows'
  if (platform !== 'darwin') return 'linux'
  // The processor's name, not the process's kind: an Intel build under Rosetta is still Apple silicon.
  if (!processor.startsWith('Apple')) return 'intel'
  // Darwin 24 is macOS 15.
  return Number(system.split('.')[0]) >= 24 ? '' : 'oldMac'
}

export const supportFolder = () => path.join(userInfo().homedir, 'Library', 'Application Support', BUILD.support)

/** The person's own copies first, then the one this plugin downloaded. */
export const appPlaces = () => [
  path.join('/Applications', BUILD.appName),
  path.join(userInfo().homedir, 'Applications', BUILD.appName),
  path.join(supportFolder(), 'app', BUILD.appName)
]

const entry = (plist, key) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1] ?? ''

export function newEnough(version, least = MIN_VERSION) {
  const parts = (text) => String(text).split('.').map((part) => Number.parseInt(part, 10) || 0)
  const [have, need] = [parts(version), parts(least)]
  for (let at = 0; at < Math.max(have.length, need.length); at++) {
    if ((have[at] ?? 0) !== (need[at] ?? 0)) return (have[at] ?? 0) > (need[at] ?? 0)
  }
  return true
}

/** The newest Deban in the usual places, as {path, version}, or null. */
export async function findApp(places = appPlaces()) {
  let best = null
  for (const place of places) {
    let plist
    try {
      plist = await readFile(path.join(place, 'Contents', 'Info.plist'), 'utf8')
    } catch {
      continue
    }
    if (entry(plist, 'CFBundleIdentifier') !== BUILD.appId) continue
    const found = { path: place, version: entry(plist, 'CFBundleShortVersionString') }
    // A later place wins only when it is newer.
    if (!best || !newEnough(best.version, found.version)) best = found
  }
  return best
}

export const run = (program, args) =>
  new Promise((resolve, reject) =>
    execFile(program, args, { timeout: 15000 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))))
  )

/**
 * Starts Deban out of the way. A second copy of a running Deban tells the running one that the
 * plugin asked and ends, so `-n` is right in both cases; without it a running Deban would bring its
 * window up.
 */
// `pairName` names the one-time file written for this start: the copy the plugin downloaded takes its
// first connection from it with no question. Another Deban ignores the word.
export const openApp = (appPath, launch = run, pairName) =>
  launch('/usr/bin/open', ['-n', '-g', '-j', appPath, '--args', '--orca', ...(pairName ? [`--orca-pair=${pairName}`] : [])])

// As the person would open it: its window comes, and a Deban already running takes it that way.
export const showApp = (appPath, launch = run) => launch('/usr/bin/open', [appPath])

/** Whether the one program listening on the port is signed by Deban's developer. */
export async function genuine(port, launch = run) {
  try {
    const listening = await launch('/usr/sbin/lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'])
    const processes = listening.split('\n').filter((line) => /^p\d+$/.test(line))
    if (processes.length !== 1) return false
    await launch('/usr/bin/codesign', ['--verify', `-R=${REQUIREMENT}`, processes[0].slice(1)])
    return true
  } catch {
    return false
  }
}
