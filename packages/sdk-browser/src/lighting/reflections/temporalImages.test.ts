// The images a reflection's history holds at most (`temporalMostImages`, through `temporalPixel`, run in JavaScript by `shaderRun`), its
// histories read as the shipped text reads them (`temporalHistory`, no stand-in): a near mirror's history read at rest from a hit whose
// motion is known, a still view's one texel, holds the setting's images; one read in motion, from its surface, from a hit whose motion is
// not known, and a true mirror's, the short law, two lerped up to the setting's by the roughness over the mirror's; a block of pixels a
// ray and a rough lobe, the setting's; at rest, where the clamp leaves it in place, any settles and grows past them
// (`temporalSettled.test.ts`). A hit's history is read where it holds this mirror alone, and is never weighed against a surface's history
// that holds none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-5, `${what}: ${a} against ${b}`)
/** The last image's drawn size, and the depth of the mirror, the plane z = 0 facing +z, in the last view. */
const SIZE = [64, 32]
const MIRROR = 10
/** The last view, orthographic and oblique: a world point (x, y, z) at device (x / 4 + z / 160 + bx, y / 4 + by), its depth 10 − z, so
 *  that the pixel's point, the origin, stands at the centre of texel (20, 10) — or half a texel right of it where the view `moved` —, and
 *  its hit's image 20 m behind the mirror four pixels left of it, at texel (16, 10): the camera turned since the last image, its image
 *  moved four pixels against its mirror's. The rays of that view lean along (−1/40, 0, 1). `straight`, the last view looked along −z as
 *  this one: no parallax, the image read where its mirror is. */
function lastView(moved: boolean, straight = false) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [
    0.25,
    0,
    0,
    0,
    0,
    0.25,
    0,
    0,
    straight ? 0 : 1 / 160,
    0,
    -1,
    0,
    bx,
    1 - 10.5 / 16,
    MIRROR,
    1,
  ]
  return {
    radianceViewProj: new Mat(m),
    radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), m)]),
  }
}

/** A history texel as the stand-ins tell it: its light (in red), whether it holds, its moment, its count, its depth. */
type Texel = [number, number, number, number, number]

/** How a test runs the pixel: whether the view `moved` half a texel since the last image, its hit's motion (`temporalHitMotion`:
 *  `known`, the image's `shift`; known and none by default), the texels whose history is missing (`missing`) or an occluder's
 *  (`occluded`, at half the mirror's depth), and the texels each read loaded (`loads`). */
interface Run {
  moved?: boolean
  straight?: boolean
  /** The bias toward a mirror the lobe is traced with (`reflectionSmoothBias`, none by default: the roughness traced the material's). */
  bias?: number
  known?: boolean
  shift?: number[]
  missing?: (x: number) => boolean
  occluded?: (x: number) => boolean
  /** The occluder's depth as a share of the mirror's (a half by default). */
  nearer?: number
  loads?: number[][]
  /** Whether the image is still (`ReflectionView.temporal.w`), and the neighbours whose point or lobe the pixel read (`reads`). */
  still?: boolean
  reads?: number[][]
  /** The cosine of the lobe's normal with the eye's direction (one by default: the mirror seen square on), and the angle, in
   *  degrees, its neighbours' lobes turn by a pixel away, convex (none by default: flat). */
  facing?: number
  turn?: number
  /** The most of the 3 × 3 resolved round the pixel, in red (the box's own bound, 0.6, by default). */
  high?: number
  /** The device depth the mirror moved by itself since the last image (`temporalOwnDepth`, none by default). */
  ownDepth?: number
}
const unit = (a: number[]) => a.map((v) => v / Math.hypot(...a))

/** The images a pixel of roughness `rough` counts, traced at full resolution, its point the origin seen along +z on the mirror, its hit
 *  20 m on, the setting twelve images: the texels left of x = 18 hold its hit's history, `hit` (in red), the others its surface's,
 *  `surface`, each of eleven images at the mirror's depth; the neighbourhood centred on 0.5 with an extent of 0.1. */
