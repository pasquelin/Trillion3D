// `pose.runPath` on the one engine (#1483): every pose drawn once, in order, after the warmup, each
// frame measured on its display frame; the A/B campaign of several engines it replaced is gone. Each
// frame is drawn by the session drawing the world then (#1619): a session the world replaced is
// followed by the next, its warmup drawn anew and the reopen said; a world disposed ends the run,
// said; neither throws the "disposed" of a session the engine replaced.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CameraPose } from '../../../sdk-core/src/contracts/base.ts'
import type { FrameMetrics } from '../../../sdk-core/src/contracts/metrics.ts'
import { runCameraPath, type PathSessions } from './path.ts'
import type { ReopenCause } from '../session/world/reopen.ts'

/** The session a path runs on, as the sessions hand it. */
type PathSession = Awaited<ReturnType<PathSessions['first']>>

/** Display frames 16 ms apart, the third one late; `onFrame` hears each one's index before it. */
function displayFrames(onFrame?: (index: number) => void) {
  const times = [0, 16, 32, 80, 96, 112, 128, 144]
  let at = 0
  const scope = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
  scope.requestAnimationFrame = (callback: (time: number) => void) => {
    const index = at++
    const time = times[index]
    queueMicrotask(() => (onFrame?.(index), callback(time)))
    return at
  }
  scope.cancelAnimationFrame = () => {}
  return () => {
    delete scope.requestAnimationFrame
    delete scope.cancelAnimationFrame
  }
}

/** The sessions of a world that keeps `session` for good. */
const keeping = (session: PathSession): PathSessions => ({
  now: () => session,
  first: async () => session,
  ready: async () => session,
  closedBy: () => [],
  gone: false,
})

/** A session that logs what it draws in `drawn` under `name`, and throws as a disposed session's
 *  guard does once `closed` (`sessionState.ts`). */
function loggedSession(name: string, drawn: string[]) {
  const metrics = { cpuFrameMs: 0, rafIntervalMs: null } as unknown as FrameMetrics
  const session = {
    diagnostic: 'beauty',
    closed: false,
    render(at?: CameraPose) {
      if (session.closed) throw new Error('MeasuredWorld disposed')
      drawn.push(`${name}${at?.position[0]}`)
      return metrics
    },
  }
  return session
}

/** A world whose sessions a test replaces (`replace`, `cause`) or disposes (`dispose`). */
function replacedWorld(first: ReturnType<typeof loggedSession>) {
  let current: ReturnType<typeof loggedSession> | null = first
  let gone = false
  const causes = new Map<object, ReopenCause[]>()
  let next: ReturnType<typeof loggedSession> | null = null
  const sessions: PathSessions = {
    now: () => current,
    first: async () => current ?? sessions.ready(),
    ready: async () => {
      if (gone || !next) throw new Error('This world draws nothing yet')
      current = next
      return next
    },
    closedBy: (session) => causes.get(session) ?? [],
    get gone() {
      return gone
    },
  }
  const close = (cause?: ReopenCause) => {
    if (!current) return
    current.closed = true
    if (cause) causes.set(current, [cause])
    current = null
  }
  return {
    sessions,
    replace(by: ReturnType<typeof loggedSession>, cause: ReopenCause) {
      close(cause)
      next = by
    },
    dispose() {
      close()
      gone = true
    },
  }
}

const pose = (x: number): CameraPose => ({
  position: [x, 0, 5],
  target: [0, 0, 0],
  fov: 50,
  near: 0.1,
  far: 100,
})

test('a path run draws each pose once after the warmup and measures each frame', async () => {
  const restore = displayFrames()
  try {
    const drawn: (CameraPose | undefined)[] = []
    const metrics = { cpuFrameMs: 0, rafIntervalMs: null } as unknown as FrameMetrics
    const session = {
      diagnostic: 'beauty',
      render(at?: CameraPose) {
        drawn.push(at)
        metrics.cpuFrameMs = drawn.length
        return metrics
      },
    }
    const path = [pose(0), pose(1), pose(2)]
    const run = await runCameraPath(keeping(session), path, { warmup: 2 })
    assert.deepEqual(drawn, [path[0], path[1], ...path], 'the warmup, then the path in order')
    assert.equal(run.frames.length, 3)
    assert.notEqual(run.frames[0], metrics, 'each frame is a copy of the metrics')
    assert.deepEqual(
      run.frames.map((frame) => [frame.cpuFrameMs, frame.rafIntervalMs]),
      [
        [3, null],
        [4, 48],
        [5, 16],
      ],
    )
    assert.equal(run.cpu?.max, 5)
    assert.equal(run.cadence.stutters, 0)
    assert.equal(run.cadence.p99Ms, 48)
    assert.deepEqual([run.reopens, run.outcome], [[], 'complete'])
  } finally {
    restore()
  }
})

