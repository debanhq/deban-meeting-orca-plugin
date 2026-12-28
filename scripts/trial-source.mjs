// Put into a trial copy alone, by scripts/make-trial.mjs, as worker/deban/trial-source.mjs: its
// "download" is a disk image on this computer, so that the first use can be walked through before
// anything is published. What arrives is checked as any download is: size, checksum, the
// developer's signature and Apple's notarization.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

export const IMAGE = null

/** In place of `fetch`: the address asked for is never looked up. */
export async function fromTheDisk(_address, { signal } = {}) {
  const headers = { get: () => null }
  if (!(await stat(IMAGE).catch(() => null))?.isFile()) return { status: 404, headers }
  return { status: 200, headers, body: createReadStream(IMAGE, { signal }) }
}
