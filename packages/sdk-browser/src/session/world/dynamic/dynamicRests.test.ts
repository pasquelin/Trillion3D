// A mesh whose geometry a page rewrites on consecutive frames — an editor's stroke — draws it from a
// dynamic resource: one level of pages, no tree for the rays. Once the stroke rested the world's
// quiet window, the mesh draws it from a static resource — its coarser levels and its tree — cut once,
// and no frame after cuts it again; the next stroke draws from a dynamic resource at its first
// rewrite.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Batch } from '../batches.ts'
import { QUIET_MS } from '../quietWindow.ts'
import { heardOn } from '../../../diagnostic/world/worldNotices.fixture.ts'
import { dynamicWorld } from './dynamic.fixture.ts'

/** The resource a joined source draws. */
const cutOf = (source: unknown) => (source as Batch).cut

/** Whether a resource holds coarser levels than its triangles. */
const leveled = (source: unknown) =>
  cutOf(source).runtime.primitive.pages.some((page) => (page.level ?? 0) > 0)

/** How long a wait for the world's own event lasts before it is taken as never coming: wide, so a
 *  loaded machine only delays the event, and the test waits for it, never for a fixed span. */
const NEVER_MS = 20 * QUIET_MS

/** Waits, a little time between looks — drawing a frame at each when `frame` is given — until
 *  `done`, or `NEVER_MS` passed. */
async function until(done: () => boolean, frame?: () => Promise<unknown>) {
  const end = performance.now() + NEVER_MS
  while (!done() && performance.now() < end) {
    await frame?.()
    await sleep(5)
  }
  return done()
}

test('a stroke rested: its mesh draws a static resource with its levels and its tree, cut once; the next stroke is dynamic at its first rewrite', async () => {
  const world = dynamicWorld()
  // Each turn is said (`geometry-dynamic`): the turn is the world's, never written on the geometry.
  const { heard: turns, stop } = heardOn('geometry-dynamic')
  const sheet = geometry.plane(4, 4, 30, 30)
  world.scene.add(object.mesh(sheet, material.meshStandard({})))
  await world.frame()
  const position = sheet.attributes.position
  const rewrite = (z: number) => {
    position.setZ(40, z)
    position.needsUpdate = true
  }
  // When the stroke's last rewrite was written: the quiet window runs from it at the earliest.
  let stilled = 0
  for (let frame = 1; frame <= 8; frame++) {
    stilled = performance.now()
    rewrite(frame / 100)
    await world.frame()
  }
  await sleep(0)
  assert.equal(turns.length, 1, 'turned dynamic by its stroke')
  const last = () => world.added.at(-1)
  assert.ok(!!last() && !!cutOf(last()).dynamic, 'drawn from its dynamic resource')
  assert.ok(!leveled(last()) && !cutOf(last()).runtime.primitive.rayTracing, 'no level, no tree')
  // A world its page draws no frame of: its rest, one to two windows after the stroke, tells the
  // mesh its geometry changed with no new version, and the mesh read again asks a frame. Each is
  // the world's own event, waited for — a loaded machine delays it —, its rest timed on the clock
  // the window reads: a window after the stroke at the earliest, never before, never missing.
  let rest: { at: number; asked: number } | undefined
  const version = sheet.version
  const hear = () => {
    if (!rest && sheet.version === version)
      rest = { at: performance.now(), asked: world.asked.count }
  }
  const unheard = sheet._listeners.subscribe(hear)
  assert.ok(await until(() => !!rest), 'rested once quiet')
  unheard()
  assert.ok(rest!.at - stilled >= QUIET_MS, 'rested a quiet window after the stroke, never before')
  assert.ok(await until(() => world.asked.count > rest!.asked), 'a frame asked once quiet')
  const rested = await until(() => !!last() && !last()!.dynamic && leveled(last()), world.frame)
  assert.ok(rested, 'a static resource with its levels joined once quiet')
  assert.ok(!!cutOf(last()).runtime.primitive.rayTracing, 'its tree for the rays')
  const [served, added] = [world.served.count, world.added.length]
  await sleep(QUIET_MS + 50)
  for (let frame = 0; frame < 20; frame++) await world.frame()
  assert.deepEqual([world.served.count, world.added.length], [served, added], 'never cut again')
  rewrite(0.5)
  await world.frame()
  await sleep(0)
  assert.equal(turns.length, 2, 'its next stroke is dynamic at its first rewrite, said again')
  stop()
  world.end()
})
