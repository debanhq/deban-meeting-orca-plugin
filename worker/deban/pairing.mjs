// Connecting to Deban once. A one-time secret reaches both sides outside the port: written to a
// file only this account can read, in the one folder Deban looks in. One request proves the plugin
// holds it, Deban proves the same back, and the person agrees once in Deban's window.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmod, lstat, mkdir, rm, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import path from 'node:path'
import { BUILD } from './build.mjs'
import { DebanError, exchange, mac, parsed } from './client.mjs'

/** The system's idea of the home folder, as Deban asks for it, whatever HOME says. */
export const pairFolder = () => path.join(userInfo().homedir, 'Library', 'Application Support', BUILD.support, 'pair')

const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const post = async (port, at, body) => parsed(await exchange(port, 'POST', at, JSON.stringify(body)))

async function privateFolder(folder) {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  if (!(await lstat(folder)).isDirectory()) throw new DebanError('pair_file')
  await chmod(folder, 0o700)
}

/**
 * The one-time file, written before Deban is started: an app that is already running opens its
 * port only for a fresh one. Deban deletes it as it takes it; `discard` is for when it did not.
 */
export async function prepareSecret(folder = pairFolder()) {
  await privateFolder(folder)
  const secret = randomBytes(32)
  const name = randomBytes(16).toString('hex')
  const file = path.join(folder, name)
  await writeFile(file, secret.toString('hex'), { flag: 'wx', mode: 0o600 })
  await chmod(file, 0o600)
  return { secret, name, discard: () => rm(file, { force: true }) }
}

// What Deban's refusals and answers are called here.
const OUTCOMES = { denied: 'pairDenied', expired: 'pairExpired', taken: 'taken', failed: 'notSaved' }

/**
 * One click in Deban's window. `show` is given the four digits that window shows too.
 * Returns {id, key}; key is 64 hex digits.
 */
export async function pairWith(prepared, { port, show, sleep, now = () => Date.now(), timeoutMs = 130000, locale }) {
  const { secret, name } = prepared
  const nonce = randomBytes(16).toString('hex')
  let hello
  try {
    // With the panel's language, for the window that asks, where this plugin knows Deban takes it.
    hello = await post(port, '/v1/pair', { nonce, file: name, proof: mac(secret, 'deban-pair-client', name, nonce), ...(locale ? { locale } : {}) })
  } finally {
    await prepared.discard()
  }
  const proof = (label) => mac(secret, label, hello.pair_id, nonce, hello.server_nonce)
  if (!same(hello.proof, proof('deban-pair-server'))) throw new DebanError('impostor')
  // Where Deban has connected with no question there is nothing to compare in a window.
  if (hello.approved !== true) show(String(parseInt(proof('deban-pair-code').slice(0, 8), 16) % 10000).padStart(4, '0'))
  const until = now() + timeoutMs
  while (now() < until) {
    await sleep(1000)
    let answer
    try {
      answer = await post(port, '/v1/pair/status', { pair_id: hello.pair_id, proof: mac(secret, 'deban-pair-status', hello.pair_id) })
    } catch (error) {
      // Forgotten by Deban: the question has run out.
      if (error.code === 'not_found') break
      throw error
    }
    if (!same(answer.proof, mac(secret, 'deban-pair-result', hello.pair_id, answer.status))) throw new DebanError('impostor')
    if (answer.status === 'approved') return { id: hello.pair_id, key: proof('deban-connector-key') }
    if (answer.status !== 'waiting') throw new DebanError(OUTCOMES[answer.status] ?? 'failed')
  }
  throw new DebanError('pairExpired')
}
