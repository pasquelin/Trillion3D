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
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { engineWorld } from './engineWorld.fixture.ts'

/** A display frame's span, and the most frames a wait gives what it waits for. */
const FRAME_MS = 16
const MOST_FRAMES = 300
/** The meshes added and removed, one after the other. */
const CYCLES = 4

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

test('meshes of geometries of their own added and removed leave the manifest and their geometries', async (t) => {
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
  const rt = kept.rt!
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
