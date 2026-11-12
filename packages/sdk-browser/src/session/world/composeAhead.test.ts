// THE COMPOSITION'S KERNELS, MADE AHEAD. A parent whose children are seated leaf meshes — a car's body
// and its wheel — is composed on the GPU from its first move (`poses/poseLinks.ts`,
// `../../placement/compose/gpuCompose.ts`), by two kernels started with what no frame waits for
// (`startProgramsAhead`): that move, after the first image, asks the device for no program and holds
// no frame — at load or brought after the first image. Where they have not landed yet, the parent is
// refused its link and its child written as any node's, in that very frame, until a move after they
// landed links it (`takesLinks`). Either way the child is drawn where the transform tree puts it, to
// the bit: the roots' double worlds hold its `matrixWorld`, sent from its row or composed by the
// shipped kernel, which the mock device runs (`tests/kit/fakeDevice/fakeComputeRows.ts`). The
// engine's own session over the mock device (`engineWorld`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { BACKEND, type FakeBuffer } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { packDoubles } from '../../../../math/src/float/splitDouble.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { composeKernels } from '../../placement/compose/gpuComposeFrame.ts'
import { ROOT_WORLD_WORDS } from '../../placement/roots/rootWorldSends.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { BEHIND, DESKTOP, ledFrames, ledgerOf } from './programsAhead.fixture.ts'

/** The kernels that compose a moved parent's children, by name (`composeKernels`). */
const COMPOSE = /^Trillion3D compose (roots|worlds) /

type World = ReturnType<typeof engineWorld>

/** A world on the engine's own session, handed the factory the renderer family hands it
 *  (`MeasuredWorldOptions.engine`), the runtime it makes kept (`kept.rt`); a floor in it, and a
 *  sky light. */
function keptWorld(t: TestContext) {
  const camera = new Camera('perspective')
  camera.position.set(2.2, 1.8, 3.2)
  camera.lookAt(0, 0.4, 0)
  const kept: { rt?: WebgpuPagesRuntime } = {}
  const world = engineWorld(
    t,
    undefined,
    { ...BACKEND, asyncPipelines: true, limits: DESKTOP },
    {
      camera,
      given: {
        engine: (context) =>
          webgpuPagesEngine(context, (kept.rt = createWebgpuPagesRuntime(context))),
      },
    },
  )
  const floor = object.mesh(geometry.box(6, 0.1, 6), material.meshStandard({ color: '#8a8f99' }))
  floor.position.set(0, -0.05, 0)
  world.scene.add(floor)
  world.scene.add(light.hemisphere({ color: '#bcd4ff', groundColor: '#5a4a3c', intensity: 1 }))
  return { world, floor, kept }
}

/** A car's body and its wheel, a leaf mesh seated under it: a parent the session composes. */
function car() {
  const paint = material.meshStandard({ color: '#c03020' })
  const body = object.mesh(geometry.box(1, 0.4, 2), paint)
  body.position.set(0, 0.6, 0)
  const wheel = object.mesh(geometry.box(0.3, 0.3, 0.3), paint)
  wheel.position.set(0.6, -0.3, 0.8)
  wheel.rotation.z = 0.4
  body.add(wheel)
  return { body, wheel }
}

/** Whether every root drawn from `mesh`'s row holds, in the roots' double worlds the decode and the
 *  cut read (`../../placement/roots/rootWorlds.ts`), the world the transform tree gives it, word for
 *  word. */
function standsAt(rt: WebgpuPagesRuntime, world: World, mesh: Mesh) {
  const seat = world.seatOf(mesh)!,
    { data } = rt.rootWorlds!.worlds as unknown as FakeBuffer
  const tree = new Uint32Array(ROOT_WORLD_WORDS)
  packDoubles(tree, 0, mesh.matrixWorld.elements)
  const ranks = rt.layout.selectionRoots.flatMap(({ placement }, rank) =>
    placement?.rows === seat.batch.rows && placement.index === seat.row ? [rank] : [],
  )
  const bytes = ROOT_WORLD_WORDS * 4
  return (
    ranks.length > 0 &&
    ranks.every((rank) => {
      const held = new Uint32Array(data.slice(rank * bytes, (rank + 1) * bytes).buffer)
      return held.every((word, k) => word === tree[k])
    })
  )
}

