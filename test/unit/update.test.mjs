// A newer recorder in place of the one the plugin downloaded before: only on a click, only where
// nothing is cut short, and the old one stays unless the new one is there and checked. Nothing of the
// network or macOS is reached.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createInstaller } from '../../worker/deban/install.mjs'
import { pairWith, prepareSecret } from '../../worker/deban/pairing.mjs'
import { createSession } from '../../worker/deban/session.mjs'
import { startFakeDeban } from '../fake-deban.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what) {
  for (let i = 0; i < 1000; i++) {
    if (await check()) return
    await pause()
  }
  assert.fail(`never: ${what}`)
}

const IMAGE = randomBytes(100_000)
const RELEASE = {
  version: '1.0.6',
  url: 'https://github.com/debanhq/deban-meeting/releases/download/v1.0.6/Deban-1.0.6-macos-arm64.dmg',
  size: IMAGE.length,
  sha256: createHash('sha256').update(IMAGE).digest('hex')
}
const plist = (version) => `<plist><dict><key>CFBundleIdentifier</key><string>app.deban.desktop</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`
const put = (folder, version) => {
  mkdirSync(join(folder, 'Deban.app', 'Contents'), { recursive: true })
  writeFileSync(join(folder, 'Deban.app', 'Contents', 'Info.plist'), plist(version))
}

// The real installer, with 1.0.5 already in the plugin's folder.
function installed(t, { body = IMAGE } = {}) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'update-test-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const root = join(work, 'support')
  put(join(root, 'app'), '1.0.5')
  const app = join(root, 'app', 'Deban.app')
  const installer = createInstaller({
    release: RELEASE,
    root,
    models: join(work, 'models'),
    others: () => [],
    fetching: async () => new Response(body, { status: 200 }),
    run: async (program, args) => {
      if (program === '/usr/bin/hdiutil' && args[0] === 'attach') put(args.at(-1), '1.0.6')
      if (program === '/usr/bin/ditto') cpSync(args[0], args[1], { recursive: true })
      if (program === '/usr/bin/mdfind') return args[0].includes('com.apple.Safari') ? '/Applications/Safari.app\n' : ''
      return program === '/usr/sbin/spctl' ? 'accepted\nsource=Notarized Developer ID\n' : ''
    },
    freeBytes: async () => 10e9
  })
  const version = () => /ShortVersionString<\/key><string>([^<]+)/.exec(readFileSync(join(app, 'Contents', 'Info.plist'), 'utf8'))[1]
  const left = () => readdirSync(root).filter((name) => name !== 'models-are-ours').sort()
  return { work, root, app, installer, version, left }
}

test('the old app is replaced only once the new one is checked, and nothing else is left', async (t) => {
  const x = installed(t)
  let during = ''
  await x.installer.download({ before: async () => (during = x.version()) })
  assert.equal(during, '1.0.5')
  assert.equal(x.version(), '1.0.6')
  assert.deepEqual(x.left(), ['app'])
})

test('a download that fails, or is not let in at the last step, leaves the old app as it was', async (t) => {
  const broken = installed(t, { body: IMAGE.subarray(1) })
  await assert.rejects(broken.installer.download(), { code: 'checksum' })
  assert.equal(broken.version(), '1.0.5')
  const busy = installed(t)
  await assert.rejects(busy.installer.download({ before: async () => { throw Object.assign(new Error('running'), { code: 'running' }) } }), { code: 'running' })
  assert.equal(busy.version(), '1.0.5')
  assert.deepEqual(busy.left(), ['app'])
})

test('cut off between the two moves, the old app goes back at the next start', async (t) => {
  const x = installed(t)
  renameSync(x.app, join(x.root, '.old-0123456789abcdef'))
  await x.installer.sweep()
  assert.equal(x.version(), '1.0.5')
  assert.deepEqual(x.left(), ['app'])
  // With a new one in place, what is left of the old one is removed.
  mkdirSync(join(x.root, '.old-fedcba9876543210'))
  await x.installer.sweep()
  assert.deepEqual(x.left(), ['app'])
})

