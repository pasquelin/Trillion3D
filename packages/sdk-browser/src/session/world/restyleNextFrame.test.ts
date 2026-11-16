// A drawn mesh given another geometry or material in a running world is never missing from an
// image: it draws the look it wore until its new one draws, then the new one alone, as a primitive
// whose render state is created again keeps its proxy drawn while the pipeline states of its new
// materials precache (`FPSOPrecacheComponentData`, `UseFallbackMaterialUntilPSOPrecached`, the
// previous look standing for the fallback). The new look is in the image of the frame that
// follows the work it waits on: its resource cut — the next frame, as a mesh added is
// (`joinNextFrame.test.ts`) —, and the pipelines of a class it brings compiled; frames are not
// held meanwhile. Its row joins the session's cut in the change list of the frame that draws it
// (`contents.ts`, `handOver`, `joinLanded`), drawn there: that image drew clusters of its row, every
// page they come from resident (`engineWorldCore.fixture.ts`, `seatInImage`); a page of a dynamic geometry
// whose bytes the session holds is handed them (`../../frame/io/catalogue.ts`, `takeHeldBytes`); a
// class enters with its graph's cutouts and offsets in the session's rasters
// (`../../placement/append/classGate.ts`). A value written in place that moves its rows into a class
// to compile keeps the class and the record they wore until it landed, the image never held
// (`../../materials/table/materialHold.ts`). No wait on the world (`world.awaitPages`) anywhere.
// The engine's own session over the mock device, its pipelines compiling over `COMPILE_FRAMES`.
import '../../materials/graph/compilerHeld.fixture.ts'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import { maskOf } from '../../materials/graph/maskProgram.ts'
import { wpoOf } from '../../materials/graph/wpoProgram.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import type { Seat } from './seats.ts'
import {
  COMPILE_FRAMES,
  compilingDevice,
  heldThroughout,
  ledFrames,
  rested,
  running,
  type Frame,
  type World,
} from './restyle.fixture.ts'

/** Frames led from the change: past two rounds of compiles and the hand-over. */
const FRAMES = 4 * COMPILE_FRAMES

/** A sheet whose vertices are rewritten in place (`usage: 'dynamic'`). */
function sheet(segments: number) {
  const shape = geometry.plane(4, 4, segments, segments)
  shape.usage = 'dynamic'
  return shape
}

/** A graph material: a noise for its base colour, and `extra` wired besides. */
function graphPaint(scale: number, extra?: (graph: ReturnType<typeof material.graph>) => void) {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.noise({ scale }))
  extra?.(graph)
  return material.meshStandard({ graph })
}

/** Whether the last image drew `seat`'s row: clusters of it, every page they come from resident
 *  (`World.seatInImage`). */
const drawsSeat = (world: World, seat: Seat) => world.seatInImage(seat)

/** A world drawing one mesh of `shape` in a standard material, at rest — what its opening started
 *  done (`rested`) —, its device compiling from then on; its camera 6 m back, the mesh in its view. */
async function drawnMesh(t: TestContext, shape: Geometry) {
  const camera = new Camera('perspective')
  camera.position.set(0, 0, 6)
  const world = engineWorld(t, undefined, { ...BACKEND, asyncPipelines: true }, { camera })
  const mesh = object.mesh(shape, material.meshStandard())
  world.scene.add(mesh)
  await running(world, () => world.draws(mesh))
  await rested(world)
  return { world, mesh, compiles: compilingDevice(t, world) }
}

/** `change` made to the drawn mesh of a world holding `shape`: the frames led, each read for the
 *  look the mesh wore and its new one. */
async function restyled(t: TestContext, shape: Geometry, change: (mesh: Mesh) => void) {
  const { world, mesh, compiles } = await drawnMesh(t, shape)
  const before = world.seatOf(mesh)!
  const looks = () => {
    const seat = world.seatOf(mesh)
    return { before: drawsSeat(world, before), after: seat !== before && drawsSeat(world, seat!) }
  }
  const led = await ledFrames(world, () => change(mesh), looks, FRAMES, compiles)
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  return { led, compiles, world }
}

/** The first frame drawing the new look. */
const firstAfter = (led: readonly Frame[]) => led.findIndex(({ look }) => look === 'after')

/** The new look of a change that brings no class to compile: in the image of the next frame, no
 *  frame held. */
function nextFrame(led: readonly Frame[], what: string) {
  assert.equal(firstAfter(led), 1, `${what}: the new look first drawn at frame ${firstAfter(led)}`)
  assert.deepEqual(heldThroughout(led, 1, what), [], `${what}: no frame held`)
}

/** The new look of a change whose class compiles: the look worn before until every compile it
 *  waits on landed — the frame after the last one still compiling: a compile the change asks
 *  between two frames is in flight from the second —, the new one at the frame after, no frame held
 *  but `held` asks. */
function afterCompiles(led: readonly Frame[], what: string, held = false) {
  const first = firstAfter(led),
    landed = led.findLastIndex(({ compiling }) => compiling > 0) + 1
  assert.ok(first > COMPILE_FRAMES, `${what}: drawn before its pipelines compiled, at ${first}`)
  assert.equal(first, landed + 1, `${what}: compiled at frame ${landed}, drawn at ${first}`)
  const frozen = heldThroughout(led, first, what)
  if (!held) assert.deepEqual(frozen, [], `${what}: no frame held`)
}

