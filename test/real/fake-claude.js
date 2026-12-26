#!/usr/bin/env node
// Stands in for Claude Code in the hand-off test: writes down what it was started with and what is
// typed into it. It shows the signs Orca waits for before it pastes a prompt (bracketed paste and
// palette reports on, then the prompt mark). It signs in nowhere and does nothing with the text.
const fs = require('node:fs')
const path = require('node:path')
process.title = 'claude'
const args = process.argv.slice(2)
const calls = path.join(require('node:os').homedir(), '.handoff-calls')
fs.mkdirSync(calls, { recursive: true })
const file = path.join(calls, `${Date.now()}-${process.pid}`)
fs.writeFileSync(`${file}.json`, JSON.stringify({ argv: args, cwd: process.cwd(), pid: process.pid }))
if (args[0] === '--version') {
  console.log('2.1.310 (Claude Code)')
  process.exit(0)
}
process.stdin.setRawMode?.(true)
process.stdout.write('\x1b[?2004h\x1b[?2031h')
process.stdout.write('stand-in agent for a test\r\n\u276f\u00a0')
const typed = []
process.stdin.on('data', (data) => {
  typed.push(data)
  fs.writeFileSync(`${file}.typed`, Buffer.concat(typed))
  if (data.includes(13)) process.stdout.write('\r\nstand-in: received\r\n\u276f\u00a0')
})
setTimeout(() => process.exit(0), 900_000)
