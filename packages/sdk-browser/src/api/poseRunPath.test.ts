// `pose.runPath` on a world whose session the engine replaces under it (#1619): its page hidden the
// whole release delay keeps the session for the run, which ends where it left off once shown; a
// lost device mid-path, or a page hidden past the lease's bound, has the run carry on with the next
// session, the reopen said with its cause; a world disposed ends it, said. None throws the
// "MeasuredWorld disposed" of a session the engine replaced. A world disposed before the run ends
// it, said; a world with nothing to draw is refused by name, as ever, while one whose session is
// opening is waited for. On a world its page leads over the
// mock device (`drawingWorld`), its display frames pumped by the test.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import type { CameraPose } from '../../../sdk-core/src/world/camera/camera.ts'
import { drawingWorld, framed } from '../session/world/drawingWorld.fixture.ts'
import { fakePage } from '../session/world/fakePage.fixture.ts'
import { HIDDEN_LEASE_MS, HIDDEN_RELEASE_MS } from '../session/world/pageLeave.ts'
import { worldPartsOf } from '../session/world/session.ts'
import { pose } from './poseFamily.ts'
import type { PathRun } from '../camera/path.ts'

/** Display frames the test hands out one at a time (`pump`), 16 ms apart, given back after `t`. */
function pumpedFrames(t: TestContext) {
  const waiting: ((time: number) => void)[] = []
  let time = 0
  const scope = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
  scope.requestAnimationFrame = (callback: (time: number) => void) => waiting.push(callback)
  scope.cancelAnimationFrame = () => {}
  t.after(() => {
    delete scope.requestAnimationFrame
    delete scope.cancelAnimationFrame
  })
  /** `count` display frames, each one's waits run and what they started let run. */
  return async (count: number) => {
    for (let frame = 0; frame < count; frame++) {
      time += 16
      for (const callback of waiting.splice(0)) callback(time)
      for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate)
    }
  }
}

/** A world on a box, its first image drawn — nobody waits on it —, its page the test's; its
 *  display frames pumped from now. */
async function pathWorld(t: TestContext) {
  const page = fakePage(t)
  const world = drawingWorld(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  await world.awaitPages()
  const drawn: unknown[] = []
  world.onFrame(() => void drawn.push(0))
  await framed(world, drawn)
  assert.equal(world.loading.waiting, false, 'nobody waits on the world')
  const pump = pumpedFrames(t)
  return { page, world, pump, runtime: worldPartsOf(world)!.runtime }
}

const VIEWS: CameraPose[] = [
  { position: [0, 1, 6], target: [0, 0, 0] },
  { position: [3, 1, 4], target: [0, 0, 0] },
]

/** `body` on a world of `pathWorld`, disposed after it while the page it watches is the test's. */
async function onPathWorld(
  t: TestContext,
  body: (made: Awaited<ReturnType<typeof pathWorld>>) => Promise<void>,
) {
  const made = await pathWorld(t)
  try {
    await body(made)
  } finally {
    made.world.dispose()
  }
}

/** `run` settled, the display frames pumped till it is, at most `frames`: its result, or its
 *  refusal thrown. */
async function settled(
  run: Promise<PathRun>,
  pump: (count: number) => Promise<void>,
  frames = 400,
) {
  let done = false
  const kept = run.finally(() => (done = true))
  kept.catch(() => {})
  for (let frame = 0; !done && frame < frames; frame++) await pump(1)
  assert.ok(done, 'the run ended')
  return kept
}

/** A path of eight images started on `made`'s world, past its warmup and two poses, then its page
 *  hidden for `ms` on a mocked clock; the run handed back wrapped, never awaited. */
async function hiddenRun(
  t: TestContext,
  { page, world, pump }: Awaited<ReturnType<typeof pathWorld>>,
  ms: number,
) {
  const run = pose.runPath(world, VIEWS, { images: 8 })
  await new Promise(setImmediate) // its first session read, its first frame asked
  await pump(6) // its warmup and two poses
  t.mock.timers.enable({ apis: ['setTimeout'] })
  page.show('hidden')
  t.mock.timers.tick(ms)
  t.mock.timers.reset()
  return { run }
}

test('a path running while its page is hidden the whole release delay keeps its session, and ends once shown', (t) =>
  onPathWorld(t, async (made) => {
    const { page, pump, runtime } = made
    const session = runtime.explorer
    const { run } = await hiddenRun(t, made, HIDDEN_RELEASE_MS * 2)
    assert.equal(runtime.explorer, session, 'the session kept for the run')
    page.show('visible')
    const done = await settled(run, pump)
    assert.deepEqual([done.outcome, done.frames.length, done.reopens], ['complete', 8, []])
  }))

test('a path whose page stays hidden past the lease bound carries on with the session opened once shown', (t) =>
  onPathWorld(t, async (made) => {
    const { page, pump, runtime } = made
    const session = runtime.explorer
    const { run } = await hiddenRun(t, made, HIDDEN_LEASE_MS)
    assert.equal(runtime.explorer, null, 'the GPU given back at the bound')
    page.show('visible')
    const done = await settled(run, pump)
    assert.ok(runtime.explorer && runtime.explorer !== session, 'a session opened again')
    assert.equal(done.outcome, 'complete')
    assert.equal(done.frames.length, 8, 'every pose measured once')
    assert.deepEqual(done.reopens, [{ frame: 2, causes: ['hidden'] }])
  }))

test('a lost device mid-path: the run carries on with the next session, the reopen said', (t) =>
  onPathWorld(t, async ({ world, pump, runtime }) => {
    const session = runtime.explorer
    const run = pose.runPath(world, VIEWS, { images: 8 })
    await new Promise(setImmediate) // its first session read, its first frame asked
    await pump(6)
    runtime.renew('device-lost')
    const done = await settled(run, pump)
    assert.ok(runtime.explorer && runtime.explorer !== session, 'a session opened again')
    assert.equal(done.outcome, 'complete')
    assert.equal(done.frames.length, 8)
    assert.deepEqual(done.reopens, [{ frame: 2, causes: ['device-lost'] }])
  }))

test('a world disposed mid-path ends the run, said, never "disposed" thrown', (t) =>
  onPathWorld(t, async ({ world, pump }) => {
    const run = pose.runPath(world, VIEWS, { images: 8 })
    await new Promise(setImmediate) // its first session read, its first frame asked
    await pump(6)
    world.dispose()
    const done = await settled(run, pump)
    assert.deepEqual([done.outcome, done.frames.length], ['world-disposed', 2])
  }))

test('a world disposed before the run ends it, said', async (t) => {
  const { world } = await pathWorld(t)
  world.dispose()
  const done = await pose.runPath(world, VIEWS, { images: 4 })
  assert.deepEqual([done.outcome, done.frames.length], ['world-disposed', 0])
})

test('a world with nothing to draw is refused by name; one whose session is opening is waited for', async (t) => {
  const pump = pumpedFrames(t)
  const empty = drawingWorld(t)
  await assert.rejects(settled(pose.runPath(empty, VIEWS), pump, 20), /draws nothing yet/)
  const opening = drawingWorld(t)
  opening.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  opening.render() // asks its first opening
  const { runtime } = worldPartsOf(opening)!
  for (let turn = 0; !runtime.holdsSession && turn < 5000; turn++) await new Promise(setImmediate)
  assert.ok(runtime.holdsSession && !runtime.explorer, 'its session opening')
  const done = await settled(pose.runPath(opening, VIEWS, { images: 4 }), pump)
  assert.deepEqual([done.outcome, done.frames.length], ['complete', 4])
})
