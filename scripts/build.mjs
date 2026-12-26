// Joins src/ into the one HTML file Orca loads. Orca's browser client allows inline scripts only.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const SOURCES = ['export-parser', 'marked-format', 'subtitles', 'record', 'sha256', 'reading', 'search', 'draft', 'i18n-send', 'i18n', 'sample']
  .map((name) => `src/lib/${name}.js`)
  .concat('src/send.js', 'src/app.js')

export function buildPanel() {
  const script = SOURCES.map((path) => {
    const code = read(path)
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
