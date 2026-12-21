// A world's runtime lends its assemblies, at their making, the frame they ask and the objects it
// names one by one (`AssemblyHooks`): a cell gone quiet asks the session a frame, and an object the
// world names draws itself — its placement leaves its group, and joins it again, quiet once more,
// when no longer named.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Scene } from '../scene.ts'
import { runtimeOf, sessionStandIn, type Open } from '../runtime.fixture.ts'
import { families } from '../../host/families.ts'

test('a world’s assemblies ask its session a frame once quiet, and leave out what it names', async () => {
  // The merge's code there before the first seat, its family's (`../worldAssemblies.ts`).
  await families.assemblies.load()
  // The renderer's code, which the opening asks at once (`warmOpening`): read here, its parse does
  // not fall between a frame and the catch of the ask it was followed by, the ask then missed.
  await families.webgpu.load()
  const { session } = sessionStandIn()
  let asked = () => {}
  session.invalidate = () => asked()
  let names: Object3D[] = []
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = runtimeOf(
    scene,
    Promise.resolve(),
    (error) => assert.fail(String(error)),
    (async () => session) as unknown as Open,
    undefined,
    undefined,
    { named: () => names },
  )
  const frame = async () => (await runtime.settled(), runtime.beforeFrame(), runtime.settled())
  const placed = object.mesh(geometry.box(1, 1, 1), material.meshStandard({}))
  scene.add(placed)
  await frame()
  await frame()
  /** The next frame the world asks its session: what a quiet window's timer asks once it fired,
   *  waited for itself — the placement joins its group after the frame that seats it settled, so a
   *  margin past the window misses it on a loaded machine. None asked, the test's timeout fails it. */
  const askedOnceQuiet = () => new Promise<void>((settle) => (asked = settle))
  // Its placement, quiet, asks a frame.
  await askedOnceQuiet()
  // Placed in its cell, which asks a frame once quiet: then nothing waits.
  await frame()
  await askedOnceQuiet()
  // Named, it leaves its cell and its group; no longer named, it joins it again and, quiet once
  // more, asks a frame.
  names = [placed]
  await frame()
  names = []
  await frame()
  await askedOnceQuiet()
  runtime.dispose()
})
