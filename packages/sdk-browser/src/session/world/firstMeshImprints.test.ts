// The first mesh a world opened on nothing takes is drawn with no image held after it: its join
// compiles the classes its pages are shaded by before it enters (`classGate.ts`), and the surface
// atlas, which a world of no mesh never made and the image that first draws it makes, has its
// capture swap in its pipes and the twins of the classes it shades the mesh's imprints with
// (`imprintClassesCompiled`): started off the thread, none asked, no frame held on them, the imprints
// captured once they landed, as a primitive's pipeline states precache before its proxy draws. The
// engine's own session over the mock device, its pipelines compiling over `COMPILE_FRAMES` from its
// first image on (`compilingDevice`), the frames led on the engine's own signals (`ledFrames`). One
// that emits has the classes writing the emission layer (`withEmissiveAo`) swapped in too, the set
// in place drawn until all landed: no image held on them either.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import {
  COMPILE_FRAMES,
  compilingDevice,
  ledFrames,
  running,
  type World,
} from './restyle.fixture.ts'

/** Frames led from the add: past the compiles of its join and those of the frames after. */
const FRAMES = 4 * COMPILE_FRAMES

/** The frames led from adding a box worn in `paint` to a world opened on nothing, its device
 *  compiling from then on: no image held once the box is drawn, nothing refused. */
async function firstMeshDrawn(t: TestContext, paint: Material) {
  const world = engineWorld(t, undefined, { ...BACKEND, asyncPipelines: true })
  await running(world, () => true)
  const compiles = compilingDevice(t, world)
  const mesh = object.mesh(geometry.box(1, 1, 1), paint)
  // The compiles each frame is held on, read once it ran.
  const held: string[][] = []
  const looks = () => {
    held.push(heldCompiles(world.gpu.device))
    return { before: false, after: world.draws(mesh) }
  }
  const led = await ledFrames(world, () => world.scene.add(mesh), looks, FRAMES, compiles)
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  const first = led.findIndex(({ shown, look }) => shown && look === 'after')
  assert.ok(first >= 0, 'the mesh is drawn')
  const frozen = led.flatMap(({ shown }, at) => (at > first && !shown ? [at] : []))
  assert.deepEqual(
    frozen.map((at) => [at, held[at]]),
    [],
    `no image held once it is drawn (first at ${first})`,
  )
  return led
}

test('the first mesh of a world opened on nothing is drawn with no image held after it: the capture of its imprints swaps in what it shades them with', async (t) => {
  await firstMeshDrawn(t, material.meshStandard())
})

test('the first emitting mesh of a world opened on nothing is drawn with no image held after it: the classes writing the emission layer compile off the frame, the set in place drawn until all landed', async (t) => {
  const led = await firstMeshDrawn(t, material.meshStandard({ emissive: 0xff0000 }))
  assert.equal(led.at(-1)?.compiling, 0, 'every compile landed')
})

/** From now on, each imprint twin `world`'s device compiles (`ShadeClasses.imprints`, its `IMPRINT_VIEWS`
 *  constant set) lands once `land` is called; every other pipeline at once. */
function holdingTwins(world: World) {
  const { device } = world.gpu
  const make = device.createComputePipelineAsync.bind(device)
  const held: (() => void)[] = []
  let holding = true
  device.createComputePipelineAsync = (descriptor) =>
    holding && descriptor.compute.constants?.IMPRINT_VIEWS === 1
      ? new Promise<void>((land) => void held.push(land)).then(() => make(descriptor))
      : make(descriptor)
  return {
    get held() {
      return held.length
    },
    land() {
      holding = false
      for (const twin of held.splice(0)) twin()
    },
  }
}

/** The imprint raster passes `world`'s device was handed so far. */
const rasters = (world: World) =>
  world.gpu.computePasses.filter(({ label }) => label === 'Trillion3D imprint capture raster')
    .length

test("the capture of the first mesh's imprints draws nothing while the twins it shades them with compile, no image held, and draws once they landed", async (t) => {
  const world = engineWorld(t, undefined, { ...BACKEND, asyncPipelines: true })
  await running(world, () => true)
  const twins = holdingTwins(world)
  const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  world.scene.add(mesh)
  await running(world, () => world.draws(mesh))
  const before = rasters(world)
  // Each a shown image: none is held on the twins.
  for (let frame = 0; frame < 8; frame++) await running(world, () => true)
  assert.ok(twins.held > 0, 'the capture started its twins')
  assert.equal(rasters(world), before, 'no imprint drawn while they compile')
  twins.land()
  for (let frame = 0; frame < 40 && rasters(world) === before; frame++)
    await running(world, () => true)
  assert.ok(rasters(world) > before, 'the imprints are drawn once they landed')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []])
})
