// A stand-in for Deban Meeting 1.0.5's port for plugins, after its interface description and
// app/connector.py. It records nothing. The person's clicks in Deban's window are its methods:
// approve(), deny(), confirm(), refuse(), say(), end(). What the plugin does wrong is in `problems`.
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { lstatSync, readFileSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const mac = (secret, ...parts) => createHmac('sha256', secret).update(parts.join('\n')).digest('hex')
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const hex = (bytes = 16) => randomBytes(bytes).toString('hex')

// Stand-ins for what an agent is told to run: words that run nothing.
export const AGENT_STAND_INS = { claude: 'stand-in words for Claude Code', codex: 'stand-in words for Codex', orca: 'stand-in words for Orca' }

export async function startFakeDeban({ pairFolder, port = 0 } = {}) {
  const problems = []
  const requests = []
  const connections = new Map()
  const hellos = new Map()
  const nonces = new Set()
  const starts = new Map()
  const meetings = new Map()
  const state = { posted: [], locales: [], revealed: [], models: null, quittable: false, quitRefusal: '', quits: 0, ready: true, waiting: null, results: new Map(), current: null, asked: null, impostor: false, stopped: false, pauseInDeban: false }
  let nextLine = 0

  const refuse = (status, error) => Object.assign(new Error(error), { status, error })

  function readPairFile(name, proves) {
    if (!/^[0-9a-f]{32}$/.test(name)) throw refuse(403, 'pair_file')
    const file = join(pairFolder, name)
    let secret
    try {
      if ((lstatSync(pairFolder).mode & 0o777) !== 0o700) problems.push('pairing folder is not private')
      if ((lstatSync(file).mode & 0o777) !== 0o600) problems.push('pairing file is not private')
      secret = readFileSync(file, 'utf8')
    } catch {
      throw refuse(403, 'pair_file')
    }
    if (!/^[0-9a-f]{64}$/.test(secret)) throw refuse(403, 'pair_file')
    const bytes = Buffer.from(secret, 'hex')
    // Used up only by a request that proves it knows the secret.
    if (!proves(bytes)) throw refuse(403, 'proof')
    unlinkSync(file)
    return bytes
  }

  function pairing(path, body) {
    if (path === '/v1/pair') {
      // The language of the window that asks, from a plugin that says one.
      state.pairLocale = body.locale ?? null
      if (connections.size) throw refuse(409, 'already_connected')
      if (state.stopped) throw refuse(403, 'turned_off')
      if (state.waiting) throw refuse(429, 'asking')
      const secret = readPairFile(body.file, (key) => body.proof === mac(key, 'deban-pair-client', body.file, body.nonce))
      const hello = { id: hex(), secret, cn: body.nonce, sn: hex() }
      hellos.set(hello.id, hello)
      const proof = (label) => mac(secret, label, hello.id, hello.cn, hello.sn)
      const connection = { id: hello.id, key: Buffer.from(proof('deban-connector-key'), 'hex') }
      // The file named to it at its start, nothing connected before: connected with no question.
      const auto = state.launched === body.file && !state.everConnected
      if (auto) {
        state.everConnected = true
        connections.set(connection.id, connection.key)
        state.results.set(hello.id, 'approved')
      } else {
        state.waiting = { hello, connection, code: String(parseInt(proof('deban-pair-code').slice(0, 8), 16) % 10000).padStart(4, '0') }
      }
      return {
        pair_id: hello.id,
        server_nonce: hello.sn,
        proof: mac(state.impostor ? randomBytes(32) : secret, 'deban-pair-server', hello.id, hello.cn, hello.sn),
        ...(auto ? { approved: true } : {})
      }
    }
    if (path !== '/v1/pair/status') throw refuse(404, 'not_found')
    const hello = hellos.get(body.pair_id)
    if (!hello || state.forgotten === body.pair_id) throw refuse(404, 'not_found')
    if (body.proof !== mac(hello.secret, 'deban-pair-status', hello.id)) throw refuse(403, 'proof')
    const status = state.results.get(hello.id) ?? 'waiting'
    return { status, proof: mac(hello.secret, 'deban-pair-result', hello.id, status) }
  }

  const view = (id, after) => {
    const meeting = meetings.get(id)
    const lines = meeting.lines.filter((line) => line.id > after)
    return {
      id, state: meeting.state, reason: meeting.reason ?? null, complete: meeting.state === 'final', title: meeting.title,
      started_at: meeting.startedAt, duration: meeting.duration ?? null, line_count: meeting.lines.length,
      // As Deban 1.0.6: who named it.
      ...(state.features?.includes('title_by') ? { title_by: meeting.titleBy ?? '' } : {}), lines: lines.slice(0, fake.pageLines),
      more: lines.length > fake.pageLines, alerts: [], recording_failed: meeting.recordingFailed,
      // Left out, as by a Deban from before them, unless the test says.
      ...(meeting.inCopy === undefined ? {} : { recording_in_copy: meeting.inCopy, recording_copy_partial: meeting.copyPart === true }),
      // Likewise what there is of the recording, and when it stopped.
      ...(meeting.saved === undefined ? {} : { recording_saved: meeting.saved, recording_stopped_at: meeting.stoppedAt ?? null,
        recording_held: meeting.held === true, recording_from_copy: meeting.fromCopy === true }),
      unsaved_lines: meeting.unsaved ?? 0, missing_audio: meeting.missing, computer_silent: meeting.silent === true,
      ...(state.fault ? { fault: state.fault } : {}),
      // Left out, as by a Deban from before them, unless the test says.
      ...(state.features?.includes('saved_audio') ? { saves_audio: meeting.savesAudio ?? null, has_audio: meeting.hasAudio === true } : {}),
      ...(state.features?.includes('pauses') ? { pauses: meeting.pauses ?? [] } : {}),
      summary: meeting.summary, todos: meeting.todos, decisions: meeting.decisions
    }
  }

  function signed(method, path, query, connection, body) {
    const own = (id) => {
      const meeting = meetings.get(id)
      if (!meeting || meeting.connection !== connection) throw refuse(404, 'not_found')
      return meeting
    }
    const parts = path.split('/').slice(2)
    if (method === 'GET' && parts[0] === 'status') {
      const current = state.current && meetings.get(state.current)
      return {
        ready: state.ready, meeting: current?.connection === connection ? state.current : null,
        ...(state.models ? { models: state.models } : {}), ...(state.holding !== undefined ? { holding: state.holding } : {}),
        ...(state.startFailed ? { start_failed: true, ...(state.problem ? { problem: state.problem } : {}), ...(state.needBytes ? { need_bytes: state.needBytes } : {}) } : {}),
        quittable: state.quittable,
        ...(state.microphone ? { microphone: state.microphone } : {}),
        ...(state.fault ? { fault: state.fault } : {}),
        // Left out, as by a Deban from before them, unless the test says.
        ...(state.features ? { features: state.features, ai_pending: state.aiPending === true } : {}),
        ...(state.features?.includes('saved_audio') ? { saves_audio: state.savesAudio === true } : {}),
        // As Deban 1.0.6: empty only where nobody picked one and the system's is none of the three.
        ...(state.features?.includes('meeting_language') ? { meeting_language: state.meetingLanguage ?? '' } : {}),
        // As Deban 1.0.7: the switch that lets agents look up meetings. The commands come only with a change.
        ...(state.features?.includes('agent_access') ? { agent_access: { available: true, on: state.agentOn === true, problem: state.agentProblem ?? '' } } : {})
      }
    }
    if (method === 'POST' && path === '/v1/models/download') {
      if (!state.models) throw refuse(404, 'not_found')
      if (state.models.state === 'waiting' || state.models.state === 'failed') state.models = { ...state.models, state: 'downloading', done: 0 }
      return { models: state.models }
    }
    if (method === 'POST' && path === '/v1/quit') {
      if (state.quitRefusal) throw refuse(409, state.quitRefusal)
      state.quits += 1
      state.onQuit?.()
      if (state.current && meetings.get(state.current).connection === connection) fake.end()
      return { state: 'quitting' }
    }
    if (method === 'POST' && path === '/v1/locale') {
      if (!state.features?.includes('locale')) throw refuse(404, 'not_found')
      state.locales.push(JSON.parse(body).locale)
      return { locale: JSON.parse(body).locale }
    }
    if (method === 'POST' && path === '/v1/setup/saves_audio') {
      if (!state.features?.includes('saved_audio')) throw refuse(404, 'not_found')
      if (state.savesRefusal) throw refuse(507, state.savesRefusal)
      state.savesAudio = JSON.parse(body).on
      state.posted.push([path, JSON.parse(body)])
      return { saves_audio: state.savesAudio }
    }
    if (method === 'POST' && path === '/v1/setup/agent_access') {
      if (!state.features?.includes('agent_access')) throw refuse(404, 'not_found')
      const { on } = JSON.parse(body)
      state.posted.push([path, JSON.parse(body)])
      if (state.agentRefusal) throw refuse(507, state.agentRefusal)
      state.agentOn = on === true
      return { available: true, on: state.agentOn, problem: state.agentProblem ?? '', commands: state.agentOn && !state.agentProblem ? AGENT_STAND_INS : {} }
    }
    if (method === 'GET' && path === '/v1/meetings') {
      if (!state.features?.includes('past_meetings')) throw refuse(404, 'not_found')
      return state.past ?? { available: false, meetings: [], more: false }
    }
    if (method === 'POST' && parts[0] === 'meeting' && parts[2] === 'reveal') {
      if (!state.features?.includes('saved_audio')) throw refuse(404, 'not_found')
      const meeting = own(parts[1])
      if (state.revealRefusal) throw refuse(state.revealRefusal === 'failed' ? 500 : 409, state.revealRefusal)
      if (!meeting.hasAudio) throw refuse(409, 'no_audio')
      state.revealed.push(parts[1])
      return { revealed: true }
    }
    if (path.startsWith('/v1/setup')) {
      if (!state.features?.includes('setup')) throw refuse(404, 'not_found')
      if (method === 'GET') return state.setup
      if (state.setupRefusal) throw refuse(429, state.setupRefusal)
      state.posted.push([path, JSON.parse(body)])
      return { permissions: state.setup.permissions }
    }
    if (method === 'GET' && path === '/v1/sound') {
      // Deban 1.0.5 always answers: the two sides of its own meeting, or that there is none. `false`
      // stands in for a Deban from before there was such a thing.
      if (state.sound === false) throw refuse(404, 'not_found')
      if (state.sound) return state.sound
      const side = () => ({ level: 0, heard: 'notYet' })
      return state.current ? { meeting: state.current, microphone: side(), computer: side(), notice: null } : { meeting: null, notice: null }
    }
    if (method === 'POST' && path === '/v1/disconnect') {
      if (!state.features?.includes('disconnect')) throw refuse(404, 'not_found')
      if (state.disconnectUnsaved) return { state: 'connected', saved: false, recording: false }
      connections.delete(connection)
      return { state: 'disconnected', saved: true, recording: state.disconnectRecording ?? Boolean(state.current) }
    }
    if (method === 'POST' && path === '/v1/meeting/start') {
      // A Deban from before refuses any field.
      const { consent, locale, meeting_language, ...others } = JSON.parse(body || '{}')
      if (Object.keys(others).length) throw refuse(400, 'fields')
      if (consent !== undefined && !(state.features?.includes('consent') && consent === true)) throw refuse(400, 'fields')
      if (locale !== undefined && !state.features?.includes('locale')) throw refuse(400, 'fields')
      if (meeting_language !== undefined && !(state.features?.includes('meeting_language') && ['ja', 'zh', 'en'].includes(meeting_language))) throw refuse(400, 'fields')
      state.startLocale = locale ?? null
      state.startLanguage = meeting_language ?? null
      if (state.stopped) throw refuse(403, 'turned_off')
      if (!state.ready) throw refuse(409, 'not_ready')
      if (fake.busy || state.current) throw refuse(409, 'not_now')
      // Deban remembers the language of a meeting it begins.
      if (meeting_language !== undefined && !state.languageUnsaved) state.meetingLanguage = meeting_language
      const request = { id: hex(), connection, status: 'waiting' }
      starts.set(request.id, request)
      state.asked = request
      state.agreed = consent === true
      // Not written down, the request fails and nothing is begun; the answer to the POST is still 200.
      if (meeting_language !== undefined && state.languageUnsaved) Object.assign(request, { status: 'failed', reason: 'not_saved' })
      else if (state.agreed) fake.confirm()
      return { request: request.id, status: request.status, expires_in: 120 }
    }
    if (parts[0] === 'request') {
      const request = starts.get(parts[1])
      if (!request || request.connection !== connection) throw refuse(404, 'not_found')
      if (method !== 'GET') throw refuse(404, 'not_found')
      return { request: request.id, status: request.status, meeting: request.meeting ?? null, reason: request.reason ?? null }
    }
    if (method === 'GET' && parts[0] === 'meeting' && parts.length === 2) {
      own(parts[1])
      return view(parts[1], Number(query.get('after') ?? 0))
    }
    if (method === 'POST' && parts[0] === 'meeting' && parts.length === 3) {
      const meeting = own(parts[1])
      if (state.current !== parts[1]) throw refuse(409, 'not_running')
      if (parts[2] === 'end' && state.endRefusal) throw refuse(500, state.endRefusal)
      if (parts[2] === 'end') fake.end()
      else if (parts[2] === 'resume' && meeting.reason === 'paused_in_deban') throw refuse(409, 'paused_in_deban')
      else meeting.state = parts[2] === 'pause' ? 'paused' : 'recording'
      return { state: meeting.state }
    }
    throw refuse(404, 'not_found')
  }

  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      const url = new URL(request.url, 'http://127.0.0.1')
      requests.push(`${request.method} ${url.pathname}`)
      // Taken and never answered, as by a Deban that is stuck.
      if (state.hang?.(request.method, url.pathname)) return
      const cut = state.cut?.(request.method, url.pathname)
      // Lost on the way: nothing of it is carried out.
      if (cut === 'before') return request.socket.destroy()
      const answer = (status, content, sign) => {
        // Carried out, and the answer never arrives, as from a Deban that stops or is too slow.
        if (cut === 'after') return request.socket.destroy()
        // Carried out at once and answered late, as by a Deban that is busy.
        const late = state.slow?.(request.method, url.pathname)
        if (late) {
          state.slow = null
          return void setTimeout(() => answer(status, content, sign), late)
        }
        // No more is taken after this one, as by a Deban that goes just then.
        if (state.shutAfter === `${request.method} ${url.pathname}`) server.close()
        const data = Buffer.from(JSON.stringify(content))
        const headers = { 'Content-Type': 'application/json', 'Content-Length': data.length, Connection: 'close' }
        if (sign) headers['X-Deban-Sign'] = mac(sign.key, 'deban1-response', sign.nonce, String(status), sha256(data))
        response.writeHead(status, headers).end(data)
      }
      let sign = null
      try {
        if (request.headers.host !== `127.0.0.1:${server.address().port}`) problems.push('wrong host')
        if (request.headers.origin || request.headers['sec-fetch-site']) problems.push('sent as a web page would')
        if (url.pathname === '/v1/hello') return answer(200, { api: 1 })
        if (url.pathname.startsWith('/v1/pair')) return answer(200, pairing(url.pathname, JSON.parse(body)))
        const id = request.headers['x-deban-conn']
        const key = connections.get(id)
        const time = request.headers['x-deban-time']
        const nonce = request.headers['x-deban-nonce']
        const expected = key && mac(key, 'deban1', request.method, request.url, time, nonce, sha256(body))
        if (!key || request.headers['x-deban-sign'] !== expected) throw refuse(401, 'not_authorised')
        if (nonces.has(nonce) || Math.abs(Date.now() / 1000 - Number(time)) > 60) {
          problems.push('a request was replayed or stale')
          throw refuse(401, 'stale')
        }
        nonces.add(nonce)
        sign = { key: state.impostor ? randomBytes(32) : key, nonce }
        return answer(200, signed(request.method, url.pathname, url.searchParams, id, request.method === 'POST' ? body : undefined), sign)
      } catch (error) {
        if (!error.status) problems.push(`the stand-in failed: ${error.message}`)
        answer(error.status ?? 500, { error: error.error ?? 'failed' }, sign)
      }
    })
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))

  const fake = {
    port: server.address().port,
    problems,
    requests,
    state,
    meetings,
    connections,
    busy: false,
    pageLines: 500,
    /** The four digits Deban's window is asking about, or null. */
    asking: () => state.waiting?.code ?? null,
    approve() {
      const { hello, connection } = state.waiting
      connections.set(connection.id, connection.key)
      state.results.set(hello.id, 'approved')
      state.waiting = null
    },
    deny() {
      fake.answerPair('denied')
    },
    /** Any other end of the question: expired, taken, failed. */
    answerPair(status) {
      state.results.set(state.waiting.hello.id, status)
      state.waiting = null
    },
    waitingToStart: () => state.asked?.status === 'waiting',
    confirm(title = 'Weekly sync') {
      const id = hex()
      meetings.set(id, {
        connection: state.asked.connection, state: 'recording', title, startedAt: Date.now() / 1000, lines: [],
        recordingFailed: false, missing: [], summary: [], todos: [], decisions: []
      })
      state.current = id
      Object.assign(state.asked, { status: 'started', meeting: id })
      return id
    },
    refuse(status = 'denied', reason) {
      Object.assign(state.asked, { status, reason })
    },
    say(speaker, text, extra = {}) {
      const meeting = meetings.get(state.current)
      meeting.lines.push({ id: ++nextLine, at: meeting.lines.length * 3, speaker, self: false, text, translation: '', ...extra })
      return nextLine
    },
    /** Paused in Deban's own window, or what the meeting turns out to lack. */
    pauseInDeban() {
      Object.assign(meetings.get(state.current), { state: 'paused', reason: 'paused_in_deban' })
    },
    set(changes, id = state.current) {
      Object.assign(meetings.get(id), changes)
    },
    /** Deleted in Deban's window. What is returned brings it back, as from the trash there. */
    erase(id) {
      const meeting = meetings.get(id)
      meetings.delete(id)
      return () => meetings.set(id, meeting)
    },
    drop(id) {
      const meeting = meetings.get(state.current)
      meeting.lines = meeting.lines.filter((line) => line.id !== id)
    },
    end({ state: ending = 'final', reason } = {}) {
      Object.assign(meetings.get(state.current), { state: ending, reason })
      state.current = null
    },
    revoke() {
      connections.clear()
    },
    close() {
      return new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      })
    }
  }
  return fake
}
