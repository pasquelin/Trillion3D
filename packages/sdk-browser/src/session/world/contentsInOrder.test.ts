// The meshes of a reference's world land in the order they are read (`AssemblyHooks.inOrder`, #1573): the workers land the cuts of a
// burst in any order, the session's roots took it, and a reference drawn twice stood on two tables of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { box } from './contentsAhead.fixture.ts'
import { contentsOn } from './contents.ts'
import { heldContents } from './contentsHeld.ts'

/** The meshes in the order they are seated, each as soon as it landed, the second's cut there before the first's. */
async function seated(inOrder: boolean) {
  const meshes = [box(1), box(2)],
    scene = object.group()
  for (const mesh of meshes) scene.add(mesh)
  const held = heldContents(scene, createWorldNotices(), undefined, { inOrder: () => inOrder })
  const { of } = held.cuts,
    first = createDeferred<void>(),
    second = createDeferred<void>()
  held.cuts.of = async (mesh: Mesh) => {
    const cut = await of(mesh)
    if (mesh === meshes[0]) await first.promise
    else second.resolve()
    return cut
  }
  const contents = contentsOn(held)
  contents.changed(scene)
  const order: number[] = []
  const seat = () => {
    contents.seat()
    for (const mesh of contents.seats.keys()) {
      const at = meshes.indexOf(mesh)
      if (!order.includes(at)) order.push(at)
    }
  }
  const resolving = contents.resolve(seat)
  await second.promise // however long its worker takes, then the turns its landing takes
  await turns(50)
  first.resolve()
  await resolving
  seat()
  contents.cuts.dispose()
  return order
}

test("a reference's meshes land in the order they are read, whichever cut is there first", async () => {
  assert.deepEqual(await seated(true), [0, 1])
})

test("a play's mesh is seated as soon as its own cut lands", async () => {
  assert.deepEqual(await seated(false), [1, 0])
})
