// A script run as the CI runs it, for the tests of the checks the CI calls.
import { spawnSync } from 'node:child_process'

/** The script at `script` run by this Node with `PATH` and `env` alone, `input` on its stdin: its
 *  exit status and its outputs, as text. */
export const runScript = (script: URL, env: Record<string, string>, input?: string) =>
  spawnSync(process.execPath, [script.pathname], {
    input,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ...env },
  })
