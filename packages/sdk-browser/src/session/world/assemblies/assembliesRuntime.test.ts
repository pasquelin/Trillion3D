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
import { QUIET_MS } from '../quietWindow.ts'

/** Past a quiet window: the timer it sets has fired. */
const quiet = () => new Promise((settle) => setTimeout(settle, QUIET_MS + 100))

test('a world’s assemblies ask its session a frame once quiet, and leave out what it names', async () => {
  const { session } = sessionStandIn()
  const asked = { frames: 0 }
  session.invalidate = () => void asked.frames++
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
  const frames = () => asked.frames
  let before = frames()
  await quiet()
  assert.ok(frames() > before, 'its placement, quiet, asks a frame')
  // Placed in its cell, which asks a frame once quiet: then nothing waits.
  await frame()
  await quiet()
  // Named, it leaves its cell and its group; no longer named, it joins it again, quiet once more.
  names = [placed]
  await frame()
  names = []
  await frame()
  before = frames()
  await quiet()
  assert.ok(frames() > before, 'back in its group, quiet again, it asks a frame')
  runtime.dispose()
})
