// An agent's session keeps Deban's program for looking up meetings open, from inside the downloaded
// app. It records nothing: with it running the app is still updated, removed and restarted, and it is
// never ended. A recorder that is running keeps all three from happening, as before. The programs
// here are real processes of this test's own, started from a stand-in app in a temporary folder;
// lsof is asked about those only.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createInstaller, runBoth } from '../../worker/deban/install.mjs'
import { createSession } from '../../worker/deban/session.mjs'

const IMAGE = randomBytes(50_000)
const RELEASE = { version: '1.0.6', url: 'https://github.com/x', size: IMAGE.length, sha256: createHash('sha256').update(IMAGE).digest('hex') }
const plist = (version) => `<plist><dict><key>CFBundleIdentifier</key><string>app.deban.desktop</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function setUp(t) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'query-test-')))
  // A space in the path, as in the folder the plugin really uses.
  const root = join(work, 'Application Support')
  const app = join(root, 'app', 'Deban.app')
  const python = join(app, 'Contents', 'Resources', 'python', 'bin', 'python')
  const code = join(app, 'Contents', 'Resources', 'backend', 'approot', 'app')
  mkdirSync(join(python, '..'), { recursive: true })
  mkdirSync(code, { recursive: true })
  writeFileSync(join(app, 'Contents', 'Info.plist'), plist('1.0.5'))
  // This program stands for the app's Python: what it is given to run stays open, holding a file.
  copyFileSync(process.execPath, python, constants.COPYFILE_FICLONE)
  const holds = "require('fs').openSync(require('path').join(__dirname, 'held'), 'w'); setInterval(() => {}, 1000)\n"
  for (const name of ['agent_mcp.pyc', 'main.pyc']) writeFileSync(join(code, name), holds)
  const started = []
  const start = async (name) => {
    const child = spawn(python, [join(code, name), '--data', join(work, 'data')], { stdio: 'ignore' })
    started.push(child)
    await pause(300)
    assert.equal(child.exitCode, null, `${name} did not start`)
    return child
  }
  t.after(() => {
    for (const child of started) child.kill('SIGKILL')
    rmSync(work, { recursive: true, force: true })
  })
  const installer = createInstaller({
    release: RELEASE,
    root,
    models: join(work, 'data', 'models'),
    others: () => [],
    fetching: async () => new Response(IMAGE, { status: 200 }),
    run: async (program, args, env, timeout) => {
      // Only the processes started here are looked at.
      if (program === '/usr/sbin/lsof') {
        const mine = started.filter((child) => child.exitCode === null && child.signalCode === null).map((child) => child.pid)
        return mine.length ? runBoth(program, ['-a', '-p', mine.join(','), ...args], env, timeout) : ''
      }
      if (program === '/bin/ps') return runBoth(program, args, env, timeout)
      if (program === '/usr/bin/hdiutil' && args[0] === 'attach') {
        mkdirSync(join(args.at(-1), 'Deban.app', 'Contents'), { recursive: true })
        writeFileSync(join(args.at(-1), 'Deban.app', 'Contents', 'Info.plist'), plist('1.0.6'))
      }
      if (program === '/usr/bin/ditto') cpSync(args[0], args[1], { recursive: true })
      if (program === '/usr/bin/mdfind') return args[0].includes('com.apple.Safari') ? '/Applications/Safari.app\n' : ''
      return program === '/usr/sbin/spctl' ? 'accepted\nsource=Notarized Developer ID\n' : ''
    },
    freeBytes: async () => 10e9
  })
  return { work, root, app, start, installer }
}

test('the query program is not the recorder running; the recorder is', async (t) => {
  const x = setUp(t)
  const query = await x.start('agent_mcp.pyc')
  // lsof does list it under the app: it is left out by what it runs.
  assert.match(execFileSync('/usr/sbin/lsof', ['-a', '-p', String(query.pid), '-d', 'txt', '-Fn'], { encoding: 'utf8' }), /Deban\.app/)
  assert.equal(await x.installer.running(), false)
  assert.deepEqual(await x.installer.processes(), [])
  const recorder = await x.start('main.pyc')
  assert.equal(await x.installer.running(), true)
  assert.deepEqual((await x.installer.processes()).map((each) => each.pid), [recorder.pid])
})

test('with the query program open, the app is replaced and the old one cleared away, and the program goes on', async (t) => {
  const x = setUp(t)
  const query = await x.start('agent_mcp.pyc')
  await x.installer.download()
  assert.match(readFileSync(join(x.app, 'Contents', 'Info.plist'), 'utf8'), />1\.0\.6</)
  assert.deepEqual(readdirSync(x.root).filter((name) => name.startsWith('.')), [])
  assert.equal(query.exitCode, null)
  // What an agent starts next is at the same place, in the new app.
  assert.equal(await x.installer.running(), false)
})

test('with the query program open, the app is removed, and the program is not ended', async (t) => {
  const x = setUp(t)
  const query = await x.start('agent_mcp.pyc')
  await x.installer.clear()
  assert.equal(existsSync(x.app), false)
  await pause(100)
  assert.equal(query.exitCode, null)
  assert.equal(query.signalCode, null)
})

// The three things a person presses, with the real installer and what lsof and ps would list.
function pressed(t, { recorder = false } = {}) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'query-session-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const root = join(work, 'Application Support')
  const app = join(root, 'app', 'Deban.app')
  mkdirSync(join(app, 'Contents'), { recursive: true })
  writeFileSync(join(app, 'Contents', 'Info.plist'), plist('1.0.5'))
  const backend = `${app}/Contents/Resources/backend`
  const running = new Map([[41, `${backend}/python/bin/python -I -S -B ${backend}/approot/app/agent_mcp.pyc --data ${work}/data`]])
  if (recorder) running.set(42, `${app}/Contents/MacOS/Deban --orca`)
  const killed = []
  const opened = []
  const installer = createInstaller({
    release: RELEASE,
    root,
    models: join(work, 'data', 'models'),
    others: () => [],
    fetching: async () => new Response(IMAGE, { status: 200 }),
    run: async (program, args) => {
      if (program === '/usr/sbin/lsof') return [...running.keys()].map((pid) => `p${pid}\nn${app}/Contents/MacOS/x`).join('\n')
      if (program === '/bin/ps') return running.get(Number(args.at(-1))) ?? ''
      if (program === '/usr/bin/hdiutil' && args[0] === 'attach') {
        mkdirSync(join(args.at(-1), 'Deban.app', 'Contents'), { recursive: true })
        writeFileSync(join(args.at(-1), 'Deban.app', 'Contents', 'Info.plist'), plist('1.0.6'))
      }
      if (program === '/usr/bin/ditto') cpSync(args[0], args[1], { recursive: true })
      if (program === '/usr/bin/mdfind') return args[0].includes('com.apple.Safari') ? '/Applications/Safari.app\n' : ''
      return program === '/usr/sbin/spctl' ? 'accepted\nsource=Notarized Developer ID\n' : ''
    },
    freeBytes: async () => 10e9
  })
  const version = () => />(\d+\.\d+\.\d+)</.exec(readFileSync(join(app, 'Contents', 'Info.plist'), 'utf8'))?.[1]
  const host = { call: async (method) => (method.endsWith('.get') ? { value: null } : { ok: true }) }
  const session = createSession(host, {
    installer,
    port: 1,
    machine: () => '',
    find: async () => (existsSync(app) ? { path: app, version: version() } : null),
    listening: async () => false,
    open: async (path) => opened.push(path),
    isDeban: async () => true,
    prepare: async () => ({ name: 'x', discard: async () => {} }),
    kill: (pid) => {
      killed.push(pid)
      running.delete(pid)
    },
    sleep: () => pause(1),
    aiSet: async () => false
  })
  t.after(() => session.stop())
  return { app, session, running, killed, opened, version }
}
const until = async (check, what) => {
  for (let i = 0; i < 500; i++) {
    if (check()) return
    await pause(5)
  }
  assert.fail(`never: ${what}`)
}

test('update, with only the query program open: the new app takes the old one’s place', async (t) => {
  const x = pressed(t)
  await x.session.resume()
  await x.session.act('update')
  await until(() => x.version() === '1.0.6', `updated, at ${JSON.stringify(x.session.state())}`)
  assert.deepEqual(x.killed, [])
})

test('delete the recorder, with only the query program open: it goes', async (t) => {
  const x = pressed(t)
  await x.session.resume()
  assert.ok((await x.session.clear()).confirm)
  await x.session.clear({ confirmed: true })
  assert.equal(existsSync(x.app), false)
  assert.deepEqual(x.killed, [])
})

test('restart, with only the query program open: nothing is asked, nothing is ended', async (t) => {
  const x = pressed(t)
  await x.session.resume()
  await x.session.act('restart')
  await until(() => x.opened.length > 0, 'the app is opened again')
  assert.deepEqual(x.killed, [])
  assert.ok(x.running.has(41))
})

test('with the recorder itself running and not answering, each is still held back, and the query program still never ended', async (t) => {
  const x = pressed(t, { recorder: true })
  await x.session.resume()
  await x.session.act('update')
  assert.equal(x.session.state().note, 'updateBusy')
  assert.equal(x.version(), '1.0.5')
  await assert.rejects(x.session.clear(), { code: 'noAnswer' })
  await assert.rejects(x.session.act('restart'), { code: 'confirm_restart' })
  assert.deepEqual(x.killed, [])
  await x.session.act('restart', { confirmed: true })
  assert.deepEqual(x.killed, [42])
  assert.ok(x.running.has(41))
})
