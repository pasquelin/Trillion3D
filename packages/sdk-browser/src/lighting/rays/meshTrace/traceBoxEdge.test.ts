// A RAY A MIRROR REFLECTS UNDER A FLOATING BLOCK, toward the block's bottom face, which the eye above never sees: the meshes'
// fields march (`msdfTraceMesh`, `traceWgsl.ts`, the shipped text run by `shaderRun`) over the field the build gives that block —
// its grid and its bytes as the build makes them (`gridOf`, `quantise`: one brick, voxels of 10 cm whose planes hold the block's
// faces, a byte over the band), read through the trilinear filter as the brick atlas is. The pose is the chart
// `mirror-reflection`'s (`bench/kit/charts/reflection.ts`): a block of 50 cm whose centre floats 60 cm up, a metal floor whose top
// is 2 cm up, the eye at (0.5, 1.6, 5.5) m, to the block's +x side. The block is met on its own faces, at its edges and corners
// too, as its triangles are; the expansion reaches past neither the mesh's box nor a surface the ray leaves.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { UNIQUE_BRICK } from '../../distanceField/layout.ts'
import { meshTraceWgsl } from './traceWgsl.ts'
import { gridOf, quantise } from '../../../../../sdk-core/src/lighting/distanceFieldGrid.ts'
import { DISTANCE_FIELD_RULES } from '../../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import { GLOBAL_DISTANCE_FIELD_RULES } from '../../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'

type Vec3 = [number, number, number]

/** The chart's pose, centimetres: the eye, the floor's top, the block's centre and half side. */
const EYE: Vec3 = [50, 160, 550]
const FLOOR_TOP = 2
const CENTRE: Vec3 = [0, 60, 0]
const HALF = 25
/** The farthest a ray traces the meshes (`meshDistanceFieldTraceDistance`), and how far short of the face the screen hands the ray
 *  over: where the eye's line through the ray passes under the block's front edge, the block's front face hiding the rest of it. */
const REACH = 180
const HANDED_SHORT = 20

/** The block's finest mip as the build cuts it, a voxel's side and the samples along each axis (a brick's own voxels and the one it
 *  shares with the next). */
const finest = gridOf(
  [-HALF, -HALF, -HALF],
  [HALF, HALF, HALF],
  resolveSettings(DISTANCE_FIELD_RULES, {}),
  false,
).mips[0]!
const voxel = finest.brickSize.map((side) => side / UNIQUE_BRICK)
const samples = finest.bricks.map((bricks) => bricks * UNIQUE_BRICK + 1)

/** The signed distance to the block of a point about its centre, centimetres. */
function blockDistance(p: readonly number[]) {
  const q = p.map((c) => Math.abs(c) - HALF)
  return Math.hypot(...q.map((c) => Math.max(c, 0))) + Math.min(maxOf(q), 0)
}

/** The distance the field stores at a sample `cm` centimetres off the surface, in the volume's units: its byte over the band, read back. */
const stored = (cm: number) => (quantise(finest, cm) / 255) * 2 * finest.band - finest.band

/** The block's field at the volume point `p` (about its centre): the eight samples round it, each as stored, filtered trilinearly. */
function blockField(p: readonly number[]) {
  const cell = p.map((v, k) => {
    const g = Math.min(
      Math.max((v / finest.toVolume - finest.low[k]!) / voxel[k]!, 0),
      samples[k]! - 1,
    )
    const at = Math.min(Math.floor(g), samples[k]! - 2)
    return { at, share: g - at }
  })
  let sum = 0
  for (let corner = 0; corner < 8; corner++) {
    let weight = 1
    const point = cell.map(({ at, share }, k) => {
      const up = (corner >> k) & 1
      weight *= up ? share : 1 - share
      return finest.low[k]! + (at + up) * voxel[k]!
    })
    if (weight > 0) sum += weight * stored(blockDistance(point))
  }
  return sum
}

/** The block's record as `writeObjectRecord` writes it: its box the volume's extent, its surface bias the setting's share of a voxel. */
const EXTENT = [1, 1, 1].map(() => HALF * finest.toVolume)
const SHARE = resolveSettings(GLOBAL_DISTANCE_FIELD_RULES, {}).meshDistanceFieldSurfaceBiasExpand
const block = {
  extent: EXTENT,
  surfaceBias: SHARE * Math.hypot(...EXTENT.map((e, k) => e / (finest.bricks[k]! * UNIQUE_BRICK))),
  mostlyTwoSided: false,
  asset: 0,
  volumeScale: 1 / finest.toVolume,
  toWorldScale: EXTENT.map(() => 1 / finest.toVolume),
  instance: 0,
}

