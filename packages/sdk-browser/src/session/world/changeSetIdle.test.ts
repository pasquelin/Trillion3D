// A world that replaces nothing pays nothing for the change sets (`leaving.ts`): an idle frame, the
// frames that only bring a mesh and those that only take it away make no set — neither `leave`, nor
// `settle`, nor `holdCopies`, nor `letLeaversGo` runs —, never fetch the family that tells a model
// whole (`families.modelArrival`), and an idle frame writes no pose either (`relink`, `chainShown`).
// Counted by V8's precise coverage, call counts on (`Profiler.startPreciseCoverage`), on the
// engine's own session over the mock device (`engineWorld`); a hand-over of an idle world allocates
// nothing, with a session or none — no step that makes a closure or walks a table runs —, its heap
// growth measured as the repository's counted tests measure it. Blended meshes are cut once on one
// level (`cuts.ts`, `refine`): no refinement cut off the thread lands in a window to seat them
// again, so what a window counts is the frames' alone. Opaque ones, the common case, are refined
// meanwhile: a refinement that lands seats a mesh again and writes its pose, never through a change
// set (`runtime.ts`, `reread`), so their windows count the sets alone.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from 'node:inspector/promises'
import { setImmediate as task } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { families } from '../host/families.ts'
import { createWorldContents } from './contents.ts'
import type { ModelSession } from './models/modelJoin.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running, type World } from './restyle.fixture.ts'

/** The functions counted, each by the file that declares it. */
const COUNTED: readonly (readonly [file: string, name: string])[] = [
  ['/session/world/contents.ts', 'applyChanges'],
  ['/session/world/contents.ts', 'letLeaversGo'],
  ['/session/world/contents.ts', 'holdCopies'],
  ['/session/world/leaving.ts', 'leave'],
  ['/session/world/leaving.ts', 'settle'],
  ['/session/world/poses/poses.ts', 'relink'],
  ['/scene/host/world/rooted.ts', 'chainShown'],
]

/** Counts the calls of each function of `COUNTED` from now on: `take` reads them since the last
 *  take, by name, and starts over. */
async function counting() {
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false })
  const take = async () => {
    const { result } = await session.post('Profiler.takePreciseCoverage')
    const calls: Record<string, number> = {}
    for (const [, name] of COUNTED) calls[name] = 0
    for (const { url, functions } of result)
      for (const { functionName, ranges } of functions)
        for (const [file, name] of COUNTED)
          if (functionName === name && url.endsWith(file)) calls[name] += ranges[0]!.count
    return calls
  }
  await take()
  const stop = async () => {
    await session.post('Profiler.stopPreciseCoverage')
    session.disconnect()
  }
  return { take, stop }
}

/** `count` frames led a task apart, or fewer once `until` holds. */
async function frames(world: World, count: number, until: () => boolean = () => false) {
  for (let frame = 0; frame < count && !until(); frame++) {
    world.runtime.render()
    await task()
  }
}

/** The calls of `calls` that a change set makes. */
const ofSets = ({ leave, settle, holdCopies, letLeaversGo }: Record<string, number>) => ({
  leave,
  settle,
  holdCopies,
  letLeaversGo,
})

/** The frames an add or a remove is led past the one that shows it, counted with it: a write it
 *  leaves the next frame. */
const SETTLE_FRAMES = 3

/** None of them ran. */
const NO_SET = { leave: 0, settle: 0, holdCopies: 0, letLeaversGo: 0 }

/** The counted functions that write a pose: a refinement landing in a window calls them. */
const POSE_WRITES: ReadonlySet<string> = new Set(['relink', 'chainShown'])

/** A mesh of `shape`: opaque, refined in the background (`cuts.ts`, `refine`), or blended, whose
 *  cut builds no level (`refinable`). */
const meshOf = (shape: Geometry, opaque: boolean) =>
  object.mesh(shape, material.meshStandard(opaque ? {} : { transparent: true, opacity: 0.5 }))

/** An idle frame, a pure add and a pure remove of `opaque` meshes or blended ones, counted: no
 *  change set, no family fetched, and, for blended ones, no pose written while idle. */
async function pureChanges(t: TestContext, opaque: boolean) {
  const world = engineWorld(t)
  const kept = meshOf(geometry.box(1, 1, 1), opaque)
  world.scene.add(kept)
  await running(world, () => world.draws(kept))
  const fetched = t.mock.method(families.modelArrival, 'get')
  const counts = await counting()
  t.after(counts.stop)
  const idle = async (what: string) => {
    await frames(world, 10)
    const calls = await counts.take()
    for (const name of Object.keys(calls))
      if (!opaque || !POSE_WRITES.has(name)) assert.equal(calls[name], 0, `${what}: ${name}`)
  }
  await idle('idle')
  const added = meshOf(geometry.sphere(1, 16, 8), opaque)
  world.scene.add(added)
  await frames(world, 60, () => world.draws(added))
  assert.ok(world.draws(added), 'the mesh brought draws')
  await frames(world, SETTLE_FRAMES) // what its draw wrote after it
  const add = await counts.take()
  assert.ok(add.applyChanges! > 0, 'its change set applied: the counts are read')
  assert.deepEqual(ofSets(add), NO_SET, 'a pure add')
  await idle('idle after an add')
  world.scene.remove(added)
  await frames(world, 60, () => world.seatOf(added) === null)
  assert.equal(world.seatOf(added), null, 'the mesh taken away let go')
  await frames(world, SETTLE_FRAMES)
  const remove = await counts.take()
  assert.ok(remove.applyChanges! > 0, 'its change set applied')
  assert.deepEqual(ofSets(remove), NO_SET, 'a pure remove')
  await idle('idle after a remove')
  assert.equal(fetched.mock.callCount(), 0, 'the family of a replace never fetched')
  assert.equal(world.runtime.leftBehind(), undefined, 'nothing leaves')
}

test('an idle frame, a pure add and a pure remove make no change set, fetch no family and, idle, write nothing', (t) =>
  pureChanges(t, false))

test('meshes refined meanwhile: a pure add and a pure remove make no change set and fetch no family', (t) =>
  pureChanges(t, true))

/** Bytes allocated per call of `fn`: the median heap growth of 9 runs of 10,000 calls, without a
 *  forced collection — the median drops a run a scavenge crossed (`watchedSources.test.ts`). */
function bytesPerCall(fn: () => void, calls = 10_000) {
  for (let i = 0; i < 1000; i++) fn()
  const runs: number[] = []
  for (let run = 0; run < 9; run++) {
    const before = process.memoryUsage().heapUsed
    for (let i = 0; i < calls; i++) fn()
    runs.push((process.memoryUsage().heapUsed - before) / calls)
  }
  return runs.sort((a, b) => a - b)[4]!
}

/** A session as a frame hands it over: one that lets a source go and joins what landed, every
 *  page resident. */
const SESSION: ModelSession = {
  growsInPlace: () => true,
  growPlacements() {},
  releasePlacements() {},
  joinLanded() {},
  sourceResident: () => true,
}

test('the hand-over of a world that replaces nothing allocates nothing a frame', async () => {
  const scene = object.group()
  scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  const contents = createWorldContents(scene, createWorldNotices())
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  assert.equal(contents.handOver(), false, 'nothing waits')
  // With no session, and with the one a frame draws with: no move, release or dress has work.
  for (const session of [undefined, SESSION]) {
    const bytes = bytesPerCall(() => contents.handOver(session))
    assert.ok(bytes < 4, `${session ? 'a' : 'no'} session: ${bytes} bytes a frame`)
  }
  contents.cuts.dispose()
})
