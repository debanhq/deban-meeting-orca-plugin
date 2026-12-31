// The plugin's background process. It connects only to Deban Meeting on this computer, checks
// everything the panel says and logs nothing about a meeting. It writes no file of a meeting and
// starts no agent.
import { createMeetings } from './meetings.mjs'
import { createSession, MEETING_LANGUAGES } from './deban/session.mjs'

const LANGUAGES = ['en', 'zh', 'zh-Hant', 'ja']
const LISTED = 100

class BadInput extends Error {}

const failure = (error) => ({
  ok: false,
  code: error instanceof BadInput ? 'badInput' : 'failed',
  detail: error instanceof BadInput ? '' : String(error?.code ?? error?.name ?? '')
})

// The recording page's questions. Starting is not waited for: the page asks how it goes.
export function recordHandlers(session, { host, meetings = host && createMeetings(host) } = {}) {
  const language = (input) => (LANGUAGES.includes(input?.language) ? input.language : undefined)
  // Which load of the panel is asking.
  const loadOf = (input) => (typeof input?.load === 'string' && input.load.length <= 16 ? input.load : undefined)
  const meetingId = (input) => {
    if (typeof input?.id !== 'string' || !/^[0-9a-f]{32}$/.test(input.id)) throw new BadInput()
    return input.id
  }
  const answered = (run) => async (input) => {
    try {
      return await run(input)
    } catch (error) {
      return failure(error)
    }
  }

  return {
    'record.state': async (input) =>
      session.state({ from: input?.from, rev: input?.rev, language: language(input), load: loadOf(input), left: input?.left, seen: input?.seen }),

    'record.start': async (input) => {
      const saves = typeof input?.saves === 'boolean' ? input.saves : undefined
      const meetingLanguage = MEETING_LANGUAGES.includes(input?.meetingLanguage) ? input.meetingLanguage : undefined
      session.start({ language: language(input), fresh: input?.fresh === true, consent: input?.consent === true, saves, meetingLanguage, load: loadOf(input) })
      return session.state({ language: language(input) })
    },

    'record.download': async (input) => {
      session.download({ language: language(input) })
      return session.state({ language: language(input) })
    },

    'record.clear': async (input) => {
      try {
        const answer = await session.clear({ confirmed: input?.confirmed === true, models: input?.models === true })
        return { ...session.state(), ...answer }
      } catch (error) {
        return { ...session.state(), actionFailed: String(error?.code ?? 'failed') }
      }
    },

    'record.act': async (input) => {
      try {
        await session.act(input?.action, input)
      } catch (error) {
        return { ...session.state(), actionFailed: String(error?.code ?? 'failed') }
      }
      return session.state()
    },

    'record.level': async () => session.level(),
    // The panel, open where it can be seen: somebody is there.
    'record.here': async () => {
      session.here()
      return { ok: true }
    },
    'record.wake': async (input) => {
      await session.wake({ names: input?.names === true })
      return { ok: true }
    },
    'record.report': async () => session.report(),

    /** The meetings recorded from here, newest first. */
    'record.meetings': answered(async () => {
      const noted = (await meetings.list()).slice().reverse().slice(0, LISTED)
      // Those only Deban still knows of, as after the plugin was removed and installed again. Of one
      // the plugin has noted only a part of since, the rest comes from Deban too.
      const past = await session.past?.()
      const theirs = new Map((past?.meetings ?? []).map((each) => [each.id, {
        id: each.id,
        ...(Number.isFinite(each.started_at) ? { startedAt: each.started_at } : {}),
        ...(typeof each.title === 'string' && each.title ? { title: each.title } : {}),
        ...(typeof each.title_by === 'string' ? { titleBy: each.title_by } : {}),
        ...(Number.isInteger(each.line_count) ? { lineCount: each.line_count } : {}),
        ...(Number.isFinite(each.duration) ? { duration: each.duration } : {})
      }]))
      // Read one by one only where the list did not say: an app of the person's own lists none.
      const said = await session.titles(noted.map((entry) => entry.id).filter((id) => !theirs.has(id)))
      // A meeting deleted in Deban is not shown. "Not found" alone does not say deleted: it is also the
      // answer for one of an earlier connection. Only the downloaded copy lists its earlier meetings,
      // whatever the connection, so one it has listed and now has not is deleted. Any other stays. The
      // number stays noted: a deleted meeting can be brought back in Deban.
      const copyAnswers = past?.live === true && !past.elsewhere
      const listed = []
      for (const { copy: wasListed, gone: wasGone, ...entry } of noted) {
        let [copy, gone] = [wasListed === true, wasGone === true]
        if (copyAnswers && theirs.has(entry.id)) [copy, gone] = [true, false]
        else if (said.has(entry.id)) gone = false
        else if (said.notFound?.has(entry.id)) gone = copyAnswers && copy
        if (copy !== (wasListed === true) || gone !== (wasGone === true)) await meetings.mark(entry.id, { copy, gone }).catch(() => {})
        if (!gone) listed.push({ ...theirs.get(entry.id), ...entry, ...said.get(entry.id) })
      }
      const mine = new Set(noted.map((entry) => entry.id))
      const older = [...theirs.values()].filter((each) => !mine.has(each.id))
      // The newest hundred, which is what the calendar is drawn from.
      const all = (older.length ? [...listed, ...older].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)) : listed).slice(0, LISTED)
      // Said of an empty list only what was read just now: that there is nothing, or nothing to list here.
      const read = past?.live ? (past.elsewhere ? { elsewhere: true } : { complete: true }) : {}
      return { ok: true, meetings: all, ...(said.unread ? { unread: true } : {}), ...read, ...(past?.more ? { more: true } : {}) }
    }),

    /** One of them again, read from Deban. */
    'record.open': answered(async (input) => {
      session.review(meetingId(input), { language: language(input) })
      return { ...session.state({ language: language(input) }), ok: true }
    })
  }
}

let session = null

export default async function activate(orca) {
  const meetings = createMeetings(orca.host)
  session = createSession(orca.host, { meetings })
  const all = recordHandlers(session, { host: orca.host, meetings })
  for (const [name, handler] of Object.entries(all)) orca.panels.handle(name, handler)
  // A meeting started before Orca stopped the plugin is picked up again; nothing is started.
  session.resume().catch(() => {})
  session.keepAlive()
}

export function deactivate() {
  session?.stop()
  session = null
}
