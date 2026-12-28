// A meeting that has ended with a line Deban could not write yet: said for as long as it is so, in
// the panel and in what is copied, and gone once the line is written.
//   node test/browser/review-plugin-record-fourth.mjs [--shots <folder>]
import assert from 'node:assert/strict'
import { STRINGS } from '../../src/lib/i18n.js'
import { begin, NAMES, sleep } from './helper.mjs'

const n = NAMES.en
const t = await begin({ width: 350 })
const { page, fake, step, named, has, says, until, at, gone } = t
const click = (selector) => page.click(selector)

try {
  let meeting
  await step('ended with a line still unwritten: said, not to shut down, and in the copy', async () => {
    await has('#record')
    await click('#record')
    await has('#live-consent')
    await sleep(700)
    await click('#live-consent')
    await has(named(n.pause))
    meeting = fake.state.current
    fake.say('Sato', 'The last words.')
    await until(`document.querySelectorAll('#live-lines li.entry').length === 1`)
    fake.end = () => {
      fake.set({ state: 'finishing', unsaved: 1 }, meeting)
      fake.state.current = null
    }
    await click(named(n.end))
    await says('#live-unsaved-lines', n.unsaved)
    await click(named(n.copyAll))
    await has('#copy-all.done')
    const copied = await page.evaluate(`window.__copied`)
    assert.ok(copied.includes('The last words.') && copied.includes(STRINGS.en.copy_unfinished), copied)
    await t.noSideways('unwritten')
    await t.shot('unwritten')
  })

  await step('once written it is no longer said', async () => {
    fake.set({ state: 'final', unsaved: 0 }, meeting)
    await gone('#live-unsaved-lines')
    await has('#script')
    await click(named(n.copyAll))
    await has('#copy-all.done')
    assert.ok(!(await page.evaluate(`window.__copied`)).includes(STRINGS.en.copy_unfinished))
  })

  await t.done()
} finally {
  await t.close()
}