test('a path run refuses another view than beauty, and an empty path', async () => {
  const session = { diagnostic: 'clusters', render: () => ({}) as FrameMetrics }
  await assert.rejects(runCameraPath(keeping(session), [pose(0)]), /beauty/)
  await assert.rejects(
    runCameraPath(keeping({ ...session, diagnostic: 'beauty' }), []),
    /1\.\.6000/,
  )
})

test('a session the world replaces mid-path is followed by the next: its warmup drawn anew, the reopen said, never "disposed"', async () => {
  const drawn: string[] = []
  const world = replacedWorld(loggedSession('a', drawn))
  // The warmup and the first pose drawn by the first session, then the device is lost.
  const restore = displayFrames((index) => {
    if (index === 2) world.replace(loggedSession('b', drawn), 'device-lost')
  })
  try {
    const path = [pose(0), pose(1), pose(2)]
    const run = await runCameraPath(world.sessions, path, { warmup: 1 })
    assert.deepEqual(
      drawn,
      ['a0', 'a0', 'b0', 'b1', 'b2'],
      'the next session warmed, then the rest',
    )
    assert.equal(run.outcome, 'complete')
    assert.equal(run.frames.length, 3, 'every pose measured once')
    assert.deepEqual(run.reopens, [{ frame: 1, causes: ['device-lost'] }])
    assert.equal(run.frames[1].rafIntervalMs, null, 'no interval across the reopen')
  } finally {
    restore()
  }
})

test('a world disposed mid-path ends the run, said, with the frames drawn until then', async () => {
  const drawn: string[] = []
  const world = replacedWorld(loggedSession('a', drawn))
  const restore = displayFrames((index) => index === 1 && world.dispose())
  try {
    const run = await runCameraPath(world.sessions, [pose(0), pose(1), pose(2)], { warmup: 0 })
    assert.equal(run.outcome, 'world-disposed')
    assert.equal(run.frames.length, 1)
    assert.deepEqual(run.reopens, [])
  } finally {
    restore()
  }
})

test('the causes of every session closed while the run waited for the next one are said', async () => {
  const drawn: string[] = []
  const [a, c] = [loggedSession('a', drawn), loggedSession('c', drawn)]
  let current: PathSession | null = a
  const causes = new Map<object, ReopenCause[]>([[a, ['device-lost']]])
  const sessions: PathSessions = {
    now: () => current,
    first: async () => a,
    ready: async () => {
      // `b`, opened after `a`, lost for an option before it drew: `a`'s close names both.
      causes.set(a, ['device-lost', 'option'])
      current = c
      return c
    },
    closedBy: (session) => causes.get(session) ?? [],
    gone: false,
  }
  const restore = displayFrames((index) => {
    if (index !== 1) return
    a.closed = true
    current = null
  })
  try {
    const run = await runCameraPath(sessions, [pose(0), pose(1)], { warmup: 0 })
    assert.deepEqual(run.reopens, [{ frame: 1, causes: ['device-lost', 'option'] }])
  } finally {
    restore()
  }
})

test('a world disposed before the run, or while it waits for its first session, ends it, said', async () => {
  const refused = async () => {
    throw new Error('This world draws nothing yet')
  }
  const gone: PathSessions = {
    now: () => null,
    first: refused,
    ready: refused,
    closedBy: () => [],
    gone: true,
  }
  const before = await runCameraPath(gone, [pose(0)])
  assert.deepEqual([before.outcome, before.frames, before.reopens], ['world-disposed', [], []])
  let disposed = false
  const disposing = async () => {
    disposed = true
    throw new Error('World disposed')
  }
  const waiting: PathSessions = {
    now: () => null,
    first: disposing,
    ready: disposing,
    closedBy: () => [],
    get gone() {
      return disposed
    },
  }
  const during = await runCameraPath(waiting, [pose(0)])
  assert.deepEqual([during.outcome, during.frames.length], ['world-disposed', 0])
})