function stored(rough: number, hit: number, surface: number, run: Run = {}) {
  const { moved = false, known = true, shift = [0, 0, 0], loads = [] } = run
  const { missing = () => false, occluded = () => false, straight = false, bias = 0 } = run
  const {
    nearer = 0.5,
    still = false,
    reads = [],
    facing = 1,
    turn = 0,
    high = 0.6,
    ownDepth = 0,
  } = run
  const HISTORY = {}
  const texel = ([x]: number[]): Texel => [
    x! <= 18 ? hit : surface,
    missing(x!) ? 0 : 1,
    0,
    11,
    occluded(x!) ? MIRROR * nearer : MIRROR,
  ]
  const N = [Math.sqrt(1 - facing * facing), 0, facing]
  const bent = Math.tan((turn * Math.PI) / 180)
  const neighbour = (at: number[]) =>
    at[0] !== 20 || at[1] !== 10 ? reads.push([at[0]!, at[1]!]) : 0
  return temporalPixelOf(rough, {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, still ? 1 : 0],
      denoise: [12, 1, 0.03, 10],
      radiance: [...SIZE, 0, 0],
      jitter: [0, 0, 0, 0],
      slab: [0.01, 0, 1, 0],
      lobe: [0, 0, 0, bias],
      viewProj: IDENTITY,
      ...lastView(moved, straight),
    },
    historyIn: HISTORY,
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0], viewport: [...SIZE, 0, 0] },
    // The mirror, the plane z = 0, a pixel 10 cm across, its point at (20, 10) the origin; its lobe's normal `N` there, turning by
    // `turn` a pixel away.
    surfacePointAt: (_: number, at: number[]) => (
      neighbour(at),
      [(at[0]! - 20) / 10, (at[1]! - 10) / 10, 0]
    ),
    surfaceTopRawAt: (at: number[]) => (
      neighbour(at),
      [...unit([N[0]! + (at[0]! - 20) * bent, N[1]! + (at[1]! - 10) * bent, N[2]!]), rough]
    ),
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => ownDepth,
    temporalIn: {},
    textureLoad: (texture: object, at: number[]) =>
      texture === HISTORY ? (loads.push([at[0]!, at[1]!]), texel(at)) : [0, 0, 0, 0],
    historyValid: (t: Texel) => t[1] > 0,
    texelRadiance: (t: Texel) => [t[0], 0, 0],
    historyMoment: (t: Texel) => t[2],
    historyCount: (t: Texel) => t[3],
    historyDepth: (t: Texel) => t[4],
    reflectionDenoised: (c: number[]) => c,
    freshHit: () => 20,
    temporalHitMotion: () => ({ known, shift, moves: false }),
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
    // The 3 × 3's least and most the box's own bounds, so that a mirror's box is a rough lobe's, unless `high` says.
    temporalWindow: () => ({
      centre: [0.5, 0, 0],
      extent: [0.1, 0.1, 0.1],
      low: [0.4, -0.1, -0.1],
      high: [high, 0.1, 0.1],
    }),
  })
}
const counted = (rough: number, hit: number, surface: number, run: Run = {}) =>
  stored(rough, hit, surface, run).count

