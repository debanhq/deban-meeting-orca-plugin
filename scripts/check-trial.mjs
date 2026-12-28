// Makes the trial copy in a passing folder and has Orca's own validator look at it.
//   npm run check:trial            (ORCA_CLI names another `orca` than the one on the PATH)
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeTrial } from './make-trial.mjs'

const work = mkdtempSync(join(tmpdir(), 'trial-check-'))
try {
  const out = join(work, 'plugin')
  makeTrial(out)
  execFileSync(process.env.ORCA_CLI ?? 'orca', ['plugin', 'validate', out], { stdio: 'inherit' })
} catch (error) {
  console.error(error.status === undefined ? error.message : 'The trial copy did not pass.')
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
