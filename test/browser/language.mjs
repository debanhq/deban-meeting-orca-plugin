// The meeting's language on the start page and in the meeting, in each language of the panel; where
// Deban remembers none; a desktop app from before; and the offer of a newer recorder. See helper.mjs
// for what is stood in for.
//   node test/browser/language.mjs [--shots <folder>]
import assert from 'node:assert/strict'
import { begin, FEATURES, sleep } from './helper.mjs'

const NAMES = {
  'en-US': { group: 'Meeting language', ja: 'Japanese', zh: 'Chinese', en: 'English' },
  'zh-CN': { group: '会议语言', ja: '日语', zh: '中文', en: '英语' },
  'zh-TW': { group: '會議語言', ja: '日語', zh: '中文', en: '英語' },
  'ja-JP': { group: '会議の言語', ja: '日本語', zh: '中国語', en: '英語' }
}

async function opened(locale, state = {}) {
  const t = await begin({ installed: true, width: 380, locale })
  Object.assign(t.fake.state, { features: [...FEATURES, 'meeting_language'], meetingLanguage: 'ja', ...state })
  // Connected first, with nothing that records.
  await t.has('#live-link')
  await t.page.click('#live-link')
  await t.until(`!document.querySelector('#live-link-status') && !document.querySelector('#live-link')`)
  return t
}
const pressed = (t) => t.page.evaluate(`[...document.querySelectorAll('.tongues button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.id)`)
const run = async (t, work) => {
  try {
    await work()
    await t.done()
  } finally {
    await t.close()
  }
}

for (const [locale, n] of Object.entries(NAMES)) {
  const t = await opened(locale)
  const { page, fake, step, has, says, text } = t
  await run(t, async () => {
    await step(`${locale}: what Deban remembers is picked, another can be, and nothing is told before the start`, async () => {
      await page.click('#record')
      await has('#tongue-ja')
      assert.deepEqual(await pressed(t), ['tongue-ja'])
      for (const code of ['ja', 'zh', 'en']) assert.equal((await text(`#tongue-${code}`)).trim(), n[code])
      assert.equal(await page.evaluate(`document.querySelector('#language-name').getAttribute('aria-label')`), n.group)
      await page.click('#tongue-en')
      await t.until(`document.querySelector('#tongue-en')?.getAttribute('aria-pressed') === 'true'`)
      assert.equal(fake.state.meetingLanguage, 'ja')
      await t.noSideways('start page')
      await t.shot(`language-start-${locale}`)
    })
    await step(`${locale}: the meeting is begun in it, and the title row says which`, async () => {
      await sleep(700)
      await page.click('#live-consent')
      await has('#live-language')
      assert.equal(fake.state.startLanguage, 'en')
      await says('.bar', n.en)
      await t.noSideways('meeting page')
      await t.shot(`language-meeting-${locale}`)
      await page.size(220, 800, 2)
      await sleep(300)
      await t.noSideways('meeting page, narrow')
      await t.shot(`language-meeting-narrow-${locale}`)
    })
  })
}

{
  const t = await opened('en-US', { meetingLanguage: '' })
  const { page, fake, step, has } = t
  await run(t, async () => {
    await step('with none remembered none is picked, and the yes cannot be pressed until one is', async () => {
      await page.click('#record')
      await has('#tongue-ja')
      assert.deepEqual(await pressed(t), [])
      assert.equal(await page.evaluate(`document.querySelector('#live-consent').disabled`), true)
      await t.shot('language-none')
      await page.click('#tongue-zh')
      await t.until(`document.querySelector('#live-consent')?.disabled === false`)
      await sleep(700)
      await page.click('#live-consent')
      await has('#live-language')
      assert.equal(fake.state.startLanguage, 'zh')
    })
  })
}

{
  const t = await opened('zh-CN', { features: FEATURES })
  const { page, fake, world, step, has, text } = t
  await run(t, async () => {
    await step('a desktop app from before: no three buttons, one short line that opens it', async () => {
      await page.click('#record')
      await has('#start-language-app')
      assert.equal(await page.evaluate(`document.querySelector('.tongues') === null`), true)
      assert.equal((await text('#start-language-app')).trim(), '会议语言在 Deban Meeting 里改')
      await t.shot('language-old-desktop')
      await page.click('#start-language-app')
      for (let i = 0; i < 100 && !world.shown.length; i++) await sleep(50)
      assert.equal(world.shown.length, 1)
      await sleep(700)
      await page.click('#live-consent')
      await has('[aria-label="暂停"]')
      assert.equal(await page.evaluate(`document.querySelector('#live-language') === null`), true)
      assert.equal(fake.state.startLanguage, null)
    })
  })
}

{
  // Never connected, the recorder not running: the page can show no language.
  const t = await begin({ installed: true, width: 380 })
  const { page, fake, step, has, says } = t
  Object.assign(fake.state, { features: [...FEATURES, 'meeting_language'], meetingLanguage: 'ja' })
  await run(t, async () => {
    await step('a yes from a page with no language wakes the recorder, records nothing, and shows the three', async () => {
      await page.click('#record')
      await has('#live-consent')
      assert.equal(await page.evaluate(`document.querySelector('.tongues') === null`), true)
      await sleep(700)
      await page.click('#live-consent')
      for (let i = 0; i < 100 && !fake.asking(); i++) await sleep(50)
      if (fake.asking()) fake.approve()
      await has('#tongue-ja[aria-pressed="true"]')
      await says('#app', 'Check the language, then start')
      assert.equal(t.asked('POST /v1/meeting/start'), 0)
      await t.shot('language-check')
      await sleep(700)
      await page.click('#live-consent')
      await has('#live-language')
      assert.equal(fake.state.startLanguage, 'ja')
    })
  })
}

{
  const t = await opened('en-US')
  const { page, fake, world, step, has, gone, text } = t
  await run(t, async () => {
    await step('an older downloaded recorder is offered the newer one, and changes to it on the press', async () => {
      world.offered = '1.0.6'
      fake.state.quittable = true
      world.running = true
      fake.state.onQuit = () => Object.assign(world, { up: false, running: false })
      await page.click('#record')
      await has('#start-update')
      assert.equal((await text('#start-update')).trim(), 'Update the recorder · 272 MB')
      assert.equal(world.progress, null)
      await t.shot('update-offered')
      await page.click('#start-update')
      for (let i = 0; i < 200 && !world.progress; i++) await sleep(50)
      world.progress(135_000_000, 271_731_938)
      await has('[role="progressbar"]')
      await t.shot('update-downloading')
      world.finish()
      await has('#live-consent')
      await gone('#start-update')
      assert.equal(fake.state.quits, 1)
      assert.equal(world.version, '1.0.6')
    })
  })
}
process.exit(process.exitCode ?? 0)
