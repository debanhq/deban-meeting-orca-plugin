// A small client for the DevTools protocol of a running app, one socket per target.
export const listTargets = async (port) => (await fetch(`http://127.0.0.1:${port}/json/list`)).json()

export async function attach(target, onConsole) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error(`no socket to ${target.url}`))
  })
  let nextId = 0
  const pending = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id === undefined) {
      if (message.method === 'Runtime.consoleAPICalled') {
        onConsole?.(message.params.type, message.params.args.map((a) => a.value ?? a.description).join(' '))
      }
      if (message.method === 'Runtime.exceptionThrown') {
        onConsole?.('exception', message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
      }
      return
    }
    const waiting = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) waiting?.reject(new Error(`${waiting.method}: ${message.error.message}`))
    else waiting?.resolve(message.result)
  }
  const send = (method, params = {}, timeout = 15_000) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`${method}: no answer in ${timeout} ms`))
      }, timeout)
      pending.set(id, {
        method,
        resolve: (value) => (clearTimeout(timer), resolve(value)),
        reject: (error) => (clearTimeout(timer), reject(error))
      })
      socket.send(JSON.stringify({ id, method, params }))
    })
  await send('Runtime.enable')
  return {
    target,
    send,
    close: () => socket.close(),
    async evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true
      })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    }
  }
}
