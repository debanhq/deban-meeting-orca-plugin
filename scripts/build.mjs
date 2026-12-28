// Joins src/ into the one HTML file Orca loads. Orca's browser client allows inline scripts only.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BUILD } from '../worker/deban/build.mjs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const SOURCES = ['app-name', 'text', 'meeting-record', 'short', 'presence', 'calendar', 'i18n-record', 'i18n-hant', 'i18n']
  .map((name) => `src/lib/${name}.js`)
  .concat('src/parts.js', 'src/after-view.js', 'src/calendar-view.js', 'src/agent-view.js', 'src/record-view.js', 'src/app.js')

/** The panel, for the Deban whose names are given: the released one unless told otherwise. */
export function buildPanel(names = BUILD.names) {
  const script = SOURCES.map((path) => {
    // The one file that reads the build's settings gets the names themselves.
    const source = path === 'src/lib/app-name.js'
      ? read(path).replace('export const APP = BUILD.names', `export const APP = ${JSON.stringify(names)}`)
      : read(path)
    const code = source
      .replace(/^import .*\n/gm, '')
      .replace(/^export (?=(async |function |const |let |class ))/gm, '')
    if (/^(import|export)\b/m.test(code)) throw new Error(`${path}: an import or export the build cannot join`)
    return `// ---- ${path}\n${code}`
  }).join('\n')
  if (/<\/script|<!--/i.test(script)) throw new Error('the script would end its own element')
  const styles = read('src/panel.css')
  return read('src/panel.html')
    .replace('/*@styles*/', () => styles.trimEnd())
    .replace('/*@scripts*/', () => `;(() => {\n'use strict'\n${script}})()`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('panel/index.html', root), buildPanel())
}
