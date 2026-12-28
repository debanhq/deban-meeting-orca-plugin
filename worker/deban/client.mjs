// Talking to Deban Meeting on this computer: one request per connection to 127.0.0.1, signed, and
// every answer's signature checked. Nothing here reaches any other address.
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { BUILD } from './build.mjs'

export const PORT = BUILD.port
// An answer is at most a page of 500 lines.
const MAX_ANSWER = 4 * 1024 * 1024
const TIMEOUT_MS = 10000

export const mac = (secret, ...parts) => createHmac('sha256', secret).update(parts.join('\n')).digest('hex')
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

export class DebanError extends Error {
  constructor(code, status = 0) {
    super(code)
    this.code = code
    this.status = status
  }
}

export function exchange(port, method, path, body = '', headers = {}, timeout = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const sent = method === 'POST' ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}
    // Whether anything can have reached the other end: a request that never got there did nothing.
    let reached = false
    const failed = (error) => reject(Object.assign(error instanceof DebanError ? error : new DebanError('noAnswer'), { unsent: !reached }))
    const outgoing = request(
      { host: '127.0.0.1', port, method, path, agent: false, timeout, headers: { ...headers, ...sent } },
      (incoming) => {
        const chunks = []
        let size = 0
        incoming.on('data', (chunk) => {
          size += chunk.length
          if (size > MAX_ANSWER) outgoing.destroy(new DebanError('tooLarge'))
          else chunks.push(chunk)
        })
        incoming.on('end', () => resolve({ status: incoming.statusCode, headers: incoming.headers, body: Buffer.concat(chunks) }))
        incoming.on('error', () => reject(new DebanError('noAnswer')))
      }
    )
    outgoing.on('socket', (socket) => socket.once('connect', () => (reached = true)))
    outgoing.on('timeout', () => outgoing.destroy(new DebanError('noAnswer')))
    outgoing.on('error', failed)
    outgoing.end(method === 'POST' ? body : undefined)
  })
}

export function parsed({ status, body }) {
  let value
  try {
    value = JSON.parse(body.toString('utf8'))
  } catch {
    throw new DebanError('badAnswer', status)
  }
  if (status >= 400) throw new DebanError(String(value?.error ?? 'failed'), status)
  return value
}

/** Calls made with the key of an established connection. */
export function connected({ port, id, key, now = () => Date.now() }) {
  return async function call(method, path, content, { timeout } = {}) {
    const body = method === 'POST' ? JSON.stringify(content ?? {}) : ''
    const time = String(Math.floor(now() / 1000))
    const nonce = randomBytes(16).toString('hex')
    const answer = await exchange(port, method, path, body, {
      'X-Deban-Conn': id,
      'X-Deban-Time': time,
      'X-Deban-Nonce': nonce,
      'X-Deban-Sign': mac(key, 'deban1', method, path, time, nonce, sha256(body))
    }, timeout)
    // A refusal for want of a signature cannot be signed; everything Deban answers otherwise is.
    if (answer.status !== 401) {
      const expected = mac(key, 'deban1-response', nonce, String(answer.status), sha256(answer.body))
      if (answer.headers['x-deban-sign'] !== expected) throw new DebanError('impostor', answer.status)
    }
    return parsed(answer)
  }
}
