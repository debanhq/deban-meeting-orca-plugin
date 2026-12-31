// What the plugin keeps between meetings, in Orca's store for this plugin: for each meeting it
// recorded its number, when it began, how many lines it had, whether the computer's sound may
// never have arrived, whether the downloaded copy has listed it and whether it was deleted there.
// Never a word of a meeting. What earlier versions kept beside these (where a
// meeting was to go, what was handed to an agent) is left unread.
export const MAX_MEETINGS = 200

const KEY = 'meetings'

const kept = ({ id, startedAt, lineCount, silent, copy, gone }) => ({
  id,
  ...(Number.isFinite(startedAt) ? { startedAt } : {}),
  ...(Number.isInteger(lineCount) ? { lineCount } : {}),
  ...(silent === true ? { silent } : {}),
  ...(copy === true ? { copy } : {}),
  ...(gone === true ? { gone } : {})
})

export function createMeetings(host) {
  // One change after another, so that two do not lose each other's.
  let queue = Promise.resolve()
  const inTurn = (step) => {
    const done = queue.then(step)
    queue = done.catch(() => {})
    return done
  }

  const list = async () => {
    const { value } = await host.call('storage.get', { key: KEY })
    return Array.isArray(value) ? value.filter((entry) => typeof entry?.id === 'string').map(kept) : []
  }

  const change = (id, edit, make = true) =>
    inTurn(async () => {
      const all = await list()
      let entry = all.find((candidate) => candidate.id === id)
      if (!entry) {
        if (!make) return null
        entry = { id }
        all.push(entry)
      }
      edit(entry)
      await host.call('storage.set', { key: KEY, value: all.slice(-MAX_MEETINGS) })
      return entry
    })

  return {
    list,
    find: async (id) => (await list()).find((entry) => entry.id === id) ?? null,
    /** A meeting that has begun. */
    started: (id, { startedAt }) => change(id, (entry) => Object.assign(entry, { startedAt })),
    /** How many lines a meeting of ours had when it ended: a number, no word of it. */
    counted: (id, lineCount) => change(id, (entry) => (entry.lineCount = lineCount), false),
    /** The computer's sound may never have been recorded: said again when the meeting is opened. */
    silent: (id) => change(id, (entry) => (entry.silent = true)),
    /** `copy`: the downloaded copy has listed it. `gone`: deleted there, so not shown; still noted. */
    mark: (id, { copy, gone }) => change(id, (entry) => Object.assign(entry, { copy, gone }), false)
  }
}
