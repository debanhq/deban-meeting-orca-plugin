// A very small driver for headless Chrome over its DevTools protocol, so the tests need no packages.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// A headless Chromium of its own, where Playwright has put one: it is not the person's Chrome and
// makes no copy of an app to run from.
function headlessShell() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  if (!existsSync(cache)) return null
  const newest = readdirSync(cache).filter((name) => /^chromium_headless_shell-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  for (const name of newest) {
    for (const inside of readdirSync(join(cache, name)).filter((each) => each.startsWith('chrome-headless-shell-mac'))) {
      const program = join(cache, name, inside, 'chrome-headless-shell')
      if (existsSync(program)) return program
    }
  }
  return null
}

export async function launchChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'panel-chrome-'))
  const executable = process.env.CHROME ?? headlessShell() ?? (existsSync(MAC) ? MAC : 'google-chrome')
  const child = spawn(
    executable,
    [
      ...(executable.endsWith('chrome-headless-shell') ? [] : ['--headless=new']), '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
      '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-gpu',
      '--disable-background-networking', '--disable-component-update', '--disable-sync', '--hide-scrollbars',
      // The first keeps the sandboxed srcdoc frame in the page's process, where this driver can reach
      // it. The second stops Chrome on a Mac from running from a temporary copy of itself, which is
      // left behind, or half there, when it is not closed properly. One switch: a second would replace it.
      '--disable-features=IsolateSandboxedIframes,MacAppCodeSignClone',
      // A CI runner is thrown away, and only local test pages are opened.
      ...(process.env.CI ? ['--no-sandbox'] : []),
      'about:blank'
    ],
    { stdio: 'ignore' }
  )
  const gone = new Promise((resolve) => child.once('exit', resolve))
  const running = () => child.exitCode === null && child.signalCode === null
  // Waits for the process to have left; only one that will not leave is ended.
  const leave = async (patience) => {
    for (const signal of [null, 'SIGTERM', 'SIGKILL']) {
      if (signal && running()) child.kill(signal)
      if (!running()) break
      await Promise.race([gone, wait(patience)])
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  const portFile = join(profile, 'DevToolsActivePort')
  for (let i = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); i++) {
    if (i > 300) {
      await leave(5000)
      throw new Error('Chrome did not start')
    }
    await wait(100)
  }
  const [port, path] = readFileSync(portFile, 'utf8').split('\n')
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  let nextId = 0
  const pending = new Map()
  const listeners = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id === undefined) {
      listeners.forEach((listener) => listener(message))
      return
    }
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) reject(new Error(message.error.message))
    else resolve(message.result)
  }
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params, sessionId }))
    })
  return {
    send,
    listen: (listener) => listeners.push(listener),
    async close() {
      // The answer may never come from a browser that is leaving.
      await Promise.race([send('Browser.close').catch(() => {}), gone, wait(5000)])
      await leave(10_000)
      socket.close()
    }
  }
}

const KEYS = {
  Tab: { code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Escape: { code: 'Escape', windowsVirtualKeyCode: 27 },
  ' ': { code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  End: { code: 'End', windowsVirtualKeyCode: 35 },
  Home: { code: 'Home', windowsVirtualKeyCode: 36 },
  ArrowUp: { code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowDown: { code: 'ArrowDown', windowsVirtualKeyCode: 40 }
}

/** One tab. `inFrame` makes every later call act inside the page's only iframe. */
export async function openPage(chrome) {
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => chrome.send(method, params, sessionId)
  const requests = []
  const problems = []
  const contexts = new Map()
  chrome.listen((message) => {
    if (message.sessionId !== sessionId) return
    const { method, params } = message
    if (method === 'Network.requestWillBeSent') requests.push(params.request.url)
    if (method === 'Network.webSocketCreated') requests.push(params.url)
    if (method === 'Runtime.executionContextCreated' && params.context.auxData?.isDefault) {
      contexts.set(params.context.auxData.frameId, params.context.id)
    }
    if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      problems.push(params.args.map((a) => a.value ?? a.description).join(' '))
    }
  })
  for (const domain of ['Page', 'Runtime', 'Network', 'DOM']) await send(`${domain}.enable`)
  // Records anything the content security policy had to stop.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__blocked = []; addEventListener('securitypolicyviolation', (e) => window.__blocked.push(e.violatedDirective + ' ' + e.blockedURI))`
  })

  let frame = null

  const page = {
    requests,
    problems,
    send,
    async evaluate(expression, { gesture = false, byValue = true } = {}) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: byValue,
        userGesture: gesture,
        ...(frame ? { contextId: contexts.get(frame) } : {})
      })
      if (exceptionDetails) throw new Error(`${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  in: ${expression}`)
      return byValue ? result.value : result
    },
    async waitFor(expression, timeout = 20000) {
      const started = Date.now()
      for (;;) {
        const value = await page.evaluate(expression).catch(() => false)
        if (value) return value
        if (Date.now() - started > timeout) throw new Error(`timed out waiting for: ${expression}`)
        await wait(25)
      }
    },
    async goto(url, ready = `document.querySelector('#view h1')`) {
      frame = null
      await send('Page.navigate', { url })
      await page.waitFor(`document.readyState === 'complete' && ${ready}`)
      // Past the fake host's delayed "hello" with the language and theme.
      await wait(120)
    },
    async enterFrame(ready = `document.querySelector('#view h1')`) {
      const { frameTree } = await send('Page.getFrameTree')
      frame = frameTree.childFrames[0].frame.id
      await page.waitFor(ready)
      await wait(120)
    },
    async size(width, height, scale = 1) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
      await wait(60)
    },
    /** A real mouse click in the middle of the element, so the panel sees a person's gesture. */
    async click(selector) {
      const box = await page.evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)})
        element.scrollIntoView({ block: 'center' })
        const box = element.getBoundingClientRect()
        return { x: box.left + Math.min(box.width / 2, 20), y: box.top + box.height / 2 }
      })()`)
      let { x, y } = box
      if (frame) {
        const inside = frame
        frame = null
        const offset = await page.evaluate(`(() => { const b = document.querySelector('iframe').getBoundingClientRect(); return { x: b.left + 1, y: b.top + 1 } })()`)
        frame = inside
        x += offset.x
        y += offset.y
      }
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      }
      await wait(30)
    },
    // The yes to a new meeting, pressed by somebody who has seen the page: a press that comes with the
    // page is not taken (record-view.js, `settle`).
    async agree() {
      await page.waitFor(`document.getElementById('live-consent')?.disabled === false`)
      await wait(700)
      await page.click('#live-consent')
    },
    async press(key, { shift = false } = {}) {
      const event = { key, ...KEYS[key], modifiers: shift ? 8 : 0 }
      await send('Input.dispatchKeyEvent', { type: event.text ? 'keyDown' : 'rawKeyDown', ...event })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event, text: undefined })
      await wait(20)
    },
    type: (text) => send('Input.insertText', { text }),
    async setFiles(selector, files) {
      const { objectId } = await page.evaluate(`document.querySelector(${JSON.stringify(selector)})`, { byValue: false })
      await send('DOM.setFileInputFiles', { objectId, files })
    },
    async drop(paths) {
      const data = { items: [], files: paths, dragOperationsMask: 1 }
      for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await send('Input.dispatchDragEvent', { type, x: 100, y: 200, data })
      }
    },
    async screenshot() {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      return Buffer.from(data, 'base64')
    }
  }
  return page
}
