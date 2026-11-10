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
import '../../../wasm/sdkWasm.fixture.ts'

/** Each frame's span, ms. */
const FRAME_MS = 16

/** A world's dynamic geometry on a clock the test moves — a world's on a fixed time step, or the
 *  wall clock (`wall`) — and mocked timers: `frame` draws one frame — the uploads its session takes
 *  (`taken`, every one by default), the frame told, its span passed on the clock and the timers —,
 *  `rest` lets `ms` pass frame by frame. Each mesh read again is named (`rereads`), each frame asked
 *  counted (`woken`). */
function dynamicOn(t: TestContext, wall = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let clock = 0
  if (wall) t.mock.method(performance, 'now', () => clock)
  const rereads: string[] = [],
    counts = { cuts: 0 },
    woken = { count: 0 }
  const dynamic = createWorldDynamic(undefined, counts, {
    clock: wall ? undefined : () => clock,
    reread: (mesh) => void rereads.push(mesh.name),
    wake: () => void woken.count++,
  })
  const frame = (taken = true) => {
    dynamic.upload(1 << 30, { weigh: () => 0, write: () => taken, renewed: () => false })
    dynamic.drew({})
    clock += FRAME_MS
    t.mock.timers.tick(FRAME_MS)
  }
  const rest = (ms: number, taken = true) => {
    for (let spent = 0; spent < ms; spent += FRAME_MS) frame(taken)
  }
  return { dynamic, rereads, counts, woken, frame, rest }
}

/** A mesh of a plane `declared` dynamic or not, read as the world's table reads it: the dynamic
 *  path's resource, worn by the mesh in place of the one it wore (`cuts.ts`, `wear`), when it takes
 *  it, else null. */
function sheet(dynamic: ReturnType<typeof createWorldDynamic>, declared = false, name = 'sheet') {
  const plane = geometry.plane(1, 1, 3, 3)
  if (declared) plane.usage = 'dynamic'
  const mesh = object.mesh(plane, material.meshStandard({}))
  mesh.name = name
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
    world.frame()
  }
}

test('a geometry its rewrites turned dynamic rests a quiet window, then its meshes are read again once and it is said static', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world.dynamic)
  assert.equal(await drawn.read(), null, 'first seen: static')
  world.frame()
  await stroke(world, drawn, 8)
  assert.equal(drawn.plane.usage, 'dynamic', 'two frames in a row: turned dynamic')
  // The stroke's last read began at the end of its last frame but one.
  const asked = world.woken.count
  world.rest(QUIET_MS - 2 * FRAME_MS)
  assert.deepEqual(world.rereads, [], 'not before a quiet window')
  assert.equal(drawn.plane.usage, 'dynamic')
  assert.ok(world.woken.count > asked, "its world's clock passes as frames are drawn: one asked")
  world.rest(2 * FRAME_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'read again once quiet')
  assert.equal(drawn.plane.usage, 'static', 'said static again')
  assert.equal(world.dynamic.wants(drawn.mesh), false, 'its next read is the static path')
  const woken = world.woken.count
  world.rest(20 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'once: no frame of the rest reads it again')
  assert.equal(world.woken.count, woken, 'and no frame asked for it any more')
})

test('a geometry that rests while another is still rewritten is read again once, not at each window', async (t) => {
  const world = dynamicOn(t)
  const [resting, stroked] = [
    sheet(world.dynamic, false, 'resting'),
    sheet(world.dynamic, false, 'stroked'),
  ]
  await Promise.all([resting.read(), stroked.read()])
  world.frame()
  await stroke(world, resting, 3)
  // The other's stroke goes on for six windows, each read asking frames.
  await stroke(world, stroked, Math.ceil((6 * QUIET_MS) / FRAME_MS))
  assert.deepEqual(world.rereads, ['resting'], 'the resting one read again once')
  assert.equal(stroked.plane.usage, 'dynamic', 'the stroked one dynamic still')
  world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['resting', 'stroked'], 'then the other once it rests')
})

test('a geometry whose resource is still being cut when the window passes rests once it landed', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world.dynamic)
  await drawn.read()
  world.frame()
  drawn.rewrite(0.1)
  await drawn.read()
  world.frame()
  drawn.rewrite(0.2)
  // Turned dynamic: its first resource is cut while the frames pass, never awaited by them. Its
  // read reaches the cut within the microtasks, as it does before any timer fires.
  const cutting = drawn.read()
  await Promise.resolve()
  world.rest(3 * QUIET_MS)
  assert.equal(drawn.plane.usage, 'dynamic', 'its read in flight: dynamic still')
  assert.ok(await cutting)
  world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'landed, then quiet: read again')
})

test('on the wall clock a geometry waiting on time alone asks no frame, and rests all the same', async (t) => {
  const world = dynamicOn(t, true)
  const drawn = sheet(world.dynamic)
  await drawn.read()
  world.frame()
  await stroke(world, drawn, 8)
  const asked = world.woken.count
  world.rest(2 * QUIET_MS)
  assert.equal(world.woken.count, asked, 'no frame asked')
  assert.deepEqual(world.rereads, ['sheet'], 'read again once quiet')
})

test('a geometry declared dynamic never rests', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world.dynamic, true)
  await drawn.read()
  world.frame()
  await stroke(world, drawn, 4)
  world.rest(10 * QUIET_MS)
  assert.deepEqual(world.rereads, [], 'never read again')
  assert.equal(drawn.plane.usage, 'dynamic')
  assert.equal(world.woken.count, 0, 'no frame asked')
})

test('a rewrite read and not yet uploaded holds its geometry dynamic, asking frames, until it went up', async (t) => {
  // On the wall clock: the frames it asks are its upload's alone.
  const world = dynamicOn(t, true)
  const drawn = sheet(world.dynamic)
  await drawn.read()
  world.frame()
  await stroke(world, drawn, 3)
  // A rewrite read, then frames whose session does not take it: it stays pending.
  drawn.rewrite(0.5)
  await drawn.read()
  const woken = world.woken.count
  world.rest(3 * QUIET_MS, false)
  assert.deepEqual(world.rereads, [], 'its rewrite not uploaded: dynamic still')
  assert.ok(world.woken.count > woken, 'and frames asked for its upload')
  world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, ['sheet'], 'uploaded, then quiet: read again')
})

test('a geometry that rested turns dynamic again at its first rewrite, its stroke going on', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world.dynamic)
  await drawn.read()
  world.frame()
  await stroke(world, drawn, 4)
  world.rest(2 * QUIET_MS)
  assert.equal(drawn.plane.usage, 'static')
  // A single rewrite, frames after the last: not two in a row.
  drawn.rewrite(0.9)
  assert.ok(await drawn.read(), 'dynamic again at once')
  assert.equal(drawn.plane.usage, 'dynamic')
  world.rest(2 * QUIET_MS)
  assert.equal(world.rereads.length, 2, 'and rests again once quiet')
  assert.equal(drawn.plane.usage, 'static')
})

test('a geometry no mesh draws any more leaves the dynamic path with its last resource', async (t) => {
  const world = dynamicOn(t)
  const drawn = sheet(world.dynamic)
  await drawn.read()
  world.frame()
  let cut: Cut | null = null
  for (let k = 1; k <= 3; k++) {
    drawn.rewrite(k / 10)
    cut = (await drawn.read()) ?? cut
    world.frame()
  }
  assert.ok(cut)
  world.dynamic.forget(cut)
  assert.equal(drawn.plane.usage, 'static', 'said static at once')
  world.rest(2 * QUIET_MS)
  assert.deepEqual(world.rereads, [], 'no mesh to read again')
})
