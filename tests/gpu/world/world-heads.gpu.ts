// A world whose HLOD actors come with their cells (version 41, `world-roots.table` an index), against
// the same world whose records are all read at the open (version 40), and against itself: a floor of
// touching glass tiles seen from above, one tile thick everywhere. Where an actor lacks, the ground
// under it shows; where an actor and what it stands for are both drawn, the floor is twice as dense:
// one reading, a pixel's distance from the floor's colour, tells both, in every image of a crossing.
//
//   node bench/dawn/proofs.ts tests/gpu/world/world-heads.gpu.ts
//
// The comparison of the versions takes a compiler that writes version 40, built from a commit before
// this format: `TRILLION3D_COMPILER_V40=<that checkout>/packages/asset-compiler-rust/target/release/
// trillion3d-compiler`. Without it that test alone is skipped, and says so.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CameraPose } from '../../../packages/sdk-core/src/contracts/base.ts'
import type { HlodOptions } from '../../../packages/sdk-core/src/contracts/hlodOptions.ts'
import type { MeasuredWorld } from '../../../packages/sdk-browser/src/session/explorer.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { FIXED_EXPOSURE } from '../frame/facingWorld.ts'
import { assertApart } from './appendCases.ts'
import { apartOfImages, type Image } from './appendProof.ts'
import { generatedModel, quad, shapeSource } from './generatedShapes.ts'
import { settle } from './proofWorld.ts'

const [WIDTH, HEIGHT] = [320, 240]
/** The compiler that writes version 40 (see the head of this file). */
const OLD_COMPILER = process.env.TRILLION3D_COMPILER_V40

/** Merged actors of 16 m cells within 48 m, those of 64 m cells past them, to the floor's end. */
const HLOD: HlodOptions = {
  layers: [
    {
      ...{ name: 'near', builder: 'merge', parent: 'far', cellSize: 16, loadingRange: 48 },
      ...{ lodSelection: 'lowest', mergeMaterials: false },
    },
    {
      ...{ name: 'far', builder: 'merge', cellSize: 64, loadingRange: 400 },
      ...{ lodSelection: 'lowest', mergeMaterials: false },
    },
  ],
  default: 'near',
}

/** A floor of 192 m by 192 m, tiles of 2 m that touch, half their light passing through, compiled by
 *  the program `compiler` names, this checkout's own without. */
function glassFloor(name: string, compiler?: string) {
  const own = process.env.TRILLION3D_COMPILER_BIN
  if (compiler) process.env.TRILLION3D_COMPILER_BIN = compiler
  const side = 96
  const nodes = Array.from({ length: side * side }, (_, i) => ({
    mesh: 0,
    translation: [2 * (i % side) - side + 1, 0, 2 * Math.floor(i / side) - side + 1],
  }))
  const tile = quad(
    [
      [-1, 0, 1],
      [1, 0, 1],
      [1, 0, -1],
      [-1, 0, -1],
    ],
    [0, 1, 0],
  )
  const surface = { alphaMode: 'BLEND' }
  try {
    return generatedModel(
      `world-heads-${name}`,
      (source) =>
        shapeSource(source, tile, [0.85, 0.85, 0.85, 0.5], {
          ...{ nodes, scene: nodes.map((_, i) => i), surface },
        }),
      {
        simplification: 'qem-endpoints',
        hlod: HLOD,
        partitionGrid: { cellSize: 16, loadingRange: 16 },
      },
    )
  } finally {
    if (compiler && own === undefined) delete process.env.TRILLION3D_COMPILER_BIN
    else if (compiler) process.env.TRILLION3D_COMPILER_BIN = own
  }
}

/** Straight above the floor at `x`, high enough for both layers and the tiles to show at once; the
 *  floor's end never does. */
const above = (x: number): CameraPose => ({
  ...{ position: [x, 60, 0.01], target: [x, 0, 0] },
  ...{ fov: 55, near: 0.1, far: 2000 },
})
const STOPS = [-48, 0, 48]

async function withFloor<T>(manifestUrl: string, read: (world: MeasuredWorld) => Promise<T>) {
  const { openMeasuredWorld } = await measurementSdk()
  const canvas = proofCanvas('world-heads')
  const world = await openMeasuredWorld(canvas, {
    ...{ manifestUrl, scope: 'full', interactive: false },
    ...{ width: WIDTH, height: HEIGHT, pixelRatio: 1, pixelError: 0 },
    ...{ temporalAntialiasing: false, freezeTemporalSequences: true },
    // An eye that adapts rests a step short of its light, on the side it came from.
    ...FIXED_EXPOSURE,
  })
  try {
    world.addLight(SUN)
    world.setPose(above(STOPS[0]))
    return await read(world)
  } finally {
    world.dispose()
    canvas.remove()
  }
}

