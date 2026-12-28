// Fetching Deban: only after a click, only the release written in, and nothing kept that does not
// check out. The network and macOS's programs are stood in for, except in the last test, which runs
// the real hdiutil, ditto and codesign on a tiny image of its own in a temporary folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createInstaller, MODEL_FILES, runBoth, SPEECH_MODEL, SPOTLIGHT_MS, VOICE_MODEL } from '../../worker/deban/install.mjs'

const temporary = (t) => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'install-test-'))) // no link on the way, as in a home
  t.after(() => rmSync(work, { recursive: true, force: true }))
  return work
}

const plist = (id, version) =>
  `<plist><dict>\n<key>CFBundleIdentifier</key>\n<string>${id}</string>\n<key>CFBundleShortVersionString</key>\n<string>${version}</string>\n</dict></plist>`

function fakeApp(folder, id = 'app.deban.desktop', version = '1.0.5') {
  mkdirSync(join(folder, 'Deban.app', 'Contents'), { recursive: true })
  writeFileSync(join(folder, 'Deban.app', 'Contents', 'Info.plist'), plist(id, version))
}

const IMAGE = randomBytes(200_000)
const release = (over = {}) => ({
  version: '1.0.5',
  url: 'https://github.com/debanhq/deban-meeting/releases/download/v1.0.5/Deban-1.0.5-macos-arm64.dmg',
  size: IMAGE.length,
  sha256: createHash('sha256').update(IMAGE).digest('hex'),
  ...over
})

// GitHub sends the download on to another host.
function network({ body = IMAGE, to = 'https://objects.example.invalid/file', asked = [] } = {}) {
  return async (address, options) => {
    asked.push(address)
    assert.equal(options.redirect, 'manual')
    if (asked.length === 1) return new Response(null, { status: 302, headers: { location: to } })
    return new Response(body, { status: 200 })
  }
}

function programs({ id, version, codesign = true, verdict = 'accepted\nsource=Notarized Developer ID\n', ran = [] } = {}) {
  return async (program, args) => {
    ran.push([program, ...args])
    if (program === '/usr/bin/hdiutil' && args[0] === 'attach') fakeApp(args.at(-1), id, version)
    if (program === '/usr/bin/ditto') cpSync(args[0], args[1], { recursive: true })
    if (program === '/usr/bin/codesign' && !codesign) throw new Error('code object is not signed at all')
    if (program === '/usr/bin/mdfind') return args[0].includes('com.apple.Safari') ? '/Applications/Safari.app\n' : ''
    return program === '/usr/sbin/spctl' ? verdict : ''
  }
}

function setUp(t, over = {}) {
  const work = temporary(t)
  const root = join(work, 'support')
  const ran = []
  const asked = []
  // What lsof would list, when it is asked.
  let listed = ''
  const known = programs({ ran })
  const installer = createInstaller({
    release: release(),
    root,
    models: join(work, 'models'),
    others: () => [join(work, 'Applications', 'Deban.app')],
    fetching: network({ asked }),
    run: (program, args) => (program === '/usr/sbin/lsof' ? Promise.resolve(listed) : known(program, args)),
    freeBytes: async () => 10e9,
    ...over
  })
  const left = () => (existsSync(root) ? readdirSync(root) : [])
  return { work, root, installer, ran, asked, left, app: join(root, 'app', 'Deban.app'), lsof: (text) => (listed = text) }
}

test('nothing is offered or fetched until the release is written in', async (t) => {
  const x = setUp(t, { release: release({ size: null, sha256: null }) })
  assert.equal(x.installer.offer(), null)
  await assert.rejects(x.installer.download(), { code: 'unavailable' })
  assert.deepEqual(x.asked, [])
  assert.deepEqual(setUp(t).installer.offer(), { version: '1.0.5', bytes: IMAGE.length, modelBytes: 486_000_000, host: 'github.com' })
})

