// A geometry its rewrites turned dynamic goes back to the static path once it rested the world's
// quiet window — every rewrite read and uploaded —: the meshes drawing it are read again once, and
// it is said static; its next rewrite turns it dynamic again at once. One declared dynamic never
// rests. As the reference draws an edited landscape its static way again once its edits stopped for
// a lag (`ALandscapeProxy::UpdateNaniteRepresentation`), and caches a primitive as static again once
// it stopped invalidating (`r.Shadow.Virtual.Cache.FramesStaticThreshold`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { createWorldDynamic } from './dynamic.ts'
import { QUIET_MS } from '../quietWindow.ts'
import type { Cut } from '../cuts.ts'
import { families } from '../../host/families.ts'
import '../../../wasm/sdkWasm.fixture.ts'

// The rest's family landed before any geometry turns: each turn is handed to it at once, the
// frames of these tests timed to its window. Landing after the turn is the world test's
// (`dynamicRests.test.ts`).
await families.pageWork.load()

/** Each frame's span, ms. */
const FRAME_MS = 16

/** A world's dynamic geometry on a clock the test moves — a world's on a fixed time step, which only
 *  its frames move, or the wall clock (`wall`) — and mocked timers: `frame` draws one frame — the
 *  uploads its session takes (`taken`, every one by default), the frame told, its span passed on the
 *  clock and the timers —, `rest` lets `ms` pass frame by frame, `idle` with no frame drawn. Each mesh
 *  its rest asks read again is named (`rereads`, `sheet`). */
function dynamicOn(t: TestContext, wall = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let clock = 0
  if (wall) t.mock.method(performance, 'now', () => clock)
  const rereads: string[] = [],
    counts = { cuts: 0 }
  const dynamic = createWorldDynamic(undefined, counts, wall ? undefined : () => clock)
  // Each frame ends as a task does: the promises its timers settled have run before the next one —
  // unless `held`, which keeps every promise where it stands.
  const frame = async (taken = true, held = false) => {
    dynamic.upload(1 << 30, { weigh: () => 0, write: () => taken, renewed: () => false })
    dynamic.drew({})
    clock += FRAME_MS
    t.mock.timers.tick(FRAME_MS)
    if (!held) await Promise.resolve()
  }
  const rest = async (ms: number, taken = true, held = false) => {
    for (let spent = 0; spent < ms; spent += FRAME_MS) await frame(taken, held)
  }
  const idle = async (ms: number) => {
    for (let spent = 0; spent < ms; spent += FRAME_MS) {
      if (wall) clock += FRAME_MS
      t.mock.timers.tick(FRAME_MS)
      await Promise.resolve()
    }
  }
  return { dynamic, rereads, counts, frame, rest, idle }
}

/** A mesh of a plane `declared` dynamic or not, read as the world's table reads it: the dynamic
 *  path's resource, worn by the mesh in place of the one it wore (`cuts.ts`, `wear`), when it takes
 *  it, else null. Its holders told it changed with no new version — a world reads its meshes again
 *  (`Mesh.heard`) — name it in `rereads`. */
function sheet(world: ReturnType<typeof dynamicOn>, declared = false, name = 'sheet') {
  const { dynamic, rereads } = world
  const plane = geometry.plane(1, 1, 3, 3)
  if (declared) plane.usage = 'dynamic'
  const mesh = object.mesh(plane, material.meshStandard({}))
  mesh.name = name
  let version = plane.version
  plane._listeners.subscribe(() => {
    if (plane.version === version) rereads.push(name)
    version = plane.version
  })
  let worn: Cut | null = null
  const read = async (): Promise<Cut | null> => {
    if (!dynamic.wants(mesh)) return null
    const cut = await dynamic.of(mesh, 'faces', {}, false, () => {})
    worn?.users.delete(mesh)
    cut?.users.add(mesh)
    return (worn = cut)
  }
  /** Moves vertex 5, the list written: a version more. */
  const rewrite = (z: number) => {
    plane.attributes.position.setZ(5, z)
    plane.attributes.position.needsUpdate = true
  }
  return { plane, mesh, read, rewrite }
}

/** A stroke: `frames` frames, each rewriting the sheet and reading it. */
async function stroke(
  world: ReturnType<typeof dynamicOn>,
  { read, rewrite }: ReturnType<typeof sheet>,
  frames: number,
) {
  for (let k = 1; k <= frames; k++) {
    rewrite(k / 100)
    await read()
    await world.frame()
  }
}

test('a geometry its rewrites turned dynamic rests a quiet window, then its meshes are read again once and it is said static', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  assert.equal(await drawn.read(), null, 'first seen: static')
  await world.frame()
  await stroke(world, drawn, 8)
  assert.equal(drawn.plane.usage, 'dynamic', 'two frames in a row: turned dynamic')
  // Its window runs from the step that saw its last rewrite: one to two windows after it.
  await world.rest(QUIET_MS - 2 * FRAME_MS)
  assert.deepEqual(world.rereads, [], 'not before a quiet window')
  assert.equal(drawn.plane.usage, 'dynamic')
  await world.rest(QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'read again once quiet')
  assert.equal(drawn.plane.usage, 'static', 'said static again')
  assert.equal(world.dynamic.wants(drawn.mesh), false, 'its next read is the static path')
  await world.rest(20 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'once: no frame of the rest reads it again')
})

