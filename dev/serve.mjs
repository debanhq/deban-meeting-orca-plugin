// A stand-in for Orca, to try the panel in a browser. It never talks to Orca or to the network.
//   node dev/serve.mjs [--open] [--port 4173]
//
// The policies are copied from Orca v1.4.321 (github.com/stablyai/orca):
//   src/shared/plugins/frames/plugin-panel-shell.ts
//   src/renderer/src/components/plugins/frames/plugin-frame-element.tsx
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createSession } from '../worker/deban/session.mjs'
import { createMeetings } from '../worker/meetings.mjs'
import { recordHandlers } from '../worker/index.mjs'

// Desktop app: an isolated <webview> guest with its own origin; this header is on every response.
export const GUEST_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
  "media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; " +
  "frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
// Browser client: a srcdoc iframe with this sandbox attribute and this policy in a meta tag.
export const FRAME_CSP =
  "default-src 'none'; connect-src 'none'; script-src 'unsafe-inline'; " +
  "style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"
export const FRAME_SANDBOX = 'allow-scripts'

// Orca's frame variables for its default themes (src/renderer/src/assets/main.css).
const TOKENS = {
  light: {
    background: '#fff', foreground: '#0a0a0a', card: '#fff', muted: '#f5f5f5', 'muted-foreground': '#696969',
    border: '#e5e5e5', input: '#e5e5e5', primary: '#171717', 'primary-foreground': '#fafafa', ring: '#a1a1a1'
  },
  dark: {
    background: '#0a0a0a', foreground: '#f0f0f0', card: '#171717', muted: '#262626', 'muted-foreground': '#acacac',
    border: 'rgb(255 255 255 / 0.07)', input: 'rgb(255 255 255 / 0.15)', primary: '#e5e5e5',
    'primary-foreground': '#171717', ring: '#a1a1a1'
  }
}
const tokens = (scheme) =>
  Object.entries(TOKENS[scheme]).map(([name, value]) => `--orca-${name}:${value};`).join('')

const panelFile = new URL('../panel/index.html', import.meta.url)

// The part of `window.orca` this panel can see. Every host call is recorded and refused.
function fakeOrca(config) {
  let locale = null
  const listeners = []
  const calls = []
  Object.defineProperty(window, '__orcaCalls', { value: calls })
  // Orca's own limits on what a panel sends: 64 KiB a message, 120 messages in 10 seconds.
  const times = []
  const bytes = (value) =>
    typeof value === 'string'
      ? new TextEncoder().encode(value).length
      : value && typeof value === 'object'
        ? Object.entries(value).reduce((sum, [key, inner]) => sum + 4 + bytes(key) + bytes(inner), 8)
        : 8
  async function request(name, input) {
    calls.push(['plugin.request', name])
    const refused = (code, message, more) => Object.assign(new Error(message), { code, ...more })
    const now = Date.now()
    while (times.length && times[0] <= now - 10000) times.shift()
    if (times.length >= 120) throw refused('rate_limited', 'too many panel requests', { retryAfterMs: times[0] + 10000 - now })
    times.push(now)
    if (bytes({ name, input }) > 64 * 1024) throw refused('too_large', 'panel message exceeds the size limit')
    const response = await fetch('/plugin', { method: 'POST', body: JSON.stringify({ name, input }) })
    if (!response.ok) throw refused('action_failed', 'the worker failed')
    return response.json()
  }
  const orca = {
    api: Object.freeze({ major: 1, minor: 10 }),
    host: Object.freeze({
      has: () => false,
      call: (method, params) => {
        calls.push([method, params])
        return Promise.reject(Object.assign(new Error('not permitted'), { code: 'not_permitted' }))
      }
    }),
    on: (name, handler) => {
      if (name === 'theme') listeners.push(handler)
      else calls.push(['on', name])
      return Object.freeze({ dispose() {} })
    }
  }
  if (config.desktop && config.worker) orca.plugin = Object.freeze({ request })
  if (config.desktop) {
    orca.shell = Object.freeze({
      openExternal: (url) => {
        calls.push(['shell.openExternal', url])
        window.parent.postMessage({ fakeOrcaOpen: url }, '*')
        return Promise.resolve({ opened: false, reason: 'cancelled' })
      }
    })
  }
  Object.defineProperty(orca, 'locale', { get: () => locale || navigator.language, enumerable: true })
  Object.defineProperty(window, 'orca', { value: Object.freeze(orca) })
  function apply(hello) {
    if (hello.locale) locale = hello.locale
    if (!hello.scheme) return
    document.documentElement.classList.remove('light', 'dark')
    document.documentElement.classList.add(hello.scheme)
    document.getElementById('orca-design-tokens').textContent = `:root{${hello.tokens}}`
    listeners.forEach((listener) => listener({ colorScheme: hello.scheme }))
  }
  window.addEventListener('message', (event) => {
    if (event.data && event.data.fakeHello) apply(event.data.fakeHello)
  })
  // As in Orca, the language and theme arrive after the panel's own script has run.
  setTimeout(() => apply(config.hello), 30)
}