test('a download that checks out is unpacked without a window and kept in the plugin’s folder', async (t) => {
  const x = setUp(t)
  const seen = []
  await x.installer.download({ progress: (done, total) => seen.push([done, total]) })
  assert.ok(existsSync(join(x.app, 'Contents', 'Info.plist')))
  assert.deepEqual(x.left().sort(), ['app', 'models-are-ours'])
  assert.deepEqual(seen.at(-1), [IMAGE.length, IMAGE.length])
  assert.deepEqual(x.asked, [release().url, 'https://objects.example.invalid/file'])
  assert.deepEqual(x.ran.map((line) => line[0].split('/').at(-1)), ['hdiutil', 'ditto', 'hdiutil', 'codesign', 'spctl', 'mdfind', 'mdfind'])
  for (const flag of ['-nobrowse', '-noautoopen', '-readonly']) assert.ok(x.ran[0].includes(flag), flag)
  assert.ok(x.ran[3].includes('--strict'))
  assert.ok(x.ran[3].includes('-R=anchor apple generic and certificate leaf[subject.OU] = "969VZL2M22"'))
  assert.equal(await x.installer.present(), true)
})

test('a redirect to anything but https is not followed', async (t) => {
  const asked = []
  const x = setUp(t, { fetching: network({ to: 'http://objects.example.invalid/file', asked }) })
  await assert.rejects(x.installer.download(), { code: 'insecure' })
  assert.equal(asked.length, 1)
  assert.deepEqual(x.left(), [])
})

test('the wrong size or checksum is deleted unopened', async (t) => {
  const other = Buffer.from(IMAGE)
  other[1000] ^= 1
  for (const body of [other, IMAGE.subarray(1), Buffer.concat([IMAGE, Buffer.from('x')])]) {
    const x = setUp(t, { fetching: network({ body }) })
    await assert.rejects(x.installer.download(), { code: 'checksum' })
    assert.deepEqual(x.left(), [])
    assert.deepEqual(x.ran, [])
  }
})

test('no signature, no notarization or not Deban: nothing stays', async (t) => {
  for (const [over, code] of [
    [{ codesign: false }, 'signature'],
    [{ verdict: 'accepted\nsource=Developer ID\n' }, 'signature'],
    [{ id: 'other.app' }, 'notDeban'],
    [{ version: '1.0.4' }, 'notDeban']
  ]) {
    const x = setUp(t, { run: programs(over) })
    await assert.rejects(x.installer.download(), { code }, JSON.stringify(over))
    assert.deepEqual(x.left(), [], JSON.stringify(over))
  }
})

test('too little room, a lost connection and a cancel each say so and keep nothing', async (t) => {
  const full = setUp(t, { freeBytes: async () => 1e9 })
  await assert.rejects(full.installer.download(), { code: 'noSpace' })
  assert.deepEqual(full.asked, [])
  const offline = setUp(t, { fetching: async () => Promise.reject(new TypeError('fetch failed')) })
  await assert.rejects(offline.installer.download(), { code: 'offline' })
  const cancel = new AbortController()
  const stopped = setUp(t, {
    fetching: async () =>
      new Response(new ReadableStream({
        start(stream) {
          stream.enqueue(IMAGE.subarray(0, 1000))
          setTimeout(() => {
            cancel.abort()
            stream.error(new Error('aborted'))
          }, 5)
        }
      }))
  })
  await assert.rejects(stopped.installer.download({ signal: cancel.signal }), { code: 'aborted' })
  for (const x of [offline, stopped]) assert.deepEqual(x.left(), [])
})

test('what a cut-off download left is taken away by the next, and nothing else there', async (t) => {
  const x = setUp(t)
  mkdirSync(join(x.root, 'pair'), { recursive: true })
  writeFileSync(join(x.root, `.download-${'a'.repeat(16)}.dmg`), 'half')
  mkdirSync(join(x.root, `.staging-${'b'.repeat(16)}`))
  mkdirSync(join(x.root, `.mount-${'c'.repeat(16)}`))
  writeFileSync(join(x.root, 'mine.txt'), 'kept')
  await x.installer.download()
  assert.deepEqual(x.left().sort(), ['app', 'mine.txt', 'models-are-ours', 'pair'])
  assert.ok(x.ran.some((line) => line[1] === 'detach' && line[2].endsWith(`.mount-${'c'.repeat(16)}`)))
})

// What the downloaded Deban fetches later: every file of a model, some bytes each.
function fetchModel(x, model, bytes = 100) {
  mkdirSync(join(x.work, 'models', model), { recursive: true })
  for (const name of [...MODEL_FILES[model], '.complete']) writeFileSync(join(x.work, 'models', model, name), 'x'.repeat(bytes))
}
const there = (x, model, name = MODEL_FILES[model][0]) => existsSync(join(x.work, 'models', model, name))
const sizeOfModel = (model, bytes = 100) => (MODEL_FILES[model].length + 1) * bytes

