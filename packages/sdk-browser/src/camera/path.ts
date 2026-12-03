import { frameStatistics, summarize } from '../../../sdk-core/src/diagnostic/frameStatistics.ts'
import type { CameraPose } from '../../../sdk-core/src/contracts/base.ts'
import type { FrameMetrics } from '../../../sdk-core/src/contracts/metrics.ts'
import { nextFrame } from '../frame/scheduling.ts'
import type { ReopenCause } from '../session/world/reopen.ts'

/** @internal What a path run reads of a session: its frame and the view it draws; exported for its
 *  tests. */
export type PathSession = {
  render(pose?: CameraPose): FrameMetrics
  readonly diagnostic: string
}

/** The sessions a path run draws its world through, as they come (`leasedSessions`): the one
 *  drawing now, the one it starts on, the next once the world draws again, why one closed — and
 *  every one closed after it —, and whether the world is gone. */
export type PathSessions = {
  now(): PathSession | null
  first(): Promise<PathSession>
  ready(): Promise<PathSession>
  closedBy(session: PathSession): readonly ReopenCause[]
  readonly gone: boolean
}

/** A session the world replaced under a path run, which carried on with the next. */
export type PathReopen = {
  /** The number of frames measured before the reopen, 0 during the first warmup. */
  frame: number
  /** Why the world opened its session again (`ReopenCause`), for the session the run drew on and
   *  every one closed while it waited for the next: its page hidden past the lease's bound
   *  (`'hidden'`), its device lost (`'device-lost'`), an option it could not take in place
   *  (`'option'`). */
  causes: readonly ReopenCause[]
}

/** A path run measured: each frame's metrics, their CPU summary, the display cadence, the reopens
 *  it carried on across, and how it ended. */
export type PathRun = {
  /** The metrics of each measured frame, in path order. */
  frames: FrameMetrics[]
  /** Their CPU frame times summarized. */
  cpu: ReturnType<typeof summarize>
  /** The cadence of the display frames they took, an interval across a reopen left out. */
  cadence: ReturnType<typeof frameStatistics>
  /** Each session the world replaced under the run, in order: none for a run drawn by one. */
  reopens: PathReopen[]
  /** `'complete'`, every pose drawn; `'world-disposed'`, its world disposed before the last, the
   *  frames drawn until then kept. */
  outcome: 'complete' | 'world-disposed'
}

/** A run in progress: the session drawing it, its frames, its reopens, its last display frame. */
type Run = {
  session: PathSession
  frames: FrameMetrics[]
  reopens: PathReopen[]
  previous: number | null
}

/** The session `open` hands, none once the world is gone — before, or while it waits. */
async function unlessGone(sessions: PathSessions, open: () => Promise<PathSession>) {
  if (sessions.gone) return null
  try {
    return await open()
  } catch (error) {
    if (sessions.gone) return null
    throw error
  }
}

/** The next session of `run`'s world, its reopen noted with the causes of every session closed
 *  since `run`'s — one lost while the next was awaited among them; false once the world is gone. */
async function nextSession(sessions: PathSessions, run: Run) {
  const next = await unlessGone(sessions, sessions.ready)
  if (!next) return false
  run.reopens.push({ frame: run.frames.length, causes: sessions.closedBy(run.session) })
  run.session = next
  run.previous = null // no interval across the reopen
  return true
}

/** `count` frames of `path` drawn unmeasured on `run`'s session, drawn anew on the next one should
 *  the world replace it meanwhile; false once the world is gone. */
async function warmed(
  sessions: PathSessions,
  run: Run,
  path: readonly CameraPose[],
  count: number,
  signal: AbortSignal,
): Promise<boolean> {
  if (run.session.diagnostic !== 'beauty') throw new Error('A path run draws the beauty view')
  for (let i = 0; i < count; i++) {
    await nextFrame(signal)
    if (sessions.now() !== run.session)
      return (await nextSession(sessions, run)) && warmed(sessions, run, path, count, signal)
    run.session.render(path[i % path.length])
  }
  return true
}

/** What `run` measured, ended by `outcome`. */
function measured(run: Pick<Run, 'frames' | 'reopens'>, outcome: PathRun['outcome']): PathRun {
  const { frames, reopens } = run
  const intervals = frames.flatMap((f) => (f.rafIntervalMs === null ? [] : [f.rafIntervalMs]))
  return {
    frames,
    cpu: summarize(frames.map((f) => f.cpuFrameMs)),
    cadence: frameStatistics(intervals),
    reopens,
    outcome,
  }
}

/**
 * The world's camera led along `path`, one display frame per pose, on the one engine, after
 * `warmup` frames drawn and not measured (four by default): the frames it drew, their CPU time
 * summarized, and the cadence of the display frames they took. The caller's poses are read, never
 * written; the camera ends on the last one, as any pose leaves it. Each frame is drawn by the
 * session drawing the world at that frame (`sessions.now`), never one kept: a session the world
 * replaced under the run — its device lost, an option, its page hidden past the lease's bound —
 * is followed by the next once the world draws again, its warmup drawn anew and the reopen said
 * in `reopens`; a world disposed — before the run, while it waits for a session, or during it —
 * ends the run, `outcome` `'world-disposed'`. It starts on the session drawing, or on the one
 * opening once ready; a world with none open nor opening is refused by name (`sessions.first`).
 * Only `signal`'s abort rejects it once it started.
 */
export async function runCameraPath(
  sessions: PathSessions,
  path: readonly CameraPose[],
  options: { warmup?: number; signal?: AbortSignal } = {},
): Promise<PathRun> {
  if (!path.length || path.length > 6000) throw new Error('Path must contain 1..6000 poses')
  const warmup = options.warmup ?? 4
  if (!Number.isInteger(warmup) || warmup < 0 || warmup > 600) throw new Error('Invalid warmup')
  const signal = options.signal ?? new AbortController().signal
  const session = await unlessGone(sessions, sessions.first)
  if (!session) return measured({ frames: [], reopens: [] }, 'world-disposed')
  const run: Run = { session, frames: [], reopens: [], previous: null }
  if (!(await warmed(sessions, run, path, warmup, signal))) return measured(run, 'world-disposed')
  for (let k = 0; k < path.length;) {
    const raf = await nextFrame(signal)
    if (sessions.now() !== run.session) {
      const carried =
        (await nextSession(sessions, run)) && (await warmed(sessions, run, path, warmup, signal))
      if (!carried) return measured(run, 'world-disposed')
      continue
    }
    // A copy: the session hands the same metrics object back every frame.
    const frame = { ...run.session.render(path[k++]) }
    frame.rafIntervalMs = run.previous === null ? null : raf - run.previous
    run.previous = raf
    run.frames.push(frame)
  }
  return measured(run, 'complete')
}