test('a near mirror’s hit’s history read at rest holds the setting’s images; in motion, from its surface, and a true mirror’s in motion, the short law', () => {
  // Roughness 0.02 and 0.01, the hit's history at the neighbourhood's centre, a still view's one texel: the setting's twelve, its
  // eleven images and this one.
  assert.equal(counted(0.02, 0.5, 0.9), 12)
  assert.equal(counted(0.01, 0.5, 0.9), 12)
  // In motion, every history read between texels: the short law, 2 + 10 · 0.02 / 0.05 = 6, and 4 at 0.01.
  near(counted(0.02, 0.5, 0.9, { moved: true }), 6, 'in motion')
  near(counted(0.01, 0.5, 0.9, { moved: true }), 4, 'in motion, roughness 0.01')
  for (const moved of [false, true]) {
    // The surface's history at the centre: 0.8 of it and a fifth of the hit's, 0.58, held to 0.52 by the extent, trusted at
    // 0.75 · (1 − 0.06 / 0.1) + 0.25 = 0.55: 11 · 0.55 + 1 = 7.05 images, held to 6.
    near(counted(0.02, 0.9, 0.5, { moved }), 6, 'read from its surface')
  }
  // A true mirror: two in motion, though its hit's history matches; at rest, the clamp leaving it in place, settled: its eleven and this
  // one, on toward 96 (temporalSettled.test.ts).
  assert.equal(counted(0, 0.5, 0.9, { moved: true }), 2)
  assert.equal(counted(0, 0.5, 0.9), 12)
  // Roughness 0.05, the mirror's: the short law is the setting's. The roughness as a device holds it, the f32 nearest 0.05, which the
  // shader's constant is (a double's 0.05 lies under it and reads a hair short of the mirror's roughness: 11.99999986).
  assert.equal(counted(Math.fround(0.05), 0.5, 0.9, { moved: true, known: false }), 12)
})

test('a near mirror’s hit whose motion is not known — off the screen, behind something, on a moving mirror — keeps the short law in motion, settles at rest where the clamp leaves it in place, read where a still hit’s image would stand', () => {
  for (const moved of [false, true]) {
    const loads: number[][] = []
    // In motion the short law; at rest, settled: its eleven images and this one, on past the short law.
    near(counted(0.02, 0.5, 0.9, { moved, known: false, loads }), moved ? 6 : 12, 'the law')
    // Its hit read first, where its image stands: texel 16 alone at rest (a still view's texel, yet not known), its four in motion.
    assert.deepEqual(loads[0], [16, 10])
    assert.equal(loads.length, moved ? 8 : 2, `${loads}`)
  }
  // At rest, a history the clamp moves is no settled one: the hit's 0.9 held to 0.6, trusted at a quarter, 11 · 0.25 + 1 = 3.75, under
  // the short law's 6.
  near(counted(0.02, 0.9, 0.9, { known: false }), 3.75, 'clamped')
})

test('a near mirror’s hit followed on the screen is read where its image stood: its image less the shift its motion mirrored gives', () => {
  const loads: number[][] = []
  // Half a metre: four pixels further left, texel 12.
  assert.equal(counted(0.02, 0.5, 0.9, { shift: [0.5, 0, 0], loads }), 12)
  assert.deepEqual(loads[0], [12, 10])
})

test('the law reads the roughness the lobe is traced with, biased toward a mirror: the material’s 0.02 at a bias of 0.1 holds 2.416 images in motion, not the 6 of its own', () => {
  // 0.02 drawn toward a mirror as the rays are: 0.02 · 0.2² · (3 − 0.4) = 0.00208, its short law 2 + 10 · 0.00208 / 0.05. The last
  // filter's young law reads the same (bilateralYoung.test.ts).
  const traced = 0.02 * 0.2 ** 2 * (3 - 2 * 0.2)
  near(counted(0.02, 0.5, 0.9, { moved: true, bias: 0.1 }), 2 + (10 * traced) / 0.05, 'in motion')
  // At rest, the hit known and read at its one texel: the setting's, as without the bias.
  assert.equal(counted(0.02, 0.5, 0.9, { bias: 0.1 }), 12)
  // Past the bias the roughness is the material's: 0.2, the setting's twelve.
  assert.equal(counted(0.2, 0.5, 0.9, { moved: true, bias: 0.1 }), 12)
})

