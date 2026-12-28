// Fails while a text that goes out with a release still has something in braces to be filled in.
//   npm run check:release         before every release tag
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PAGES = ['README.md', 'docs/details.md']
const strings = (value) => (typeof value === 'string' ? [value] : Object.values(value ?? {}).flatMap(strings))

/** Each placeholder still standing, as "file: {name}". */
export function placeholders(root) {
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const texts = [...PAGES.map((file) => [file, read(file)]), ...strings(JSON.parse(read('orca-plugin.json'))).map((text) => ['orca-plugin.json', text])]
  return texts.flatMap(([file, text]) => (text.match(/\{[^{}\n]*\}/g) ?? []).map((found) => `${file}: ${found}`))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const left = placeholders(resolve(fileURLToPath(new URL('../', import.meta.url))))
  if (left.length) {
    console.error(`Still to be filled in before a release:\n  ${[...new Set(left)].join('\n  ')}`)
    process.exitCode = 1
  }
}
