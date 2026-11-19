// One play of a child run of a dissect or an A/B: its command line, the lock lent on, its report read
// and — whatever happened — removed, its frame log too once it ended well, the child's end named by
// its code or its signal.
import { rmSync } from 'node:fs'
import { runChild } from './child.ts'
import { LOCK_OWNER } from './lock.ts'
import type { BenchPlay } from './play.ts'
import { readJson } from '../../../scripts/git/repository-files.ts'
import { framesLogOf } from '../capture/frameLog.ts'

/** What a child play leaves beside `report` once its parent read it: the report goes whatever
 *  happened; its frame log (`framesLogOf`) too where the play `ended` well and the caller keeps no
 *  log of it (`keepFrames`) — a failed play's log is what tells its frames up to the failure. */
export function clearChild(report: string, ended: boolean, keepFrames: boolean) {
  rmSync(report, { force: true })
  if (ended && !keepFrames) rmSync(framesLogOf(report), { force: true })
}

/** Runs `../run.ts` with `args` and writes its report to `report`; resolves to the play's numbers, or
 *  throws "`what` ended <code or signal>". `timeoutS` bounds the play. `keepFrames`: its frame log
 *  is kept beside the run's report (a run's own plays), else removed once the play ended well (a
 *  dissect's or an A/B's, dozens a run). */
export async function playChild(
  args: readonly string[],
  env: Record<string, string>,
  report: string,
  what: string,
  timeoutS: number,
  keepFrames = false,
) {
  const child = await runChild(
    [process.argv[1], ...args, '--child-report', report],
    { ...process.env, [LOCK_OWNER]: process.env[LOCK_OWNER] ?? String(process.pid), ...env },
    false,
    timeoutS * 1000,
  )
  let ended = false
  try {
    if (child.status !== 0) throw new Error(`${what} ended ${child.status ?? child.signal}`)
    const play = readJson(report) as BenchPlay
    ended = true
    return play
  } finally {
    clearChild(report, ended, keepFrames)
  }
}
