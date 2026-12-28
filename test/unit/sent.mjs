// What the plugin's process puts in `record.state`, and nothing else: a test that stands in for it
// may only say these. `sent.test.mjs` holds the lists to the worker's source and to what the page reads.
import assert from 'node:assert/strict'

export const SENT = {
  state: ['ok', 'phase', 'rev', 'from', 'lines', 'leftover', 'downloaded', 'page', 'own', 'connected', 'answerIn', 'aiPending', 'fault', 'microphone', 'quit', 'quitting', 'machine', 'appName',
    // Of one phase or another.
    // The language of meetings, where Deban takes one from here or has its own window for it; a newer recorder to fetch.
    'meetingLanguage', 'languageInDeban', 'update',
    // The switch that lets agents look up meetings, where it is worked here, or that it is not.
    'agent', 'agentElsewhere',
    'meeting', 'offer', 'least', 'version', 'why', 'code', 'bytes', 'problem', 'needBytes', 'note', 'done', 'total', 'setup', 'held', 'unstarted', 'unsure', 'quiet', 'savesAudio', 'deban',
    // Added to the answer of a click that was not carried out, or needs a yes first.
    'actionFailed', 'confirm'],
  meeting: ['id', 'title', 'startedAt', 'total', 'state', 'reason', 'inDeban', 'recordingFailed', 'recordingInCopy', 'recordingCopyPartial', 'recordingSaved', 'recordingStoppedAt',
    'recordingHeld', 'recordingFromCopy', 'linesUnsaved', 'computerSilent', 'missing', 'savesAudio', 'hasAudio', 'pauses', 'complete', 'summary', 'decisions', 'todos', 'aiSet', 'seconds'],
  setup: ['ready', 'permissions', 'models'],
  permissions: ['microphone', 'computer'],
  models: ['state', 'done', 'total', 'reason']
}

const only = (value, kind) => {
  for (const key of Object.keys(value ?? {})) assert.ok(SENT[kind].includes(key), `the plugin's process sends no "${key}" (${kind})`)
}

/** The state itself, once every field in it is one the plugin's process sends. */
export function sent(state) {
  only(state, 'state')
  only(state?.meeting, 'meeting')
  only(state?.setup, 'setup')
  only(state?.setup?.permissions, 'permissions')
  only(state?.setup?.models, 'models')
  return state
}
