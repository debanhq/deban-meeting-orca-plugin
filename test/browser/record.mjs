// The main way through the panel: the first use, what macOS is asked, a meeting from the yes to
// what follows it, copying, and an earlier meeting. See helper.mjs for what is stood in for.
//   node test/browser/record.mjs [--shots <folder>]
import assert from 'node:assert/strict'
import { begin, NAMES, sleep } from './helper.mjs'

const n = NAMES.en
const t = await begin({ installed: false, width: 350 })
const { page, fake, world, step, named, has, says, until, text, gone, at } = t
Object.assign(fake.state, { setup: { permissions: { microphone: 'notAsked', computer: 'notAsked' }, names: [] } })

const click = (selector) => page.click(selector)
const starts = () => t.asked('POST /v1/meeting/start')
const todo = (uid, words) => ({ text: words, uid })

try {
  await step('a first use shows the download at once, and fetches nothing before its press', async () => {
    await has('#live-get')
    assert.equal((await text('#live-get')).trim(), n.download)
    await says('#live-offer', '758 MB')
    assert.equal(world.progress, null)
    assert.deepEqual(world.opened, [])
    await t.noSideways('first use')
    await t.shot('first-use')
  })

  await step('the download shows how far it is, then goes on to what macOS has to allow', async () => {
    await click('#live-get')
    for (const from = Date.now(); !world.progress && Date.now() - from < 20_000; ) await sleep(50)
    world.progress(135_000_000, 271_731_938)
    await until(`document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') === '50'`)
    world.finish()
    await has(named(`${n.allow} ${n.computer}`))
    assert.equal(starts(), 0)
    await t.shot('permissions')
  })

  await step('a permission being asked turns', async () => {
    await click(named(`${n.allow} ${n.computer}`))
    await t.posted('/v1/setup/permission', { which: 'computer' })
    fake.state.setup = { permissions: { microphone: 'granted', computer: 'asking' }, names: [] }
    await has('#asking-computer .spin')
    await t.noSideways('asking')
  })

  await step('computer sound that was refused is said before a meeting can be started, with the settings', async () => {
    fake.state.setup = { permissions: { microphone: 'granted', computer: 'denied' }, names: [] }
    await has('#live-consent, #denied-computer')
    await sleep(2500)
    await says('#app', n.computerMissing)
    await has('[id^="settings-computer"], #live-settings')
  }, { goOn: true })

  await step('once allowed, the start page comes', async () => {
    fake.state.setup = { permissions: { microphone: 'granted', computer: 'granted' }, names: [] }
    await has('#live-consent')
  })

  await step('the yes is not taken from a double click or with the page’s first moment', async () => {
    assert.equal((await text('#live-consent')).trim(), n.consent)
    await says('#app', n.question)
    // Home again, and a double click whose second press lands where the yes comes to stand.
    await click('#back')
    await has('#record')
    await click('#record')
    await has('#live-consent')
    await click('#live-consent')
    const box = await page.evaluate(`(() => { const b = ${at('#live-consent')}.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
    await sleep(700)
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...box, button: 'left', clickCount: 2 })
    await sleep(400)
    assert.equal(starts(), 0)
  })

  await step('one press on the yes starts the meeting; captions arrive', async () => {
    await sleep(700)
    await click('#live-consent')
    await has(named(n.pause))
    assert.equal(starts(), 1)
    assert.ok(fake.state.agreed)
    fake.say('Sato', 'I will fix it by Friday.', { lang: 'en' })
    fake.say('', 'Fine.', { self: true })
    await until(`document.querySelectorAll('#live-lines li.entry').length === 2`)
    await t.noSideways('recording')
    await t.shot('recording')
  })

  await step('pause and resume are asked of Deban, and the page says which it is', async () => {
    await click(named(n.pause))
    await has(named(n.resume))
    await says('#live-status', n.paused)
    assert.equal(t.asked(`POST /v1/meeting/${fake.state.current}/pause`), 1)
    await click(named(n.resume))
    await has(named(n.pause))
    assert.equal(t.asked(`POST /v1/meeting/${fake.state.current}/resume`), 1)
  })

  let first
  await step('ending shows that it is being worked on, then what follows a meeting', async () => {
    first = fake.state.current
    world.ai = true
    const heard = fake.meetings.get(first).lines
    // Held back at "finishing" until the test lets it be final.
    const end = fake.end
    fake.end = () => {
      fake.set({ state: 'finishing' }, first)
      fake.state.current = null
    }
    await click(named(n.end))
    await until(`!document.querySelector('[aria-label="${n.pause}"]')`)
    await says('#app', n.processing)
    fake.end = end
    fake.set({
      state: 'final',
      summary: [todo(heard[0].id, 'The fix comes on Friday.')],
      decisions: [todo(heard[0].id, 'Ship on Friday.')],
      todos: [todo(heard[0].id, 'Fix the bug'), todo(null, 'Write the notes')],
      hasAudio: true
    }, first)
    await has('#todos')
    await has('#summary')
    await has('#decisions')
    await says('#script', 'I will fix it by Friday.')
    await has(named(n.reveal))
    await has('#todo-1 .nosource')
    await t.noSideways('after')
    await t.shot('after-ai')
  })

  await step('copy all puts everything on the clipboard and the button turns to a tick', async () => {
    await click(named(n.copyAll))
    await has('#copy-all.done [data-icon="check"]')
    await says('#said', n.copied)
    const copied = await page.evaluate(`window.__copied`)
    for (const words of ['Weekly sync', 'The fix comes on Friday.', 'Ship on Friday.', 'Fix the bug', 'Write the notes', 'I will fix it by Friday.']) {
      assert.ok(copied.includes(words), `copy all lacks: ${words}\n${copied}`)
    }
    await has('#copy-all:not(.done)')
  })

  await step('with a to-do ticked only that is copied', async () => {
    await click('#todo-check-0')
    await has(named(n.copyN(1)))
    await click(named(n.copyN(1)))
    await has('#copy-all.done')
    const copied = await page.evaluate(`window.__copied`)
    assert.ok(copied.includes('Fix the bug') && copied.includes('I will fix it by Friday.'), copied)
    for (const words of ['Write the notes', 'Ship on Friday.', 'The fix comes on Friday.']) assert.ok(!copied.includes(words), `also copied: ${words}\n${copied}`)
  })

  await step('the meeting is listed, and opens again from the list', async () => {
    await click('#back')
    await says('#recent', 'Weekly sync')
    await t.shot('home')
    await click(`#recent-${first}`)
    await has('#todos')
    await says('#script', 'I will fix it by Friday.')
  })

  await step('without an AI service only the transcript follows, with no word about it', async () => {
    world.ai = false
    await click('#live-new')
    if (!(await page.evaluate(`Boolean(${at('#live-consent')})`))) await click('#record')
    await has('#live-consent')
    await sleep(700)
    await click('#live-consent')
    await has(named(n.pause))
    fake.say('Sato', 'Only words this time.')
    await until(`document.querySelectorAll('#live-lines li.entry').length === 1`)
    await click(named(n.end))
    await says('#script', 'Only words this time.')
    await has(named(n.copyAll))
    for (const part of ['#summary', '#decisions', '#todos', '#after-none']) assert.equal(await text(part), null, part)
    await t.shot('after-no-ai')
  })

  await t.done()
} finally {
  await t.close()
}