/** `moves` moves of `body` along x, each frame's image drawn with `wheel` where the tree puts it. */
async function drive(
  { frame, read }: ReturnType<typeof ledFrames>,
  rt: WebgpuPagesRuntime,
  { world, body, wheel }: { world: World; body: Mesh; wheel: Mesh },
  moves: number,
) {
  for (let step = 0; step < moves; step++) {
    await frame(() => void (body.position.x += 0.5))
    assert.ok(read.shown, `move ${step}: its image drawn, no frame held`)
    assert.ok(standsAt(rt, world, wheel), `move ${step}: the wheel where the tree puts it`)
  }
}

test('a parent moved after the first image while the composition’s kernels compile asks no program and holds no frame: its child is written that very frame as any node’s, and composed on the GPU from a move after they landed', async (t) => {
  let land = () => {}
  const landing = new Promise<void>((settle) => (land = settle))
  const { world, kept } = keptWorld(t)
  const { body, wheel } = car()
  world.scene.add(body)
  // The two kernels answer only once `land` is called: still compiling at the first move.
  const { asked, at } = ledgerOf(t, world.gpu.device, (name) =>
    COMPOSE.test(name) ? landing : undefined,
  )
  const frames = ledFrames(world, at, () => world.draws(body) && world.draws(wheel))
  while (frames.read.first < 0 && at.frame < 120) await frames.frame()
  assert.ok(frames.read.first >= 0, 'the first image is drawn')
  for (let still = 0; still < 8; still++) await frames.frame()
  const rt = kept.rt!,
    device = rt.gpu.device!
  const kernels = [composeKernels.roots(device), composeKernels.worlds(device)]
  assert.deepEqual(
    kernels.map((kernel) => kernel.pending),
    [true, true],
    'started ahead, still compiling',
  )
  // The first move; the kernels land once its image is drawn.
  await frames.frame(() => void (body.position.x += 0.5), land)
  assert.ok(frames.read.shown, 'its image drawn, no frame held')
  assert.equal(rt.compose?.parentIds.has(body) ?? false, false, 'its link refused')
  assert.ok(standsAt(rt, world, wheel), 'the wheel where the tree puts it, written as any node')
  assert.deepEqual(
    kernels.map((kernel) => kernel.ready),
    [true, true],
    'landed',
  )
  await drive(frames, rt, { world, body, wheel }, 4)
  assert.equal(rt.compose?.parentIds.has(body), true, 'linked: composed on the GPU')
  const after = asked
    .filter(({ frame, name }) => frame > frames.read.first && !BEHIND.test(name))
    .map(({ name }) => name)
  assert.deepEqual(after, [], 'no program asked after the first image')
  assert.deepEqual(frames.read.held, [], 'no frame held')
})

test('a parent brought after the first image and moved holds no frame and asks none of the composition’s kernels: made ahead, they compose its child from its first move', async (t) => {
  const { world, floor, kept } = keptWorld(t)
  const { asked, at } = ledgerOf(t, world.gpu.device)
  const frames = ledFrames(world, at, () => world.draws(floor))
  while (frames.read.first < 0 && at.frame < 120) await frames.frame()
  assert.ok(frames.read.first >= 0, 'the first image is drawn')
  const { body, wheel } = car()
  await frames.frame(() => world.scene.add(body))
  for (let step = 0; step < 30 && !(world.draws(body) && world.draws(wheel)); step++)
    await frames.frame()
  assert.ok(world.draws(body) && world.draws(wheel), 'the car joins')
  const rt = kept.rt!
  await drive(frames, rt, { world, body, wheel }, 4)
  assert.equal(rt.compose?.parentIds.has(body), true, 'linked at its first move')
  assert.deepEqual(
    asked.filter(({ frame, name }) => frame >= 0 && COMPOSE.test(name)),
    [],
    'the composition’s kernels asked by no frame: made at prepare',
  )
  assert.deepEqual(frames.read.held, [], 'no frame held')
})