test('a drawn mesh given another geometry draws it in the image of the next frame, never an image without it: static or dynamic', async (t) => {
  const cases: [string, () => Geometry, () => Geometry][] = [
    ['static to static', () => geometry.box(1, 1, 1), () => geometry.sphere(1, 16, 8)],
    ['dynamic to dynamic', () => sheet(20), () => sheet(24)],
  ]
  for (const [what, from, to] of cases) {
    const { led } = await restyled(t, from(), (mesh) => (mesh.geometry = to()))
    nextFrame(led, what)
  }
  // The first dynamic geometry of a session brings the deformation stage, compiled before it joins.
  const { led } = await restyled(t, geometry.box(1, 1, 1), (mesh) => (mesh.geometry = sheet(24)))
  afterCompiles(led, 'static to dynamic')
})

test('a drawn mesh given another material of its class draws it in the image of the next frame: static or dynamic', async (t) => {
  for (const [what, shape] of [
    ['static', () => geometry.box(1, 1, 1)],
    ['dynamic', () => sheet(20)],
  ] as const) {
    const red = material.meshStandard({ color: 0xff0000 })
    const { led } = await restyled(t, shape(), (mesh) => (mesh.material = red))
    nextFrame(led, what)
  }
})

test('a drawn mesh given a material of a class to compile draws the look it wore until the class compiled, then the new one at the next frame, no frame held', async (t) => {
  const cases: [string, () => Geometry, () => Material][] = [
    [
      'a feature class, static',
      () => geometry.box(1, 1, 1),
      () => material.meshStandard({ side: 'double' }),
    ],
    ['a feature class, dynamic', () => sheet(20), () => material.meshStandard({ side: 'double' })],
    ['a graph, static', () => geometry.box(1, 1, 1), () => graphPaint(3)],
    ['a graph, dynamic', () => sheet(20), () => graphPaint(4)],
  ]
  for (const [what, shape, paint] of cases) {
    const worn = paint()
    const { led } = await restyled(t, shape(), (mesh) => (mesh.material = worn))
    afterCompiles(led, what)
  }
})

test('a drawn mesh whose material is written in place into a class to compile is drawn in every image while it compiles, no frame held: static or dynamic', async (t) => {
  for (const [what, shape] of [
    ['static', () => geometry.box(1, 1, 1)],
    ['dynamic', () => sheet(20)],
  ] as const) {
    const { world, mesh, compiles } = await drawnMesh(t, shape())
    const worn = mesh.material as ReturnType<typeof material.meshStandard>
    // The look of the image shown at rest, which a still frame keeps on the display.
    const atRest = world.inImage(mesh) ? 'after' : 'none'
    // The compiles each frame waits on, read once it ran: what a held frame names.
    const waited: string[][] = []
    const looks = () => {
      waited.push(heldCompiles(world.gpu.device))
      return { before: false, after: world.draws(mesh) }
    }
    // Its cutoff written in place (`repaint.ts`): the masked class, which the session never
    // compiled, compiles while its rows and its record keep the opaque one (`materialHold.ts`).
    const led = await ledFrames(world, () => void (worn.alphaTest = 0.5), looks, FRAMES, compiles)
    assert.deepEqual([world.said.refused, world.said.failed], [[], []], `${what}: nothing refused`)
    assert.ok(
      led.some(({ compiling }) => compiling > 0),
      `${what}: its class compiled meanwhile`,
    )
    assert.equal(led.at(-1)?.compiling, 0, `${what}: every compile landed`)
    const held = heldThroughout(led, 0, what, atRest)
    assert.deepEqual(
      held.map((at) => [at, waited[at]]),
      [],
      `${what}: no frame held`,
    )
  }
})

test("a graph whose cutout or offset the session's rasters lack joins them before its mesh wears it: the look it wore shown until then", async (t) => {
  const cases: [string, Material, typeof maskOf][] = [
    [
      'a cutout',
      graphPaint(5, (g) =>
        g.output('opacityMask', g.channel(g.vectorParameter('cut', [0.6, 0, 0, 0]), 'r')),
      ),
      maskOf,
    ],
    [
      'an offset',
      graphPaint(6, (g) =>
        g.output('worldPositionOffset', g.vectorParameter('lift', [0, 0.1, 0, 0])),
      ),
      wpoOf,
    ],
  ]
  for (const [what, paint, rasterOf] of cases) {
    let worn: Mesh | undefined
    const { led, compiles, world } = await restyled(t, geometry.box(1, 1, 1), (mesh) => {
      mesh.material = paint
      worn = mesh
    })
    // Its modules made again while the frames are held, as a graph the session came to wear.
    afterCompiles(led, what, true)
    const program = programOf(world.seatOf(worn!)!.batch.surface)
    assert.ok(isProgram(program))
    const { suffix } = rasterOf(program)!
    assert.ok(
      compiles.modules.some((code) => code.includes(suffix)),
      `${what}: in the rasters`,
    )
  }
})

test(
  'a frame gap nothing ends — no work settles, no compile asked between frames held — fails, naming what it waits on, rather than hang the run',
  // A ceiling dropped fails here, not at the run's outer bound.
  { timeout: 10_000 },
  async (t) => {
    const compiles = compilingDevice(t, { gpu: { device: fakeDevice().device } } as never)
    await assert.rejects(
      compiles.gap(new Promise<void>(() => undefined), 50),
      /a frame gap ends never/,
    )
  },
)
