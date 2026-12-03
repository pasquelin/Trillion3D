// A value written into a material whose fields others share — one entry of the world's table for
// all of them (`materials/materials.ts`) — is drawn in the image of the next frame, the mesh that
// wears it in every image: the entry copied on the write, the mesh moves to the batch of its copy
// and draws from the row it held until that one draws (`seats.ts`, `handOver`), the other wearers
// keeping theirs — the last of them, alone in the entry, written in place (`repaint.ts`). Each copy
// is a batch that joins the session, its root a group of the cut's tree of its own (`joinStart`):
// the copies of an editing session spend the room the cut kept, and the one past it waits for no
// frame either — the cut over the roots is made as its join lands
// (`../../placement/growth/grownCutStart.ts`, `cutAhead`) and keeps an open's room (`placementRoom`),
// which takes the copies after it. As a reference's material instance written at run time is drawn
// so at the next frame, whatever its parameters were equal to. The engine's own session over the
// mock device (`engineWorld`), its world's clock held: no cell of it merges.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { TREE_SPAN, treeLevelCapacity } from '../../geometry/dag/placement/placementTree.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { heldThroughout, ledFrames, running, type World } from './restyle.fixture.ts'
import type { Seat } from './seats.ts'

/** The meshes painted alike, each in a material of its own, each written once a value of its own:
 *  past the groups the room of the cut they open on keeps — `treeLevelCapacity` member slots, these
 *  in the first groups —, one a copy. */
const MESHES = treeLevelCapacity(0) / TREE_SPAN + 8
/** The colour they are painted in, and the first of those they are written, one each. */
const GREY = 0x808080,
  RED = 0xff0000

/** Whether `seat`'s row draws: live, every page of it resident. */
const drawsSeat = (world: World, { batch, row }: Seat) =>
  batch.rows?.live[row] === 1 && !!world.runtime.explorer?.sourceResident?.(batch.rows, row)

/** The colour of the entry `seat`'s batch is drawn in. */
const colourOf = ({ batch }: Seat) => batch.entry.material.color.getHex()

test('a value written into a material others share is drawn in the image of the next frame, the mesh in every image, past the room of the cut too', async (t) => {
  const world = engineWorld(t, undefined, BACKEND, { clock: new Float64Array(1) })
  const meshes = Array.from({ length: MESHES }, (_, k) => {
    const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard({ color: GREY }))
    mesh.position.x = 2 * k
    world.scene.add(mesh)
    return mesh
  })
  await running(world, () => meshes.every(world.draws))
  const shared = world.seatOf(meshes[0])!.batch
  assert.ok(
    meshes.every((mesh) => world.seatOf(mesh)!.batch === shared),
    'one entry for all',
  )
  for (const [k, mesh] of meshes.entries()) {
    // Its row in the batch of the entry it shared, drawn grey; the one it draws from, in its value.
    const before = world.seatOf(mesh)!
    const looks = () => ({
      before: drawsSeat(world, before) && colourOf(before) === GREY,
      after: drawsSeat(world, world.seatOf(mesh)!) && colourOf(world.seatOf(mesh)!) === RED + k,
    })
    const written = () =>
      (mesh.material as ReturnType<typeof material.meshStandard>).color.set(RED + k)
    const led = await ledFrames(world, written, looks, 2)
    assert.deepEqual(heldThroughout(led, 1, `mesh ${k}`), [], `mesh ${k}: no frame held`)
  }
  assert.ok(
    meshes.every((mesh, k) => world.draws(mesh) && colourOf(world.seatOf(mesh)!) === RED + k),
    'each drawn in its value',
  )
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})
