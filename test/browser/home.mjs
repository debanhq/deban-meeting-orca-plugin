// The home page's calendar and the page about agents, pressed through in the real panel and worker.
// The "commands" are the stand-in's words, which run nothing: what is copied is compared as text.
// See helper.mjs for what is stood in for.
//   node test/browser/home.mjs [--shots <folder>]
import assert from 'node:assert/strict'
import { AGENT_STAND_INS } from '../fake-deban.mjs'
import { begin, FEATURES, sleep } from './helper.mjs'

const now = Date.now() / 1000
const day = (back) => now - back * 86_400
const key = (seconds) => {
  const at = new Date(seconds * 1000)
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}
const past = [1, 1.001, 40].map((back, n) => ({ id: String(n + 1).repeat(32), title: `meeting ${n + 1}`, title_by: 'user', started_at: day(back), duration: 1500, state: 'final', line_count: 3 }))

const t = await begin({ installed: true, width: 350 })
const { page, fake, step, has, gone, until, text, at } = t
Object.assign(fake.state, { features: [...FEATURES, 'title_by', 'agent_access'], past: { available: true, meetings: past, more: false } })
const click = async (selector) => (await has(selector), page.click(selector))
const listed = () => page.evaluate(`[...document.querySelectorAll('#recent .meet')].map((n) => n.id.slice(7, 8)).join('')`)
const height = () => page.evaluate(`document.querySelector('#calendar').getBoundingClientRect().height`)

try {
  await step('connected, the meetings are listed by day, newest first, under today’s week', async () => {
    await click('#live-link')
    await until(`document.querySelectorAll('#recent .meet').length === 3`)
    assert.equal(await listed(), '123')
    assert.equal(await page.evaluate(`document.querySelector('.day.sel').dataset.day`), key(now))
    await t.noSideways('home')
    await t.shot('home')
  })

  await step('the month is opened, a day picked shows that day alone and the calendar stays as tall; back to today', async () => {
    await click('#cal-month')
    const whole = await height()
    // A day with nothing, then back.
    const empty = key(day(3))
    if (await page.evaluate(`Boolean(document.querySelector('#day-${empty}:enabled'))`)) {
      await page.click(`#day-${empty}`)
      await has('#day-none')
      assert.equal(await text('#day-none'), '')
      assert.equal(await height(), whole)
    }
    await click('#cal-prev')
    assert.equal(await height(), whole)
    await click('#cal-today')
    await gone('#cal-prev')
    assert.equal(await listed(), '123')
  })

  await step('while a meeting is recorded its row and the button say so; a press on the button is today’s', async () => {
    await click('#record')
    await has('#live-consent')
    await sleep(700)
    await click('#live-consent')
    await has('#live-pause')
    await click('#back')
    await has('.meet.going')
    await has('.rec.going')
    await t.noSideways('recording')
    await t.shot('home-recording')
    await click(`#day-${key(now)}`)
    await until(`document.querySelectorAll('#recent .meet').length === 1`)
    await click('#record')
    await has('#live-end')
    await click('#live-end')
    await has('#live-new')
    await click('#back')
    await until(`document.querySelectorAll('#recent .meet').length === 4`)
    assert.equal(await page.evaluate(`document.querySelector('.day.sel').dataset.day`), key(now))
  })

  await step('letting agents look up meetings: off, then on with three commands, each copied as given', async () => {
    await click('#more')
    await click('#agent-access')
    await has('#agent-switch')
    assert.equal(await page.evaluate(`document.querySelector('#agent-switch').checked`), false)
    assert.equal(await page.evaluate(`document.querySelector('#agent-commands') === null`), true)
    await page.click('#agent-switch')
    for (const [name, words] of Object.entries(AGENT_STAND_INS)) {
      await click(`#agent-copy-${name}`)
      await until(`window.__copied === ${JSON.stringify(words)}`)
      await has(`#agent-copy-${name}.done`)
    }
    // Nothing of a command is on the page.
    assert.ok(!(await page.evaluate(`document.body.innerText`)).includes('stand-in'))
    await t.noSideways('agents')
    await t.shot('agent-on')
    await page.size(220, 800, 2)
    await sleep(300)
    await t.noSideways('agents, narrow')
    await page.click('#agent-switch')
    await gone('#agent-commands')
    assert.equal(fake.state.agentOn, false)
  })

  await step('a Deban with no switch for this: one button, which opens it', async () => {
    fake.state.features = [...FEATURES]
    await click('#back')
    await click('#more')
    await click('#agent-access')
    await has('#agent-open-app')
    assert.equal(await page.evaluate(`document.querySelector('#agent-switch') === null`), true)
    await page.click('#agent-open-app')
    for (let i = 0; i < 100 && !t.world.shown.length; i++) await sleep(50)
    assert.equal(t.world.shown.length, 1)
  })

  await t.done()
} finally {
  await t.close()
}
process.exit(process.exitCode ?? 0)