test('a geometry that rests while another is still rewritten is read again once, not at each window', async (t) => {
  const world = dynamicOn(t)
  const [resting, stroked] = [sheet(world, false, 'resting'), sheet(world, false, 'stroked')]
  await Promise.all([resting.read(), stroked.read()])
  await world.frame()
  await stroke(world, resting, 3)
  // The other's stroke goes on for six windows, each read asking frames.
  await stroke(world, stroked, Math.ceil((6 * QUIET_MS) / FRAME_MS))
  assert.deepEqual(world.rereads, ['resting'], 'the resting one read again once')
  assert.equal(stroked.plane.usage, 'dynamic', 'the stroked one dynamic still')
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['resting', 'stroked'], 'then the other once it rests')
})

test('a geometry whose resource is still being cut when the window passes rests once it landed', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.1)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.2)
  // Turned dynamic: its first resource is cut while the frames pass, never awaited by them. Its
  // read reaches the cut within the microtasks, as it does before any timer fires; the frames then
  // hold it where it stands.
  const cutting = drawn.read()
  await Promise.resolve()
  await world.rest(3 * QUIET_MS, true, true)
  assert.equal(drawn.plane.usage, 'dynamic', 'its read in flight: dynamic still')
  assert.ok(await cutting)
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'landed, then quiet: read again')
})

test('on the wall clock a geometry rests with no frame drawn: its timer alone rests it', async (t) => {
  const world = dynamicOn(t, true)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 8)
  await world.idle(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'read again once quiet')
})

test('on a fixed time step a world that draws no frame keeps its clock, and its geometry, still', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 8)
  await world.idle(4 * QUIET_MS)
  assert.deepEqual(world.rereads, [], 'no frame: no time passed on its clock')
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'its frames drawn: read again once quiet')
})

test('a geometry declared dynamic never rests', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world, true)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 4)
  await world.rest(10 * QUIET_MS)
  assert.deepEqual(world.rereads, [], 'never read again')
  assert.equal(drawn.plane.usage, 'dynamic')
})

test('a rewrite read and not yet uploaded holds its geometry dynamic until it went up', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 3)
  // A rewrite read, then frames whose session does not take it: it stays pending.
  drawn.rewrite(0.5)
  await drawn.read()
  await world.rest(3 * QUIET_MS, false)
  assert.deepEqual(world.rereads, [], 'its rewrite not uploaded: dynamic still')
  await world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'uploaded, then quiet: read again')
})

test('a geometry that rested turns dynamic again at its first rewrite, its stroke going on', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, 4)
  await world.rest(2 * QUIET_MS)
  assert.equal(drawn.plane.usage, 'static')
  // A single rewrite, frames after the last: not two in a row.
  drawn.rewrite(0.9)
  assert.ok(await drawn.read(), 'dynamic again at once')
  assert.equal(drawn.plane.usage, 'dynamic')
  await world.rest(2 * QUIET_MS)
  assert.equal(world.rereads.length, 2, 'and rests again once quiet')
  assert.equal(drawn.plane.usage, 'static')
})

test('a geometry no mesh draws any more leaves the dynamic path once quiet, its holders told once', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  let cut: Cut | null = null
  for (let k = 1; k <= 3; k++) {
    drawn.rewrite(k / 10)
    cut = (await drawn.read()) ?? cut
    await world.frame()
  }
  assert.ok(cut)
  // Its last resource let go (`cuts.ts`, `release`): the world reads none of it any more.
  cut.users.clear()
  world.dynamic.forget(cut)
  await world.rest(2 * QUIET_MS)
  assert.equal(drawn.plane.usage, 'static', 'said static')
  assert.deepEqual(world.rereads, ['sheet'], 'told once: a world reads again what it holds')
})

// A world disposed stops the rest of what it turned, a read of it in flight or not: on a fixed time
// step its clock stands still, and a timer left armed would step it a window after another, holding
// the world for ever; the read landing after it wakes nothing (#1286).
test('a world disposed stops its rest: no timer outlives it, nothing of it rests', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.1)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.2)
  // Turned, its first resource cut while windows pass: its rest waits on it, its landing watched.
  const cutting = drawn.read()
  await Promise.resolve()
  await world.rest(3 * QUIET_MS, true, true)
  world.dynamic.dispose()
  const armed = t.mock.method(globalThis, 'setTimeout')
  await world.idle(10 * QUIET_MS)
  await cutting
  await world.idle(10 * QUIET_MS)
  assert.equal(armed.mock.callCount(), 0, 'no timer armed after its world')
  assert.deepEqual(world.rereads, [], 'nothing rests on a dead world')
})

// A turn whose rest is reached once its world is gone — the family answering after the dispose —
// arms nothing.
test('a turn reaching its rest after its world is disposed arms nothing', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.1)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.2)
  assert.ok(world.dynamic.wants(drawn.mesh), 'turned: handed to its rest once the family answers')
  world.dynamic.dispose()
  const armed = t.mock.method(globalThis, 'setTimeout')
  await world.idle(10 * QUIET_MS)
  assert.equal(armed.mock.callCount(), 0, 'no timer armed after its world')
})
