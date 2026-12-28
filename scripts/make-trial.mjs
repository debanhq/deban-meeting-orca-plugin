// A copy of this plugin that works with the trial Deban alone, under its own id, so that it sits
// beside the released plugin and shares nothing with it.
//   node scripts/make-trial.mjs <folder that does not exist yet> [name] [--from <trial disk image>]
// With --from, the copy downloads its Deban from that file on this computer: the one made with this
// copy, checked by size, checksum, signature and notarization. Without it nothing is downloaded.
// With a name, the copy calls itself and that Deban by it everywhere, in every language: for a trial
// Deban built to show another name (DEBAN_SHOWN_NAME).
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILDS } from '../worker/deban/build.mjs'
import { buildPanel } from './build.mjs'

// What Orca needs of the plugin, and no more. The listing pictures are among them: the manifest names
// them, and Orca installs nothing whose named files are not all there.
const PARTS = ['orca-plugin.json', 'worker', 'panel', 'icons', 'docs/listing', 'LICENSE']
// A version nobody can take for a released one. It comes before the 0.4.0 it is a trial of.
export const TRIAL_VERSION = '0.4.0-trial.1'

export function makeTrial(out, { name, from } = {}) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  if (existsSync(out)) throw new Error(`already there: ${out}`)
  const image = from === undefined ? null : resolve(from)
  if (image && !(image.endsWith('.dmg') && statSync(image, { throwIfNoEntry: false })?.isFile())) {
    throw new Error(`not a disk image: ${image}`)
  }
  for (const part of PARTS) if (existsSync(join(root, part))) cpSync(join(root, part), join(out, part), { recursive: true })
  const edit = (file, from, to) => {
    const text = readFileSync(join(out, file), 'utf8')
    if (!text.includes(from)) throw new Error(`${file}: ${from} is not there`)
    writeFileSync(join(out, file), text.replace(from, to))
  }
  edit('worker/deban/build.mjs', 'export const BUILD = RELEASE', 'export const BUILD = TRIAL')
  if (image) {
    const bytes = readFileSync(image)
    const release = { url: 'https://local-file.invalid/trial.dmg', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
    edit('worker/deban/build.mjs', 'release: Object.freeze({ ...RELEASE.release, size: null, sha256: null })',
      `release: Object.freeze({ ...RELEASE.release, ...${JSON.stringify(release)} })`)
    writeFileSync(join(out, 'worker/deban/trial-source.mjs'), readFileSync(join(root, 'scripts/trial-source.mjs'), 'utf8'))
    edit('worker/deban/trial-source.mjs', 'export const IMAGE = null', `export const IMAGE = ${JSON.stringify(image)}`)
    edit('worker/deban/install.mjs', "import { BUILD } from './build.mjs'\n",
      "import { BUILD } from './build.mjs'\nimport { fromTheDisk } from './trial-source.mjs'\n")
    edit('worker/deban/install.mjs', '  fetching = fetch,\n', '  fetching = fromTheDisk,\n')
  }
  const names = name ? { en: name, zh: name, 'zh-Hant': name, ja: name } : BUILDS.trial.names
  if (name) edit('worker/deban/build.mjs', `names: Object.freeze({ en: '${BUILDS.trial.names.en}', zh: '${BUILDS.trial.names.zh}', 'zh-Hant': '${BUILDS.trial.names['zh-Hant']}', ja: '${BUILDS.trial.names.ja}' }),`,
    `names: Object.freeze(${JSON.stringify(names)}),`)
  const title = name ?? 'Deban Meeting (trial)'
  // The panel is made again, to call that Deban by its name.
  writeFileSync(join(out, 'panel', 'index.html'), buildPanel(names))
  edit('panel/index.html', "const PANEL_NAME = 'Deban Meeting'", `const PANEL_NAME = '${title.replace(/['\\]/g, '\\$&')}'`)
  // Nothing of the trial copy comes over the network, so nothing is said about a download.
  const manifest = join(out, 'orca-plugin.json')
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/ One-time download:[^."]*\./, ''))
  edit('orca-plugin.json', '"id": "deban-meeting"', '"id": "deban-meeting-trial"')
  edit('orca-plugin.json', '"name": "Deban Meeting"', `"name": ${JSON.stringify(title)}`)
  // So that the two can be told apart where both are on.
  edit('orca-plugin.json', '"title": "Deban Meeting",', `"title": ${JSON.stringify(title)},`)
  edit('orca-plugin.json', '"title": "Deban Meeting: ', `"title": "${title}: `)
  edit('orca-plugin.json', '"text": "Deban Meeting"', `"text": ${JSON.stringify(name ?? 'Deban trial')}`)
  const { screenshots, ...listed } = JSON.parse(readFileSync(manifest, 'utf8'))
  writeFileSync(manifest, `${JSON.stringify({ ...listed, version: TRIAL_VERSION }, null, 2)}\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--from')
  const [, from] = at < 0 ? [] : args.splice(at, 2)
  if (at >= 0 && !from) throw new Error('--from needs the disk image')
  makeTrial(resolve(args[0]), { name: args[1], from })
}