test('with only the plugin here, both models it brought go when asked, and only the files known to be theirs', async (t) => {
  for (const asked of [true, false]) {
    const x = setUp(t)
    mkdirSync(join(x.work, 'audio'))
    await x.installer.download()
    fetchModel(x, SPEECH_MODEL)
    fetchModel(x, VOICE_MODEL)
    writeFileSync(join(x.work, 'models', SPEECH_MODEL, 'model.bin.part'), 'x')
    writeFileSync(join(x.work, 'models', VOICE_MODEL, 'notes.txt'), 'somebody’s own')
    mkdirSync(join(x.work, 'models', 'another-model'))
    const sizes = await x.installer.sizes()
    assert.deepEqual([sizes.models, sizes.why, sizes.modelBytes], [true, '', sizeOfModel(SPEECH_MODEL) + 1 + sizeOfModel(VOICE_MODEL)])
    assert.deepEqual(await x.installer.clear({ models: asked }), { removedModels: asked })
    assert.equal(existsSync(x.app), false)
    assert.equal(there(x, SPEECH_MODEL), !asked)
    assert.equal(there(x, VOICE_MODEL), !asked)
    // An emptied folder goes; one with something else in it stays, and so does everything beside.
    assert.equal(existsSync(join(x.work, 'models', SPEECH_MODEL)), !asked)
    assert.ok(existsSync(join(x.work, 'models', VOICE_MODEL, 'notes.txt')))
    assert.ok(existsSync(join(x.work, 'models', 'another-model')))
    assert.ok(existsSync(join(x.work, 'audio')))
  }
})

// Spotlight as it can be: answering, finding the app somewhere, off, failing or too slow.
function mac(state) {
  const known = programs({})
  return async (program, args, env, timeout) => {
    if (program !== '/usr/bin/mdfind') return known(program, args)
    assert.equal(timeout, SPOTLIGHT_MS)
    if (state.broken) throw Object.assign(new Error('Command failed'), { killed: state.broken === 'slow' })
    if (args[0] === "kMDItemCFBundleIdentifier == 'com.apple.Safari'") return state.off ? '' : '/Applications/Safari.app\n'
    assert.equal(args[0], "kMDItemCFBundleIdentifier == 'app.deban.desktop'")
    return state.off ? '' : state.found ?? ''
  }
}

test('with a Deban of the person’s own on this Mac, wherever it lies, no model goes, then or later', async (t) => {
  for (const where of ['in Applications', 'elsewhere']) {
    const state = {}
    const x = setUp(t, { run: mac(state) })
    await x.installer.download()
    fetchModel(x, SPEECH_MODEL)
    // The downloaded copy itself, and one thrown away, are not one of the person's own.
    state.found = `${x.app}\n/Users/somebody/.Trash/Deban.app\n`
    assert.equal((await x.installer.sizes()).models, true)
    if (where === 'in Applications') fakeApp(join(x.work, 'Applications'))
    else state.found += '/Users/somebody/Downloads/Deban.app\n'
    const sizes = await x.installer.sizes()
    assert.deepEqual([sizes.models, sizes.why, sizes.modelBytes], [false, 'app', sizeOfModel(SPEECH_MODEL)], where)
    // Gone again, it may have been using them meanwhile: they stay taken as shared.
    rmSync(join(x.work, 'Applications'), { recursive: true, force: true })
    state.found = ''
    assert.deepEqual([(await x.installer.sizes()).why, await x.installer.clear({ models: true })], ['before', { removedModels: false }])
    assert.ok(there(x, SPEECH_MODEL))
  }
  // One already here when the plugin downloads: nothing is written down as the plugin's.
  const x = setUp(t)
  fakeApp(join(x.work, 'Applications'))
  await x.installer.download()
  assert.deepEqual(x.left(), ['app'])
  fetchModel(x, SPEECH_MODEL)
  assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: false })
  assert.ok(there(x, SPEECH_MODEL))
  assert.ok(existsSync(join(x.work, 'Applications', 'Deban.app')))
})

