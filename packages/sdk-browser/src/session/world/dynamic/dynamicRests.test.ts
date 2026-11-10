// A mesh whose geometry a page rewrites on consecutive frames — an editor's stroke — draws it from a
// dynamic resource: one level of pages, no tree for the rays. Once the stroke rested the world's
// quiet window, the mesh draws it from a static resource — its coarser levels and its tree — cut once,
// and no frame after cuts it again; the next stroke draws from a dynamic resource at its first
// rewrite. As the reference draws an edited landscape its static way again once its edits stopped
// for a lag (`ALandscapeProxy::UpdateNaniteRepresentation`).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Batch } from '../batches.ts'
import { QUIET_MS } from '../quietWindow.ts'
import { worldNoticeListeners } from '../../../diagnostic/world/worldNotices.ts'
import { dynamicWorld } from './dynamic.fixture.ts'

/** The resource a joined source draws. */
const cutOf = (source: unknown) => (source as Batch).cut

/** Whether a resource holds coarser levels than its triangles. */
const leveled = (source: unknown) =>
  cutOf(source).runtime.primitive.pages.some((page) => (page.level ?? 0) > 0)

/** Draws frames, a little time between them, until `done` or `most` frames. */
async function framesUntil(world: ReturnType<typeof dynamicWorld>, done: () => boolean, most = 60) {
  for (let k = 0; k < most && !done(); k++) {
    await world.frame()
    await sleep(5)
  }
  return done()
}

test('a stroke rested: its mesh draws a static resource with its levels and its tree, cut once; the next stroke is dynamic at its first rewrite', async () => {
  const world = dynamicWorld()
  // Each turn is said (`geometry-dynamic`): the turn is the world's, never written on the geometry.
  const turns: unknown[] = []
  const stop = worldNoticeListeners.subscribe(
    (n) => void (n.phase === 'geometry-dynamic' && turns.push(n.context)),
  )
  const sheet = geometry.plane(4, 4, 30, 30)
  world.scene.add(object.mesh(sheet, material.meshStandard({})))
  await world.frame()
  const position = sheet.attributes.position
  const rewrite = (z: number) => {
    position.setZ(40, z)
    position.needsUpdate = true
  }
  for (let frame = 1; frame <= 8; frame++) {
    rewrite(frame / 100)
    await world.frame()
  }
  await sleep(0)
  assert.equal(turns.length, 1, 'turned dynamic by its stroke')
  const last = () => world.added.at(-1)
  assert.ok(!!last() && !!cutOf(last()).dynamic, 'drawn from its dynamic resource')
  assert.ok(!leveled(last()) && !cutOf(last()).runtime.primitive.rayTracing, 'no level, no tree')
  // A world its page draws no frame of: its rest, one to two windows after the stroke, reads its
  // mesh again, which asks one.
  const asked = world.asked.count
  await sleep(2 * QUIET_MS + 50)
  assert.ok(world.asked.count > asked, 'a frame asked once quiet')
  const rested = await framesUntil(world, () => !!last() && !last()!.dynamic && leveled(last()))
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