test('a history is read at rest from one texel, in motion from four, whatever the roughness: no read loads more', () => {
  const read = (rough: number, moved: boolean) => {
    const loads: number[][] = []
    counted(rough, 0.5, 0.9, { moved, loads })
    return loads.length
  }
  for (const rough of [0, 0.02, 0.05, 0.06, 0.2]) {
    assert.equal(read(rough, false), 2, `${rough} at rest`)
    assert.equal(read(rough, true), 8, `${rough} in motion`)
  }
})

test('a hit’s history is read where it holds this mirror: an uncovered pixel whose hit’s texels an occluder held keeps no history; with none of its surface’s, the hit’s is its own, never weighed against that one’s black', () => {
  // The surface's texels hold none (uncovered), the hit's an occluder's of eleven images: no history at all, at rest or in motion.
  for (const moved of [false, true]) {
    const uncovered = { moved, missing: (x: number) => x > 18, occluded: (x: number) => x <= 18 }
    const pixel = stored(0.02, 0.5, 0.9, uncovered)
    assert.equal(pixel.count, 0)
    near(pixel.light[0]!, 0.5, 'the resolved light')
  }
  // The surface's texels hold none, the hit's this mirror's at 1.2: farther from the centre than black, yet the hit's alone — held to
  // 0.6, trusted at 0.25: 11 · 0.25 + 1 = 3.75 images, where it took 0.8 of the black's and counted one.
  const alone = stored(0.02, 1.2, 0.9, { missing: (x) => x > 18 })
  near(alone.count, 3.75, 'the hit’s alone')
  near(alone.light[0]!, 0.6 + (0.5 - 0.6) / 3.75, 'its light')
})

test('a block of pixels a ray and a lobe past the mirror’s roughness hold the setting’s images, whichever history they carry', () => {
  const most = (rough: number, still: boolean, block: number[]) =>
    shaderRun<{ temporalMostImages: (rough: number, still: boolean) => number }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalMostImages'],
      { reflectionView: { denoise: [12, 1, 0.03, 10] }, reflectionBlock: () => block },
    ).temporalMostImages(rough, still)
  for (const still of [false, true]) {
    assert.equal(most(0, still, [2, 2]), 12, 'a block of 2 × 2 pixels')
    assert.equal(most(0.02, still, [2, 1]), 12, 'the checkerboard')
    assert.equal(most(0.4, still, [1, 1]), 12, 'a rough lobe')
  }
})

test('a still image reads no neighbour of a mirror: its curvature and its plane are read in motion alone, the four neighbours once each', () => {
  for (const still of [true, false]) {
    const reads: number[][] = []
    counted(0.02, 0.5, 0.9, { still, reads })
    // In motion, each neighbour's point and lobe: (19, 10), (21, 10), (20, 9) and (20, 11), twice.
    assert.equal(reads.length, still ? 0 : 8, `${still}: ${reads}`)
  }
  // A lobe past a mirror's roughness reads none, still or not.
  const reads: number[][] = []
  counted(0.2, 0.5, 0.9, { reads })
  assert.equal(reads.length, 0)
})

test('a grazing mirror whose point and image the last eye saw along one line — a still eye, cars driving elsewhere — reads no neighbour and keeps its law, where its neighbours’ normals turning by a tenth of a degree held it to one image', () => {
  // The lobe at a cosine of 0.1 with the eye, its neighbours' turning a tenth of a degree a pixel, concave: a power of −0.7 along y,
  // −7 at its tangential end, past −1, where the image's w turns — its place anywhere had the eye moved.
  const grazing = { facing: 0.1, turn: -0.1 }
  for (const still of [false, true]) {
    // The last view looked along −z as this one: the mirror's point and its image at one place, texel (20, 10), whatever the power.
    const reads: number[][] = []
    assert.equal(counted(0.02, 0.5, 0.5, { ...grazing, straight: true, still, reads }), 12)
    assert.equal(reads.length, 0, `${still}: ${reads}`)
  }
  // The camera turned since the last image, the image four pixels off its mirror's point: the power measured, its place anywhere, one
  // image, at rest as in motion, as before.
  const reads: number[][] = []
  assert.equal(counted(0.02, 0.5, 0.5, { ...grazing, reads }), 1)
  assert.equal(reads.length, 8)
  assert.equal(counted(0.02, 0.5, 0.5, { ...grazing, moved: true }), 1)
})