test('where Spotlight cannot say, no model goes; once it can again, the plugin’s own may', async (t) => {
  for (const how of ['off', 'failing', 'slow']) {
    const state = {}
    const x = setUp(t, { run: mac(state) })
    await x.installer.download()
    fetchModel(x, SPEECH_MODEL)
    Object.assign(state, how === 'off' ? { off: true } : { broken: how })
    const sizes = await x.installer.sizes()
    assert.deepEqual([sizes.models, sizes.why, sizes.modelBytes], [false, 'unknown', sizeOfModel(SPEECH_MODEL)], how)
    assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: false })
    assert.ok(there(x, SPEECH_MODEL), how)
    // Not being able to tell is not having seen one: the record stands.
    Object.assign(state, { off: false, broken: false })
    mkdirSync(x.app, { recursive: true })
    assert.equal((await x.installer.sizes()).models, true, how)
  }
  // A program that does not come back is ended after the time it is given.
  await assert.rejects(runBoth('/bin/sleep', ['5'], {}, 100), { killed: true })
})

test('signs that the person has used the app themselves keep every model, wherever that Deban is now', async (t) => {
  const signs = [['consent.json', '{}'], ['ai-connection.json', '{}'], ['profile.yaml', ''], ['glossary.txt', ''],
    ['config.json', '{"desktop_onboarded": true}'], ['config.json', 'not json']]
  for (const [name, content] of signs) {
    const x = setUp(t)
    await x.installer.download()
    fetchModel(x, SPEECH_MODEL)
    writeFileSync(join(x.work, name), content)
    const sizes = await x.installer.sizes()
    assert.deepEqual([sizes.models, sizes.why], [false, 'used'], `${name} ${content}`)
    assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: false })
    assert.ok(there(x, SPEECH_MODEL), name)
  }
  // What Deban writes for the plugin alone says nothing of the person.
  const x = setUp(t)
  await x.installer.download()
  fetchModel(x, SPEECH_MODEL)
  writeFileSync(join(x.work, 'config.json'), '{"desktop_onboarded": false, "names_asked": true}')
  writeFileSync(join(x.work, 'database.sqlite'), '')
  assert.equal((await x.installer.sizes()).models, true)
})

test('a model that was there before the plugin’s download stays, and the other one goes by itself', async (t) => {
  const x = setUp(t)
  fetchModel(x, SPEECH_MODEL)
  await x.installer.download()
  fetchModel(x, VOICE_MODEL)
  const sizes = await x.installer.sizes()
  assert.deepEqual([sizes.models, sizes.why, sizes.modelBytes], [true, 'before', sizeOfModel(VOICE_MODEL)])
  assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: true })
  assert.deepEqual([there(x, SPEECH_MODEL), there(x, VOICE_MODEL)], [true, false])
  // An empty folder was there too: somebody made it.
  const y = setUp(t)
  mkdirSync(join(y.work, 'models', SPEECH_MODEL), { recursive: true })
  await y.installer.download()
  fetchModel(y, SPEECH_MODEL)
  assert.equal((await y.installer.sizes()).why, 'before')
})

test('with the record lost, or the one from before this rule, the models are taken as shared', async (t) => {
  for (const record of [null, '', 'not json', '{"models":"all"}']) {
    const x = setUp(t)
    await x.installer.download()
    fetchModel(x, SPEECH_MODEL)
    if (record === null) rmSync(join(x.root, 'models-are-ours'))
    else writeFileSync(join(x.root, 'models-are-ours'), record)
    const sizes = await x.installer.sizes()
    assert.deepEqual([sizes.models, sizes.why], [false, 'before'], String(record))
    assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: false })
    assert.ok(there(x, SPEECH_MODEL), String(record))
  }
  // Nothing was downloaded: nothing of the models is this plugin's to take.
  const x = setUp(t)
  fetchModel(x, SPEECH_MODEL)
  assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: false })
  assert.ok(there(x, SPEECH_MODEL))
})

