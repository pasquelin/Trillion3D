// A batch handed to the session grows its rows once its join landed, never while it is on its way:
// the roots the join brings read the rows it was handed with, and rows grown under them would be read
// by no root — the meshes seated on them never drawn, the hand-over to them waiting `LIVE_MS` (30 s)
// to show nothing. Unreal adds and removes primitives in the update that opens a frame
// (`FScene::UpdateAllPrimitiveSceneInfos`), never resizing a scene array an add still reads. Here a
// second mesh takes the material a first just joined with, its resource the same — a terrain dressed
// anew, its drawn mesh and the keeper of its level landing apart (`Terrain.material`): both are drawn
// in it within two frames (`batches.ts`, `growHeldBatches`, `landed`). The engine's own session over
// the mock device (`engineWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running, type World } from './restyle.fixture.ts'

/** A display frame's span. */
const FRAME_MS = 16
/** The frames the material is waited for. */
const FRAMES = 6
const WORN = '2a4a1a'

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** The frame from which each of `meshes` draws from a row worn in `WORN` — live, every page
 *  resident —, -1 none within `FRAMES`. */
async function wornFrom(world: World, meshes: readonly Mesh[]) {
  const from = meshes.map(() => -1)
  for (let frame = 0; frame < FRAMES; frame++) {
    world.runtime.render()
    meshes.forEach((mesh, k) => {
      const entry = world.seatOf(mesh)?.batch.entry
      if (from[k] < 0 && entry?.material.color.getHexString() === WORN && world.draws(mesh))
        from[k] = frame
    })
    await Promise.all([pause(FRAME_MS), world.runtime.settled()])
  }
  return from
}

test('a mesh given the material another mesh of its resource just joined with, while that batch joins, is drawn in it, and so is the other', async (t) => {
  const world = engineWorld(t)
  const sheet = geometry.plane(4, 4, 20, 20)
  sheet.usage = 'dynamic'
  const moved = object.mesh(sheet, material.meshStandard({ color: '#808080' }))
  world.scene.add(moved)
  await running(world, () => world.draws(moved))
  // A second mesh of the resource joins wearing another material: its batch is handed to the session.
  const worn = material.meshStandard({ color: `#${WORN}` })
  const joined = object.mesh(sheet, worn)
  joined.position.x = 3
  world.scene.add(joined)
  // The first takes it once that batch holds its rows, before its join lands: no frame between.
  for (let k = 0; k < 10_000 && !world.seatOf(joined); k++) await Promise.resolve()
  assert.ok(world.seatOf(joined), 'the batch was handed to the session')
  moved.material = worn
  const from = await wornFrom(world, [joined, moved])
  assert.deepEqual(
    from.map((frame) => frame >= 0 && frame <= 2),
    [true, true],
    `drawn in the material from frames ${from}`,
  )
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})
