// Third round, record @ 0193d2a. Each T* states what should happen; a failure is a finding.
// Copy to test/unit/ and run: node --test test/unit/review-plugin-record-third.test.mjs
// Nothing real is touched: folders are temporary, the network and macOS's programs are stood in for.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createInstaller, runBoth, SPEECH_MODEL } from '../../worker/deban/install.mjs'

const IMAGE = randomBytes(10_000)

function setUp(t, over = {}) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'third-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const root = join(work, 'support')
  const models = join(work, 'models')
  let asked = 0
  const installer = createInstaller({
    release: {
      version: '1.0.5',
      url: 'https://github.com/debanhq/deban-meeting/releases/download/v1.0.5/Deban-1.0.5-macos-arm64.dmg',
      size: IMAGE.length,
      sha256: createHash('sha256').update(IMAGE).digest('hex')
    },
    root,
    models,
    others: () => [],
    fetching: async () => (++asked % 2 === 1
      ? new Response(null, { status: 302, headers: { location: 'https://objects.example.invalid/f' } })
      : new Response(IMAGE, { status: 200 })),
    run: async (program, args) => {
      if (program === '/usr/bin/hdiutil' && args[0] === 'attach') {
        mkdirSync(join(args.at(-1), 'Deban.app', 'Contents'), { recursive: true })
        writeFileSync(join(args.at(-1), 'Deban.app', 'Contents', 'Info.plist'),
          '<plist><dict>\n<key>CFBundleIdentifier</key>\n<string>app.deban.desktop</string>\n<key>CFBundleShortVersionString</key>\n<string>1.0.5</string>\n</dict></plist>')
      }
      if (program === '/usr/bin/ditto') cpSync(args[0], args[1], { recursive: true })
      if (program === '/usr/bin/mdfind') return args[0].includes('com.apple.Safari') ? '/Applications/Safari.app\n' : ''
      return program === '/usr/sbin/spctl' ? 'accepted\nsource=Notarized Developer ID\n' : ''
    },
    freeBytes: async () => 10e9,
    ...over
  })
  // What the downloaded Deban does later, on the person's click.
  const fetchSpeech = () => {
    mkdirSync(join(models, SPEECH_MODEL), { recursive: true })
    writeFileSync(join(models, SPEECH_MODEL, 'model.bin'), 'x'.repeat(1000))
  }
  return { work, root, models, installer, fetchSpeech }
}

// lsof -d txt is about 2 MB on a working Mac (828 processes: 1,981,455 bytes), and execFile keeps
// 1 MiB unless told otherwise.
test('T1 a running downloaded Deban is seen however long the list of open programs is', async (t) => {
  let list = ''
  const x = setUp(t, {
    // The real runBoth, so that its limits are the ones met; cat stands in for lsof.
    run: (program, args, env) => runBoth('/bin/cat', [list], env)
  })
  const app = join(x.root, 'app', 'Deban.app')
  mkdirSync(app, { recursive: true })
  list = join(x.work, 'lsof.txt')
  const other = `n/usr/lib/${'o'.repeat(90)}\n`
  writeFileSync(list, `p1\n${other.repeat(20000)}p90000\nn${app}/Contents/MacOS/Deban\n`)
  assert.equal(await x.installer.running(), true)
})

test('T2 after clearing the model too and downloading again, the model can be cleared again', async (t) => {
  const x = setUp(t)
  await x.installer.download()
  x.fetchSpeech()
  assert.equal((await x.installer.sizes()).models, true)
  assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: true })
  await x.installer.download()
  x.fetchSpeech()
  assert.equal((await x.installer.sizes()).models, true)
})

test('T3 a model this download brought is still its own after the app alone was cleared', async (t) => {
  const x = setUp(t)
  await x.installer.download()
  x.fetchSpeech()
  await x.installer.clear({ models: false })
  await x.installer.download()
  assert.equal((await x.installer.sizes()).models, true)
})