test('no link is followed: none on the way to a model’s folder, at any level, and not a file', async (t) => {
  for (const link of ['higher', 'models', 'folder', 'file']) {
    const work = temporary(t)
    const x = setUp(t, link === 'higher' ? { models: join(work, 'data', 'models') } : {})
    await x.installer.download()
    const kept = join(x.work, 'kept')
    mkdirSync(join(kept, SPEECH_MODEL), { recursive: true })
    for (const name of MODEL_FILES[SPEECH_MODEL]) writeFileSync(join(kept, SPEECH_MODEL, name), 'theirs')
    if (link === 'higher') {
      // The data folder itself is a link: the models are reached only through it.
      mkdirSync(join(work, 'moved'), { recursive: true })
      symlinkSync(kept, join(work, 'moved', 'models'))
      rmSync(join(work, 'moved'), { recursive: true })
      mkdirSync(join(work, 'moved'))
      mkdirSync(join(work, 'moved', 'models', SPEECH_MODEL), { recursive: true })
      for (const name of MODEL_FILES[SPEECH_MODEL]) writeFileSync(join(work, 'moved', 'models', SPEECH_MODEL, name), 'theirs')
      symlinkSync(join(work, 'moved'), join(work, 'data'))
    } else if (link === 'models') symlinkSync(kept, join(x.work, 'models'))
    else {
      mkdirSync(join(x.work, 'models'))
      if (link === 'folder') symlinkSync(join(kept, SPEECH_MODEL), join(x.work, 'models', SPEECH_MODEL))
      else {
        fetchModel(x, SPEECH_MODEL)
        rmSync(join(x.work, 'models', SPEECH_MODEL, 'model.bin'))
        symlinkSync(join(kept, SPEECH_MODEL, 'model.bin'), join(x.work, 'models', SPEECH_MODEL, 'model.bin'))
      }
    }
    assert.deepEqual(await x.installer.clear({ models: true }), { removedModels: link === 'file' }, link)
    const theirs = link === 'higher' ? join(work, 'moved', 'models') : kept
    for (const name of MODEL_FILES[SPEECH_MODEL]) assert.ok(existsSync(join(theirs, SPEECH_MODEL, name)), `${link} ${name}`)
    if (link === 'file') assert.ok(lstatSync(join(x.work, 'models', SPEECH_MODEL, 'model.bin')).isSymbolicLink())
  }
})

test('a downloaded Deban that runs is seen by its path, whether or not it listens', async (t) => {
  const x = setUp(t)
  await x.installer.download()
  x.lsof(`p1\nn/Applications/Other.app/Contents/MacOS/Other\n`)
  assert.equal(await x.installer.running(), false)
  x.lsof(`p2\nn${x.app}/Contents/MacOS/Deban\n`)
  assert.equal(await x.installer.running(), true)
})

test('with the real hdiutil, ditto and codesign an unsigned app is refused and nothing stays', {
  skip: process.platform !== 'darwin'
}, async (t) => {
  const work = temporary(t)
  fakeApp(join(work, 'content'))
  const image = join(work, 'image.dmg')
  execFileSync('/usr/bin/hdiutil', ['create', '-quiet', '-fs', 'HFS+', '-srcfolder', join(work, 'content'), image])
  const body = readFileSync(image)
  const ran = []
  const root = join(work, 'support')
  const installer = createInstaller({
    release: release({ size: body.length, sha256: createHash('sha256').update(body).digest('hex') }),
    root,
    models: join(work, 'models'),
    others: () => [],
    fetching: network({ body }),
    run: async (program, args) => {
      ran.push(program.split('/').at(-1))
      return runBoth(program, args)
    }
  })
  await assert.rejects(installer.download(), { code: 'signature' })
  assert.deepEqual(ran, ['hdiutil', 'ditto', 'hdiutil', 'codesign'])
  assert.deepEqual(readdirSync(root), [])
  assert.ok(!execFileSync('/usr/bin/hdiutil', ['info'], { encoding: 'utf8' }).includes(root))
})


test('what the app notes beside itself: the run the person opened, and whether all is written', async (t) => {
  const x = setUp(t)
  mkdirSync(x.root, { recursive: true })
  assert.deepEqual([await x.installer.openedByPerson(), await x.installer.unwritten(), await x.installer.waiting()], [0, '', false])
  writeFileSync(join(x.root, 'opened-by-person'), '4321')
  writeFileSync(join(x.root, 'unwritten'), '')
  // Nothing says it could be recovered: it is in memory alone.
  assert.deepEqual([await x.installer.openedByPerson(), await x.installer.unwritten()], [4321, 'memory'])
  writeFileSync(join(x.root, 'recoverable'), '')
  assert.equal(await x.installer.unwritten(), 'busy')
  // The wait of a program that is there, and of one that has gone.
  writeFileSync(join(x.root, 'waiting'), String(process.pid))
  assert.equal(await x.installer.waiting(), true)
  writeFileSync(join(x.root, 'waiting'), '999999999')
  assert.equal(await x.installer.waiting(), false)
  writeFileSync(join(x.root, 'opened-by-person'), 'nonsense')
  assert.equal(await x.installer.openedByPerson(), 0)
})