type Hit = { distance: number; object: number }

/** The march of a cell that lists the one mesh `mesh`, whose field is `field` about `centre` (`toVolume` a centimetre, `band` its
 *  stored band), run on the shipped text. */
function tracer(
  mesh: object,
  field: (p: number[]) => number,
  centre: readonly number[],
  toVolume: number,
  band: number,
) {
  return shaderRun<{ msdfTraceCell: (ray: object, cell: number) => Hit }>(
    meshTraceWgsl(0, 0),
    ['msdfTraceCell'],
    {
      msdf: { trace: [0.6, 32, 0.1, 0], limits: [8, 1, 0, 0] },
      msdfGrid: [1, 0, 0],
      loadDfObjectData: () => mesh,
      dfWorldToVolume: (_: unknown, world: { hi: number[]; lo: number[] }) =>
        world.hi.map((x, k) => (x + world.lo[k]! - centre[k]!) * toVolume),
      dfAssetMip: () => ({
        numMips: 1,
        scaleBias: [2 * band, -band],
        toIndirectionScale: [1, 1, 1],
      }),
      sampleSparseMeshSdf: field,
    },
  )
}
const blockTrace = tracer(block, blockField, CENTRE, finest.toVolume, finest.band)

/** The ray the floor's mirror casts toward the point `target`, as the meshes' fields stage marches it: from the mirror point the eye
 *  sees the target's image at, its range begun where the screen handed it over; and how far the target lies along it. */
function mirrorRay(target: Vec3) {
  const image = [target[0], 2 * FLOOR_TOP - target[1], target[2]]
  const s = (EYE[1] - FLOOR_TOP) / (EYE[1] - image[1]!)
  const start = EYE.map((e, k) => e + s * (image[k]! - e))
  const toward = target.map((t, k) => t - start[k]!)
  const length = Math.hypot(...toward)
  const dir = toward.map((c) => c / length)
  const ray = { start, dir, minTrace: length - HANDED_SHORT, maxTrace: REACH }
  return {
    ray: { ...ray, expandByTime: false, initialMax: 0, dithered: false, ditherCoord: [0, 0] },
    length,
  }
}

/** A point of the block's bottom face `inset` centimetres in from its far edge and, where given, `side` in from its −x side, which
 *  the eye does not see; on the middle of the face across otherwise. */
const bottom = (inset: number, side?: number): Vec3 => [
  side === undefined ? 0 : -HALF + side,
  CENTRE[1] - HALF,
  -HALF + inset,
]

test('a ray under the block meets its bottom face where the triangles do, near the far edge as in the middle', () => {
  for (const inset of [1.5, 3, 12]) {
    const { ray, length } = mirrorRay(bottom(inset))
    const hit = blockTrace.msdfTraceCell(ray, 0)
    assert.ok(
      Math.abs(hit.distance - length) < 0.1,
      `${inset} cm in from the far edge: met at ${hit.distance} cm, the face at ${length.toFixed(2)} cm`,
    )
  }
})

test('a ray under the block meets its far corner on the side the eye does not see', () => {
  const { ray, length } = mirrorRay(bottom(1.5, 1.5))
  const hit = blockTrace.msdfTraceCell(ray, 0)
  assert.ok(
    Math.abs(hit.distance - length) < 0.1,
    `met at ${hit.distance} cm, the face at ${length.toFixed(2)} cm`,
  )
})

test('the expansion reaches no farther than the block: a ray passing 1 cm under its far edge meets nothing of it', () => {
  const { ray } = mirrorRay(bottom(-1))
  assert.equal(blockTrace.msdfTraceCell(ray, 0).distance, REACH)
})

test("a ray leaving a mesh's surface, its range begun within the mesh's box, meets no surface of that mesh", () => {
  // A sphere of radius 0.5 in a volume of half side 1, a hundred centimetres a unit (`traceWgsl.test.ts`'s), left along its normal.
  const sphere = {
    ...block,
    extent: [1, 1, 1],
    surfaceBias: 0.01,
    volumeScale: 100,
    toWorldScale: [100, 100, 100],
  }
  const trace = tracer(sphere, (p) => Math.hypot(...p) - 0.5, [0, 0, 0], 0.01, 1)
  const ray = { start: [50, 0, 0], dir: [1, 0, 0], minTrace: 0, maxTrace: 600 }
  const left = { ...ray, expandByTime: false, initialMax: 0, dithered: false, ditherCoord: [0, 0] }
  assert.equal(trace.msdfTraceCell(left, 0).distance, 600)
})
