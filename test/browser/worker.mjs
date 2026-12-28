// The switch for keeping the sound, and the three things that must be said: the computer's sound is
// not recorded, the recorder cannot be reached, the recording has stopped.
//   node test/browser/worker.mjs [--shots <folder>]
import assert from 'node:assert/strict'
import { begin, NAMES, sleep } from './helper.mjs'

const n = NAMES.en
const t = await begin({ width: 350 })
const { page, fake, step, named, has, says, until, at, gone } = t
const click = (selector) => page.click(selector)
const checked = () => page.evaluate(`${at('#start-saves')}.checked`)
const yes = async () => {
  await has('#live-consent')
  await sleep(700)
  await click('#live-consent')
  await has(named(n.pause))
}

try {
  await step('the switch shows what Deban holds, and moving it changes that', async () => {
    await has('#record')
    await click('#record')
    await yes()
    await click(named(n.end))
    await has('#live-new')
    await click('#live-new')
    if (!(await page.evaluate(`Boolean(${at('#start-saves')})`))) await click('#record')
    await has('#start-saves')
    assert.equal(await checked(), false)
    await says('#saves-card', n.saves)
    await click('#start-saves')
    await t.posted('/v1/setup/saves_audio', { on: true })
    assert.equal(fake.state.savesAudio, true)
    assert.equal(await checked(), true)
  })

  await step('a change Deban could not keep is not shown as made', async () => {
    fake.state.savesRefusal = 'not_saved'
    await click('#start-saves')
    await until(`document.querySelector('.issue.disk') && document.querySelector('#start-saves')?.checked === true`)
    assert.equal(fake.state.savesAudio, true)
    fake.state.savesRefusal = undefined
    await t.noSideways('switch refused')
  })

  await step('computer sound that is not recorded is said, with the way to the settings', async () => {
    await yes()
    fake.state.sound = { meeting: fake.state.current, microphone: { level: 0.4, heard: 'yes' }, computer: { level: 0, heard: 'no' }, notice: 'computer_denied' }
    await says('#live-sound', n.computerMissing)
    await has('#meter-computer.alert')
    await click('#live-settings')
    await t.posted('/v1/setup/settings', { which: 'computer' })
    await t.noSideways('no computer sound')
    await t.shot('no-computer-sound')
    fake.state.sound = { ...fake.state.sound, computer: { level: 0.5, heard: 'yes' }, notice: null }
    await gone('#live-sound')
  })

  await step('a recording that stopped is said, and the page no longer says it records', async () => {
    fake.set({ saved: 'part', stoppedAt: Math.floor(Date.now() / 1000), recordingFailed: true })
    await says('#live-off', n.stopped)
    await says('#live-status', n.stopped)
    await has('.timer.off')
    await t.noSideways('stopped')
    await t.shot('stopped')
  })

  await step('a recorder that stops answering is not said to be recording', async () => {
    fake.state.hang = (method, path) => path.startsWith('/v1/')
    await until(`document.getElementById('app').innerText.includes(${JSON.stringify(n.reach)})`)
    assert.equal(await page.evaluate(`Boolean(document.querySelector('.timer:not(.paused):not(.off) .dot'))`), false)
    await t.noSideways('unreachable')
    await t.shot('unreachable')
    fake.state.hang = undefined
  })

  await t.done()
} finally {
  await t.close()
}
