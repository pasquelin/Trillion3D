// A page that adds a mesh of a geometry of its own and removes it, again and again — a game's
// shots, an editor's adds and deletes —: its resource joins the running session and leaves it with
// its last mesh (`contents.ts`, `letGoEmptied`; `../../placement/append/webgpuRelease.ts`), its
// primitive out of the manifest and its finder (`leavePrimitive`), and nothing reaches its geometry
// nor the one its resource drew (`../../frame/prepare/catalogueGrowth.ts`, `leaveCatalogue`): the
// manifest as it stood before each add. Its records and roots stay at their ranks until the next
// cut made beside packs them out, once those let go outnumber the roots that stay and 64
// (`../../placement/growth/grownCutStart.ts`, `compactionDue`): bounded, by twice the roots that
// stay and 64 more. The engine's own session over the mock device (`engineWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { freshMeshSession } from './freshMesh.fixture.ts'

/** The meshes added and removed, one after the other. */
const CYCLES = 4

test('meshes of geometries of their own added and removed leave the manifest and their geometries', async (t) => {
  const { world, rt, until } = await freshMeshSession(t)
  const { primitives } = rt.context.metadata
  /** One mesh of a sphere of its own added, drawn, removed and let go: weak references to its
   *  geometry and to the one its resource drew. */
  const cycle = async () => {
    const before = { primitives: primitives.length, draws: rt.context.draws.length }
    const mesh = object.mesh(
      geometry.sphere(0.2, 8, 4),
      material.meshStandard({ color: '#40a0c0' }),
    )
    world.scene.add(mesh)
    await until(() => world.draws(mesh), 'the mesh added draws')
    const drawn = world.seatOf(mesh)!.batch.cut.geometry
    assert.ok(primitives.length > before.primitives, 'its primitive joined the manifest')
    const refs = [new WeakRef(mesh.geometry), new WeakRef(drawn)]
    world.scene.remove(mesh)
    await until(() => rt.context.draws.length === before.draws, 'its resource let go')
    assert.equal(primitives.length, before.primitives, 'its primitive left the manifest')
    return refs
  }
  const stay = () => rt.layout.selectionRoots.length - rt.layout.rootsLeft
  const opened = stay()
  const refs: WeakRef<object>[] = []
  for (let k = 0; k < CYCLES; k++) appendAll(refs, await cycle())
  assert.equal(stay(), opened, 'the roots that stay, those the world draws')
  const collected = await collectUntil(() => refs.every((ref) => ref.deref() === undefined))
  assert.ok(collected, 'nothing reaches the geometries of the meshes removed')
})
