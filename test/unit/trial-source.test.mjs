// The trial copy "downloads" its Deban from a disk image on this computer, so that the whole first
// use can be walked through before anything is published. The released plugin has no such way.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { makeTrial } from '../../scripts/make-trial.mjs'
import { BUILDS } from '../../worker/deban/build.mjs'

const temporary = (t) => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'trial-source-test-')))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  return work
}

// The system's programs stood in for: the image holds the app, signed and notarized.
function programs(ran) {
  return async (program, args) => {
    ran.push(program)
    if (program === '/usr/bin/hdiutil' && args[0] === 'attach') {
      const contents = join(args.at(-1), BUILDS.trial.appName, 'Contents')
      mkdirSync(contents, { recursive: true })
      writeFileSync(join(contents, 'Info.plist'),
        `<plist><dict><key>CFBundleIdentifier</key><string>${BUILDS.trial.appId}</string><key>CFBundleShortVersionString</key><string>${BUILDS.trial.release.version}</string></dict></plist>`)
    }
    if (program === '/usr/bin/ditto') cpSync(args[0], args[1], { recursive: true })
    return program === '/usr/sbin/spctl' ? 'accepted\nsource=Notarized Developer ID\n' : ''
  }
}

async function made(t, work) {
  const image = join(work, 'Deban-Trial2 包.dmg')
  const bytes = randomBytes(300_000)
  writeFileSync(image, bytes)
  const out = join(work, 'trial')
  makeTrial(out, { from: image })
  // Nothing here may go to the network.
  const real = globalThis.fetch
  globalThis.fetch = () => assert.fail('the network was asked')
  t.after(() => (globalThis.fetch = real))
  const { createInstaller } = await import(join(out, 'worker/deban/install.mjs'))
  const ran = []
  const installer = createInstaller({ root: join(work, 'support'), models: join(work, 'models'), others: () => [], run: programs(ran), freeBytes: async () => 10e9 })
  return { image, bytes, out, installer, ran }
}

test('a trial copy made with a disk image downloads it from this computer, checked like any download', async (t) => {
  const work = temporary(t)
  const x = await made(t, work)
  assert.deepEqual(x.installer.offer(), { version: '1.0.6', bytes: x.bytes.length, modelBytes: 486_000_000, host: 'local-file.invalid' })
  const seen = []
  await x.installer.download({ progress: (done, total) => seen.push([done, total]) })
  assert.deepEqual(seen.at(-1), [x.bytes.length, x.bytes.length])
  assert.ok(existsSync(join(work, 'support', 'app', BUILDS.trial.appName, 'Contents', 'Info.plist')))
  assert.ok(x.ran.includes('/usr/bin/codesign') && x.ran.includes('/usr/sbin/spctl'))
  assert.equal(readFileSync(x.image).length, x.bytes.length, 'the image stays where it was')
})

test('an image that is not the one the trial copy was made with is not opened, nor is one that is gone', async (t) => {
  const work = temporary(t)
  const x = await made(t, work)
  writeFileSync(x.image, randomBytes(x.bytes.length))
  await assert.rejects(x.installer.download(), { code: 'checksum' })
  rmSync(x.image)
  await assert.rejects(x.installer.download(), { code: 'unavailable' })
  assert.deepEqual(x.ran, [])
})

test('neither the released plugin nor a trial copy made without an image reads an app off the disk', (t) => {
  const released = fileURLToPath(new URL('../../worker', import.meta.url))
  const out = join(temporary(t), 'trial')
  makeTrial(out)
  for (const worker of [released, join(out, 'worker')]) {
    for (const file of readdirSync(worker, { recursive: true }).filter((name) => name.endsWith('.mjs'))) {
      assert.doesNotMatch(readFileSync(join(worker, file), 'utf8'), /local-file\.invalid|trial-source|createReadStream/, file)
    }
    assert.match(readFileSync(join(worker, 'deban/install.mjs'), 'utf8'), /\n {2}fetching = fetch,\n/)
  }
  assert.throws(() => makeTrial(join(temporary(t), 'other'), { from: '/nowhere/Deban.dmg' }), /disk image/)
})