// What Orca's browser client forbids in a panel: navigation, link clicks and form submission.
const FRAME_GUARDS = `
window.navigation?.addEventListener('navigate', (e) => { if (e.cancelable) e.preventDefault() })
window.open = () => null
window.addEventListener('click', (e) => { if (e.target.closest?.('a[href]')) e.preventDefault() }, true)
window.addEventListener('submit', (e) => e.preventDefault(), true)
`

export function panelDocument({ desktop, scheme, locale, worker }) {
  const hello = { locale, scheme, tokens: tokens(scheme) }
  const config = JSON.stringify({ desktop, hello, worker }).replaceAll('<', '\\u003c')
  const policy = desktop ? '' : `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">\n`
  return (
    `<!doctype html>\n<html class="${scheme}">\n<head>\n<meta charset="utf-8">\n${policy}` +
    // Without it the browser itself asks this server for a tab icon, which Orca's frame does not.
    '<link rel="icon" href="data:,">\n' +
    `<style id="orca-design-tokens">:root{${tokens(scheme)}}</style>\n` +
    `<script>\n'use strict';\n${desktop ? '' : FRAME_GUARDS};(${fakeOrca})(${config})\n</script>\n</head>\n` +
    readFileSync(panelFile, 'utf8')
  )
}

const attribute = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

function hostPage(options, panelOrigin) {
  const { desktop, scheme, locale, width } = options
  const frame = desktop
    ? `<iframe id="panel" src="${attribute(`${panelOrigin}/panel?scheme=${scheme}&locale=${locale}`)}"></iframe>`
    : `<iframe id="panel" sandbox="${FRAME_SANDBOX}" srcdoc="${attribute(panelDocument(options))}"></iframe>`
  const select = (name, value, values) =>
    `<label>${name} <select name="${name}">${values
      .map(([v, label]) => `<option value="${v}"${v === value ? ' selected' : ''}>${label}</option>`)
      .join('')}</select></label>`
  return `<!doctype html>
<meta charset="utf-8">
<link rel="icon" href="data:,">
<title>Fake Orca host: Deban Meeting panel</title>
<style>
  body { margin: 0; font: 13px/1.5 system-ui, sans-serif; background: #888; color: #111; }
  header { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 8px 12px; background: #eee; }
  iframe { display: block; margin: 12px; width: ${width}px; height: calc(100vh - 100px); border: 1px solid #000; background: #fff; }
  output { padding: 0 12px; }
</style>
<header>
  <strong>Fake Orca host (testing only)</strong>
  ${select('mode', desktop ? 'desktop' : 'web', [['desktop', 'Desktop app'], ['web', 'Browser client']])}
  ${select('theme', scheme, [['dark', 'Dark'], ['light', 'Light']])}
  ${select('language', locale, [['en', 'English'], ['zh', '中文'], ['ja', '日本語'], ['zh-Hant', '繁體 (shows English)']])}
  ${select('width', String(width), [['220', '220 px'], ['280', '280 px'], ['350', '350 px'], ['500', '500 px']])}
  <output id="note">Changing a setting reloads the panel.</output>
</header>
${frame}
<script>
  for (const select of document.querySelectorAll('select')) {
    select.onchange = () => {
      const query = new URLSearchParams([...document.querySelectorAll('select')].map((s) => [s.name, s.value]))
      location.search = query
    }
  }
  addEventListener('message', (event) => {
    if (event.data && event.data.fakeOrcaOpen) {
      document.getElementById('note').textContent = 'Orca would ask before opening ' + event.data.fakeOrcaOpen + '. Nothing was opened.'
    }
  })
</script>
`
}