const imageOf = async (world: MeasuredWorld): Promise<Image> => ({
  ...{ body: Buffer.from(new Uint8Array(await world.capture())), w: WIDTH, h: HEIGHT },
})

/** The images at each stop, settled, and what the first image had read. */
const stops = (manifestUrl: string) =>
  withFloor(manifestUrl, async (world) => {
    let first = world.render(above(STOPS[0]))
    for (let k = 0; !first && k < 600; k++) {
      await animationFrame()
      first = world.render(above(STOPS[0]))
    }
    const read = { records: first?.worldGraphReadBytes ?? 0, pages: first?.pageBytesRead ?? 0 }
    const images: Image[] = []
    for (const x of STOPS) {
      world.setPose(above(x))
      await world.awaitPages()
      assert.ok(await settle(world, above(x)), `the view at ${x} held`)
      images.push(await imageOf(world))
    }
    return { read, images }
  })

/** The colour most of an image's pixels have, and how many of them lie past a quarter of its light
 *  from it: a floor not drawn there, or drawn twice. */
function floorOf({ body }: Image, colour?: readonly number[]) {
  const channel = (at: number) => {
    const values = Array.from({ length: body.length / 4 }, (_, p) => body[4 * p + at])
    return values.sort((a, b) => a - b)[values.length >> 1]
  }
  const own = colour ?? [channel(0), channel(1), channel(2)],
    most = maxOf(own) / 4
  let wrong = 0
  for (let p = 0; p < body.length; p += 4)
    wrong += Number(own.some((value, at) => Math.abs(body[p + at] - value) > most))
  return { colour: own, wrong }
}

/** The floor crossed there and back, faster than its cells land: every image but the settled first
 *  read, then the last stop settled. */
const crossing = (manifestUrl: string) =>
  withFloor(manifestUrl, async (world) => {
    await world.awaitPages()
    assert.ok(await settle(world, above(STOPS[0])), 'the first view held')
    const { colour, wrong: still } = floorOf(await imageOf(world))
    const wrong: number[] = [],
      records: number[] = []
    for (let step = 1; step <= 160; step++) {
      const x = -48 + 96 * (1 - Math.abs(1 - step / 80))
      await animationFrame()
      const metrics = world.render(above(x))
      records.push(metrics?.worldGraphBytes ?? 0)
      wrong.push(floorOf(await imageOf(world), colour).wrong)
    }
    await world.awaitPages()
    assert.ok(await settle(world, above(STOPS[0])), 'the last view held')
    return { colour, still, wrong, records, back: await imageOf(world) }
  })

test('a crossing of a world whose actors come with their cells shows no hole and draws none twice', async () => {
  const errors: string[] = [],
    floor = glassFloor('own')
  const crossed = await runOnDawn(crossing, floor, errors),
    fresh = await runOnDawn(stops, floor, errors)
  assert.deepEqual(errors, [], 'no page error')
  const { colour, still, wrong, records } = crossed
  const most = maxOf(wrong)
  console.log(JSON.stringify({ colour, still, most, records: [minOf(records), maxOf(records)] }))
  assert.ok(maxOf(colour) > 40, 'the floor is lit: its lack and its double both read')
  assert.equal(still, 0, 'the settled floor is one tile thick everywhere')
  assert.equal(
    most,
    0,
    `image ${wrong.indexOf(most)} of the crossing lacks a part or draws it twice`,
  )
  assert.ok(new Set(records).size > 1, 'records came and went on the way')
  assertApart(apartOfImages(crossed.back, fresh.images[0]))
})

test('its images are those of the world read whole, and its first waits for fewer bytes', async (t) => {
  if (!OLD_COMPILER) return t.skip('TRILLION3D_COMPILER_V40 names no compiler of version 40')
  const errors: string[] = []
  const whole = await runOnDawn(stops, glassFloor('v40', OLD_COMPILER), errors),
    late = await runOnDawn(stops, glassFloor('own'), errors)
  assert.deepEqual(errors, [], 'no page error')
  console.log(JSON.stringify({ whole: whole.read, late: late.read }))
  for (const [k, image] of late.images.entries()) assertApart(apartOfImages(image, whole.images[k]))
  assert.ok(late.read.records > 0 && late.read.records < whole.read.records, 'fewer records')
  assert.ok(late.read.pages <= whole.read.pages, 'no more pages')
})