test('a curved mirror seen aslant holds, whichever history it carries, no more images than its hit’s read can hold; seen square on, the short law', () => {
  // Its lobe 60° off the eye, its neighbours' turning 2° a pixel; the image moved four pixels against it (the camera turned).
  const aslant = { moved: true, facing: 0.5, turn: 2 }
  const hitChosen = counted(0.02, 0.5, 0.5, aslant)
  assert.ok(hitChosen > 1 && hitChosen < 5, `${hitChosen}`)
  // The hit's texels hold none, the surface's history alone is carried: the same bound.
  near(counted(0.02, 0.5, 0.5, { ...aslant, missing: (x) => x <= 20 }), hitChosen, 'the surface’s')
  // Square on, the incidence leaves the curved image's place known: the short law, six.
  near(counted(0.02, 0.5, 0.5, { moved: true, turn: 2 }), 6, 'square on')
})

test('a mirror’s hit’s texels are held to its plane within the threshold itself: an occluder a fifth nearer is refused, though the lobe lies at a grazing angle; a rough lobe’s, widened, keeps it', () => {
  // The hit's texels an occluder's at 0.8 of the mirror's depth, the lobe's normal at a cosine of 0.1 with the eye: refused, the
  // surface's history alone, 0.9 held to 0.6 and trusted at a quarter: 0.6 + (0.5 − 0.6) / 3.75.
  const sill = { facing: 0.1, nearer: 0.8, occluded: (x: number) => x <= 18 }
  near(stored(0.02, 0.5, 0.9, sill).light[0]!, 0.6 - 0.1 / 3.75, 'the mirror refuses it')
  // A lobe of 0.2 widens the threshold by one over the cosine, 30 %: the occluder's texel kept, at the centre, 0.5.
  near(stored(0.2, 0.5, 0.9, sill).light[0]!, 0.5, 'a rough lobe keeps it')
})

test('a mirror’s history is held within the least and the most of the 3 × 3 round it: a still highlight keeps its light, never past the brightest ray; a rough lobe’s within the mean ± the extent, as before', () => {
  // A true mirror, its hit's history 1.5 (the surface's farther, 2.5) where a ray of the 3 × 3 brings 2: kept whole, two images in
  // motion — the mean of 1.5 and 0.5 —, its eleven and this one at rest, settled.
  near(stored(0, 1.5, 2.5, { high: 2, moved: true }).light[0]!, 1, 'a highlight kept')
  near(stored(0, 1.5, 2.5, { high: 2 }).light[0]!, 1.5 - 1 / 12, 'a highlight kept, settled')
  // A history of 2.5 held to the 3 × 3's most, 2, trusted at a quarter: never past the brightest ray.
  assert.ok(stored(0, 2.5, 3, { high: 2 }).light[0]! <= 2)
  // A lobe of 0.05: the mean ± the extent, 0.6, as before: 0.6 + (0.5 − 0.6) / 3.75.
  near(stored(0.05, 1.5, 2.5, { high: 2 }).light[0]!, 0.6 - 0.1 / 3.75, 'a rough lobe')
})

test('a mirror that moved by itself in depth holds its hit’s texels to its plane where the last image held it: its own step moves what is expected', () => {
  // The mirror a unit of depth nearer since the last image, every texel holding it at 9: the hit's kept, at the centre, 0.5.
  near(
    stored(0.02, 0.5, 0.9, { ownDepth: 1, nearer: 0.9, occluded: () => true }).light[0]!,
    0.5,
    'its step',
  )
})