function optionsFrom(query) {
  const width = Number(query.get('width'))
  return {
    desktop: query.get('mode') !== 'web',
    scheme: query.get('theme') === 'light' || query.get('scheme') === 'light' ? 'light' : 'dark',
    locale: (query.get('language') ?? query.get('locale') ?? 'en').replace(/[^A-Za-z-]/g, ''),
    width: width >= 200 && width <= 1200 ? width : 350
  }
}

function listen(port, handler) {
  const server = createServer(handler)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

/**
 * Starts the host page and, on another origin, the panel. `requests` records every request made.
 * With `recording`, the plugin's real worker answers the panel, with what it touches on the computer
 * stood in for by the caller. What it shows in the status bar is written down in `statusBar`, and
 * what it keeps is in `stored`. Anything else it might ask of Orca is refused.
 */
export async function startHost({ port = 0, recording } = {}) {
  const requests = []
  const statusBar = []
  const secrets = new Map()
  const stored = new Map()
  const orcaHost = {
    call: async (method, params) => {
      if (method === 'secrets.get') return { value: secrets.get(params.key) ?? null }
      if (method === 'secrets.set') return secrets.set(params.key, params.value), { ok: true }
      if (method === 'secrets.delete') return secrets.delete(params.key), { ok: true }
      if (method === 'statusBar.update') return statusBar.push(params), { ok: true }
      if (method === 'storage.get') return { value: stored.get(params.key) ?? null }
      if (method === 'storage.set') return stored.set(params.key, structuredClone(params.value)), { ok: true }
      throw new Error(`not stood in for: ${method}`)
    }
  }
  const meetings = createMeetings(orcaHost)
  const session = recording && createSession(orcaHost, { ...recording, meetings })
  const worker = session && recordHandlers(session, { host: orcaHost, meetings })
  const answer = (request, response) => {
    const body = []
    request.on('data', (chunk) => body.push(chunk))
    request.on('end', async () => {
      try {
        const { name, input } = JSON.parse(Buffer.concat(body).toString('utf8'))
        // Without a recording the plugin has no answer to what the recording pages ask.
        if (!Object.hasOwn(worker, name)) return response.writeHead(404).end()
        const output = await worker[name](input)
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(output))
      } catch (error) {
        console.error(error)
        response.writeHead(500).end()
      }
    })
  }
  const send = (response, body, headers = {}) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
    response.end(body)
  }
  const handler = (name, routes) => (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    requests.push({ server: name, path: url.pathname })
    if (worker && name === 'panel' && request.method === 'POST' && url.pathname === '/plugin') return answer(request, response)
    const route = routes[url.pathname]
    if (route) return route(url.searchParams, response)
    response.writeHead(url.pathname === '/favicon.ico' ? 204 : 404).end()
  }
  const panel = await listen(
    0,
    handler('panel', {
      '/panel': (query, response) =>
        send(response, panelDocument({ ...optionsFrom(query), desktop: true, worker: Boolean(worker) }), {
          'Content-Security-Policy': GUEST_CSP,
          'X-Content-Type-Options': 'nosniff'
        })
    })
  )
  const panelOrigin = `http://127.0.0.1:${panel.address().port}`
  const host = await listen(
    port,
    handler('host', { '/': (query, response) => send(response, hostPage(optionsFrom(query), panelOrigin)) })
  )
  return {
    hostUrl: `http://127.0.0.1:${host.address().port}/`,
    panelUrl: `${panelOrigin}/panel`,
    requests,
    statusBar,
    stored,
    close: () => {
      session?.stop()
      host.close()
      panel.close()
      host.closeAllConnections()
      panel.closeAllConnections()
    }
  }
}

// Tried by hand: a Mac that can record and has no Deban Meeting yet. Nothing on the computer is
// looked at or started.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const value = args.indexOf('--port') >= 0 ? Number(args[args.indexOf('--port') + 1]) : 4173
  const recording = {
    machine: () => '',
    find: async () => null,
    isDeban: async () => false,
    aiSet: async () => false,
    installer: { path: '', offer: () => ({ version: '1.0.5', bytes: 271_000_000, modelBytes: 486_000_000, host: 'github.com' }), present: async () => false, running: async () => false }
  }
  const host = await startHost({ port: value, recording }).catch(() => startHost({ port: 0, recording }))
  console.log(`Panel:  ${host.hostUrl}`)
  console.log('Press Ctrl-C to stop.')
  if (args.includes('--open')) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
    spawn(opener, [host.hostUrl], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
  }
}
