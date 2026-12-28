// The fields the tests may make up are the ones the plugin's process sends, and the page reads no others.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SENT } from './sent.mjs'

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const worker = source('worker/deban/session.mjs') + source('worker/index.mjs')
const page = source('src/record-view.js')

test('every field of the list is one the worker writes', () => {
  for (const name of new Set(Object.values(SENT).flat())) {
    // As a key, a shorthand in an object, or a property read into one.
    assert.match(worker, new RegExp(`(\\b${name}\\s*:)|([{,]\\s*${name}\\s*[,}])|(\\.\\.\\.\\(${name}\\b)`), name)
  }
})

test('the page reads no field of the state or the meeting that is not sent', () => {
  for (const [, name] of page.matchAll(/\bshown\??\.(\w+)/g)) assert.ok(SENT.state.includes(name), `shown.${name}`)
  for (const [, name] of page.matchAll(/\bmeeting\??\.(\w+)/g)) assert.ok(SENT.meeting.includes(name), `meeting.${name}`)
  for (const [, name] of page.matchAll(/\bsetup\??\.(?!permissions|models)(\w+)/g)) assert.ok(SENT.setup.includes(name), `setup.${name}`)
})