// The plugin's own copy, older than what this version downloads, against a stand-in for Deban.
async function session(t, { version = '1.0.5', theirs = false, fails = '' } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'update-test-'))
  const folder = join(work, 'pair')
  const fake = await startFakeDeban({ pairFolder: folder })
  Object.assign(fake.state, { features: ['consent', 'disconnect'], quittable: true })
  const kept = new Map()
  const host = {
    call: async (method, params) => {
      if (method === 'secrets.get') return { value: kept.get(params.key) ?? null }
      if (method === 'secrets.set') return kept.set(params.key, params.value), { ok: true }
      if (method === 'secrets.delete') return kept.delete(params.key), { ok: true }
      if (method === 'storage.get') return { value: null }
      return { ok: true }
    }
  }
  const world = { version, running: false, up: false, downloads: 0, replaced: 0 }
  const own = '/downloaded/Deban.app'
  fake.state.onQuit = () => Object.assign(world, { running: false, up: false })
  const sleep = () => pause()
  const made = createSession(host, {
    port: fake.port,
    machine: () => '',
    find: async () => ({ path: theirs ? '/Applications/Deban.app' : own, version: world.version }),
    listening: async () => world.up,
    open: async () => Object.assign(world, { running: true, up: true }),
    isDeban: async () => true,
    prepare: () => prepareSecret(folder),
    pair: (prepared, show) => pairWith(prepared, { port: fake.port, show, sleep }),
    sleep,
    installer: {
      path: own,
      offer: () => ({ version: '1.0.6', bytes: 272e6, modelBytes: 486e6, host: 'github.com' }),
      present: async () => !theirs,
      running: async () => world.running,
      download: async ({ before }) => {
        world.downloads += 1
        if (fails) throw Object.assign(new Error(fails), { code: fails })
        await before()
        world.replaced += 1
        world.version = '1.0.6'
      }
    }
  })
  t.after(async () => {
    made.stop()
    await fake.close()
    rmSync(work, { recursive: true, force: true })
  })
  // Connected, with nothing recorded.
  made.start({})
  await until(() => fake.asking() || made.state().phase === 'idle', 'the pairing question')
  if (fake.asking()) fake.approve()
  await until(() => made.state().phase === 'idle', `idle, at ${made.state().phase}`)
  return { made, fake, world }
}
const settled = (x) => until(() => x.made.state().phase === 'idle', `idle again, at ${x.made.state().phase}`)

test('an older downloaded copy is offered the newer one, and changes to it on the click: quit, replaced, started', async (t) => {
  const x = await session(t)
  assert.deepEqual(x.made.state().update, { bytes: 272e6 })
  assert.equal(x.world.downloads, 0)
  await x.made.act('update')
  await until(() => x.world.replaced === 1 && x.made.state().phase === 'idle' && x.world.up, 'replaced and started')
  assert.equal(x.fake.state.quits, 1)
  assert.equal(x.made.state().update, undefined)
  assert.ok(!x.fake.requests.includes('POST /v1/meeting/start'))
})

test('after a meeting the start page still offers it, and it works from there', async (t) => {
  const x = await session(t)
  x.made.start({ consent: true })
  await until(() => x.made.state().phase === 'meeting', `a meeting, at ${x.made.state().phase}`)
  assert.equal(x.made.state().update, undefined)
  await x.made.act('end')
  await until(() => x.made.state().phase === 'ended', `ended, at ${x.made.state().phase}`)
  assert.deepEqual(x.made.state().update, { bytes: 272e6 })
  await x.made.act('update')
  await until(() => x.world.replaced === 1 && x.made.state().phase === 'idle', `replaced, at ${x.made.state().phase}`)
})

test('the person’s own app is offered nothing and is never replaced; nor is a copy that is new enough', async (t) => {
  for (const over of [{ theirs: true }, { version: '1.0.6' }]) {
    const x = await session(t, over)
    assert.equal(x.made.state().update, undefined)
    await x.made.act('update')
    await pause(50)
    assert.equal(x.world.downloads, 0)
  }
})

test('while it records, or holds what is not written, nothing is fetched and nothing is quit', async (t) => {
  const x = await session(t)
  x.fake.state.holding = 'recording'
  await x.made.act('update')
  await settled(x)
  assert.equal(x.made.state().note, 'updateBusy')
  assert.deepEqual([x.world.downloads, x.fake.state.quits], [0, 0])
})

test('opened by the person meanwhile, the old one is left running', async (t) => {
  const x = await session(t)
  x.fake.state.quittable = false
  await x.made.act('update')
  await settled(x)
  // Said what to do: closing its window is not enough.
  assert.equal(x.made.state().note, 'updateOpened')
  assert.deepEqual([x.world.downloads, x.fake.state.quits], [0, 0])
})

test('a download that fails says so, and the old one still starts a meeting', async (t) => {
  const x = await session(t, { fails: 'offline' })
  await x.made.act('update')
  await until(() => x.made.state().note === 'updateFailed', 'the note')
  assert.deepEqual([x.world.replaced, x.fake.state.quits], [0, 0])
  x.made.start({ consent: true })
  await until(() => x.made.state().phase === 'meeting', `a meeting, at ${x.made.state().phase}`)
})
