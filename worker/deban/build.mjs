// Which Deban Meeting this plugin works with, all of it in one place. A build for trying out
// changes only this: its own identifier, port and folders, so that it never reaches another Deban.
// What people see the released app called, in the panel and the status bar. From 1.0.5 it is shown as
// 'Deban Meeting'; should that not hold up, 'Deban' here is the only change. Its file stays Deban.app.
const RELEASE_NAME = 'Deban Meeting'

const RELEASE = Object.freeze({
  // What people see that Deban called, in the panel and the status bar. To change when 1.0.4's
  // display name is settled.
  names: Object.freeze({ en: RELEASE_NAME, zh: RELEASE_NAME, 'zh-Hant': RELEASE_NAME, ja: RELEASE_NAME }),
  appId: 'app.deban.desktop',
  // Whether "end and quit" is offered for a Deban wherever it lies. The released one: only for the
  // copy this plugin downloaded, never for the person's own. Clearing is that copy's either way.
  quitAnywhere: false,
  appName: 'Deban.app',
  // The developer's team, checked on what answers on the port and on what is downloaded.
  team: '969VZL2M22',
  port: 47651,
  // The first Deban with what this plugin asks of it.
  minVersion: '1.0.5',
  // Under ~/Library/Application Support: the one-time pairing files, and the downloaded app.
  support: 'Deban-Orca',
  // Under the home folder: where that Deban keeps its speech models.
  models: ['.local', 'share', 'deban', 'models'],
  // The one release this version of the plugin downloads. Its size and checksum are filled in
  // once it is published; until then nothing is offered for download.
  release: Object.freeze({
    version: '1.0.6',
    url: 'https://github.com/debanhq/deban-meeting/releases/download/v1.0.6/Deban-1.0.6-macos-arm64.dmg',
    size: 271825122,
    sha256: 'e4ea4090e0ab70f65f3d654d58928b23b21930660542db0ce891b3e607e84d51'
  }),
  // What that release's first start downloads by itself, for the person to know before.
  modelBytes: 486_000_000,
  // Whether there is a page to send the person to for the app.
  downloadPage: true
})

// The Deban made for trying this out: beside the released one, and beside the trial one handed out
// before it (.trial, port 47652, deban-trial), sharing nothing with either. Nothing is published for
// it: the person is given the app, or the copy of this plugin is made with its disk image.
const TRIAL = Object.freeze({
  ...RELEASE,
  names: Object.freeze({ en: 'Deban Meeting Trial', zh: 'Deban Meeting 测试', 'zh-Hant': 'Deban Meeting 測試', ja: 'Deban Meeting テスト' }),
  appId: 'app.deban.desktop.trial2',
  // A trial app may be dragged into Applications by hand.
  quitAnywhere: true,
  // One file name whatever it shows: a copy under a later name replaces the one before it.
  appName: 'Deban 测试2.app',
  port: 47654,
  support: 'Deban-Orca-Trial2',
  models: ['.local', 'share', 'deban-trial2', 'models'],
  downloadPage: false,
  release: Object.freeze({ ...RELEASE.release, size: null, sha256: null })
})

export const BUILDS = Object.freeze({ release: RELEASE, trial: TRIAL })

// scripts/make-trial.mjs changes this one line in its copy.
export const BUILD = RELEASE
