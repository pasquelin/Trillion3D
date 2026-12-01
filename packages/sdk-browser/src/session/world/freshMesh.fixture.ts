// What the proofs of a mesh made by code that joins a running session and leaves it share
// (`freshMeshCover.test.ts`, its cover in root pages; `freshMeshLetGo.test.ts`, the manifest and
// its geometries): the engine's own session over the mock device (`engineWorld`), its pages runtime
// kept, a floor drawn, and a wait that leads frames until what it waits for holds.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { pause } from '../../geometry/cluster/checked.ts'
import { engineWorld } from './engineWorld.fixture.ts'

/** A display frame's span, and the most frames a wait gives what it waits for. */
const FRAME_MS = 16
const MOST_FRAMES = 300

/** The engine's session over the mock device, its camera before a floor, once the floor draws: the
 *  world, its pages runtime (`rt`), and `until`, which leads frames till `done` holds — asserted,
 *  `what` named, within `MOST_FRAMES`. */
export async function freshMeshSession(t: TestContext) {
  const camera = new Camera('perspective')
  camera.position.set(0, 0.5, 4)
  camera.lookAt(0, 0, 0)
  const kept: { rt?: WebgpuPagesRuntime } = {}
  const world = engineWorld(t, undefined, BACKEND, {
    camera,
    given: {
      engine: (context) =>
        webgpuPagesEngine(context, (kept.rt = createWebgpuPagesRuntime(context))),
    },
  })
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard({ color: '#8a8f99' }))
  floor.position.y = -0.3
  world.scene.add(floor)
  assert.ok(await world.runtime.drawable(), 'a session runs')
  const frame = async () => {
    world.runtime.invalidate()
    world.runtime.render()
    await pause(FRAME_MS)
  }
  const until = async (done: () => boolean, what: string) => {
    for (let k = 0; k < MOST_FRAMES && !done(); k++) await frame()
    assert.ok(done(), `${what}, within ${MOST_FRAMES} frames`)
  }
  await until(() => world.draws(floor), 'the floor draws')
  return { world, rt: kept.rt!, until }
}
