// THE FURNACE of a view probe (#1598): a radiance of 1 from every direction above the surface a probe stands for, and below it
// whatever a ray into that surface brings back (the meshes' fields meet it at once and read its own light, `below`): every pixel's
// irradiance is π whatever lies below. Run on the shipped WGSL of the rays' probabilities (`spRayPdf`, the horizon cut `spPdfWanted`,
// the lobes `spCosine` and the ball `spPdfBallWords` the screen data writes), of the ray directions (`equalAreaDecode`), of the
// composite's landing (`octWrapBorder`, and the horizon `spFillHorizon`, `spLanding`: a ray of a texel the horizon cuts, or bound
// for one, lands in its own), of the projection's basis (`spTexelBasis`: a texel the horizon cuts projected by its part above it) and
// of the irradiance (`spIrradianceAt`); the sort, the merges (`spRefine`: the lowest by threes, each refining the most probable into
// four), the composite's sum (each ray's light times its share of the sphere, landing in the four texels round its point by their
// bilinear odds: the expectation of its noise) and the projection's (four pi over the texels) are written here as the shipped code does
// them, over 64 images of the rays' jitter. The light's share of the probabilities is left out (`lit` false): it only scales
// probabilities the lobes hold over the minimum.
// Read at the texels' centres, a flat probe along the octahedron's axis read 0.937 under either law: sixteen texels straddle its
// horizon corner to corner, their centres on it, and the light of their halves above was read at z = 0 (none of the cosine's) and at
// 3z² − 1 = −1; the landing spread the light of the grazing directions into them and under them. The law with every direction asked
// (502e82bcd7's) traces a fifth of a flat probe's rays below its plane (the lobes' spill over the 0.005 minimum): what lies below then
// leaks into the texels the horizon cuts.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { VIEW_PROBE_CONSTANTS } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../../materials/texture/shaderRunBuiltins.fixture.ts'
import { compositeShader } from './compositeWgsl.ts'
import { convertShader } from './gatherWgsl.ts'
import { raysShader } from './importanceWgsl.ts'
import { screenDataShader } from './screenDataWgsl.ts'
import { traceScreenShader } from './traceWgsl.ts'

/** Rays and gathered texels a side, the least probability traced (`viewProbeMinPdfToTrace`), the jitters a side. */
const SIDE = 8
const RAYS = SIDE * SIDE
const MIN_PDF = 0.005
const JITTERS = 8
const sizeOf = (level: number) => (SIDE << VIEW_PROBE_CONSTANTS.importanceLevels) >> level

const rays = raysShader(SIDE, SIDE, [4, 2])
const convert = convertShader(SIDE, SIDE, [4, 2])
type Shared = {
  equalAreaDecode: (uv: number[]) => Vec3
  spCosine: (n: Vec3) => number[]
  octWrapBorder: (texel: number[], side: number, border: number) => number[]
}
const shared = shaderRun<Shared>(rays, ['equalAreaDecode', 'spCosine', 'octWrapBorder'], {})
const ball = shaderRun<{
  spPdfCentre: (m: Vec3) => Vec3
  spPdfBallWords: (centre: Vec3, farthest: number, spherical: boolean) => number[]
}>(screenDataShader([4, 2]), ['spPdfCentre', 'spPdfBallWords'], {})

/** The probe's record as the screen data writes it for pixels of `normals`: their lobes' mean, two halves a word, then the ball. */
function record(normals: readonly Vec3[]) {
  const lobes = normals.map((n) => shared.spCosine(n))
  const mean = Array.from({ length: 10 }, (_, k) =>
    k < 9 ? lobes.reduce((sum, lobe) => sum + lobe[k]!, 0) / normals.length : 0,
  )
  const words = [0, 1, 2, 3, 4].map((w) => builtins.pack2x16float([mean[2 * w]!, mean[2 * w + 1]!]))
  const m = [0, 1, 2].map((k) => normals.reduce((sum, n) => sum + n[k]!, 0) / normals.length)
  const centre = ball.spPdfCentre(m as Vec3)
  const farthest = maxOf(normals.map((n) => Math.hypot(...n.map((c, k) => c - centre[k]!))))
  return [...words, ...ball.spPdfBallWords(centre, farthest, false)]
}

type Ray = { coord: number[]; level: number; pdf: number }

/** The rays of one image of jitter `j` as the importance settles them: sorted by probability (ties: the larger word first), the
 *  lowest merged by threes while the third is under the minimum, each three refining the most probable left into four. */
function settle(pdf: (t: number[], ray: Vec3) => number, j: number[]) {
  const level = VIEW_PROBE_CONSTANTS.importanceLevels
  const list: Ray[] = Array.from({ length: RAYS }, (_, lane) => {
    const t = [lane % SIDE, Math.floor(lane / SIDE)]
    return {
      coord: t,
      level,
      pdf: pdf(t, shared.equalAreaDecode([(t[0]! + j[0]!) / SIDE, (t[1]! + j[1]!) / SIDE])),
    }
  })
  const key = (r: Ray) => r.coord[0]! | (r.coord[1]! << 8) | (r.level << 16)
  list.sort((a, b) => a.pdf - b.pdf || key(b) - key(a))
  const child = (r: Ray, o: number[]): Ray => ({
    coord: [r.coord[0]! * 2 + o[0]!, r.coord[1]! * 2 + o[1]!],
    level: r.level - 1,
    pdf: 0,
  })
  let subdivided = 0
  const settled = list.map((r, lane) => {
    const merge = lane % 3
    const order = Math.floor(lane / 3)
    const top = order + 1 > RAYS ? 0 : RAYS - order - 1
    const third = order * 3 + 2
    if (!(third < top && list[third]!.pdf < MIN_PDF)) return r
    if (merge === 0) subdivided++
    return child(list[top]!, [(merge + 1) % 2, Math.floor((merge + 1) / 2)])
  })
  for (let lane = 0; lane < subdivided; lane++)
    settled[RAYS - lane - 1] = child(settled[RAYS - lane - 1]!, [0, 0])
  return settled
}

/** The horizon of a probe whose record is `brdfSh`, made on its octahedron as the composite's and the conversion's workgroup make it. */
function horizonOf(brdfSh: number[]) {
  const horizon = shaderRun<{
    spFillHorizon: (index: number, valid: boolean, lane: number) => void
    spTexelWhole: (t: number[]) => boolean
    spLanding: (texel: number[], picked: number[]) => number[]
    spTexelBasis: (index: number, t: number[]) => number[]
  }>(convert, ['spFillHorizon', 'spTexelWhole', 'spLanding', 'spTexelBasis'], {
    brdfSh,
    spCornerWanted: [],
  })
  for (let lane = 0; lane < RAYS; lane++) horizon.spFillHorizon(0, true, lane)
  return horizon
}

/** The irradiance over π at each of `at` of a probe whose pixels hold `normals`, under the radiance 1 where `open(d)` and `below`
 *  elsewhere, by the shipped law (`cut`) or with every direction asked (the law before it). */
function furnace(
  normals: readonly Vec3[],
  cut: boolean,
  below: number,
  open: (d: Vec3) => boolean,
  at: readonly Vec3[],
) {
  const scope = { brdfSh: record(normals), sp: { weights: [0, 0, MIN_PDF, 0] } }
  const { spRayPdf } = shaderRun<{
    spRayPdf: (
      index: number,
      t: number[],
      ray: Vec3,
      lit: boolean,
      share: number,
      mover: boolean,
    ) => number
  }>(rays, ['spRayPdf'], cut ? scope : { ...scope, spPdfWanted: () => true })
  const horizon = horizonOf(scope.brdfSh)
  const gather = new Float64Array(RAYS)
  for (let image = 0; image < JITTERS * JITTERS; image++) {
    const j = [((image % JITTERS) + 0.5) / JITTERS, (Math.floor(image / JITTERS) + 0.5) / JITTERS]
    for (const r of settle((t, ray) => spRayPdf(0, t, ray, false, 0, false), j)) {
      // A direction no pixel asks that the merges left is cast nowhere (`SP_RAY_NONE`).
      if (r.pdf < 0) continue
      const size = sizeOf(r.level)
      const d = shared.equalAreaDecode([(r.coord[0]! + j[0]!) / size, (r.coord[1]! + j[1]!) / size])
      const light = (open(d) ? 1 : below) * (SIDE / size) ** 2
      const point = [0, 1].map((k) => (r.coord[k]! + j[k]!) * (SIDE / size) - 0.5)
      const floor = point.map(Math.floor)
      for (const [sx, sy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const odds = [sx, sy].map((s, k) => (s ? point[k]! - floor[k]! : 1 - point[k]! + floor[k]!))
        const picked = shared.octWrapBorder([floor[0]! + sx + 1, floor[1]! + sy + 1], SIDE + 2, 1)
        const landed = horizon.spLanding(point, picked)
        const texel = landed[1]! * SIDE + landed[0]!
        gather[texel] = gather[texel]! + light * odds[0]! * odds[1]!
      }
    }
  }
  const coefficients = Array.from({ length: 9 }, () => [0, 0, 0])
  gather.forEach((light, s) => {
    const basis = horizon.spTexelBasis(0, [s % SIDE, Math.floor(s / SIDE)])
    for (let k = 0; k < 9; k++) {
      const c = (basis[k]! * light * 4 * Math.PI) / RAYS / JITTERS / JITTERS
      coefficients[k] = coefficients[k]!.map((x) => x + c)
    }
  })
  const { spIrradianceAt } = shaderRun<{ spIrradianceAt: (n: Vec3) => Vec3 }>(
    convert,
    ['spIrradianceAt'],
    {
      coefficients,
    },
  )
  return at.map((n) => spIrradianceAt(n)[0]! / Math.PI)
}

const unit = (v: readonly number[]): Vec3 => {
  const length = Math.hypot(...v)
  return v.map((c) => c / length) as Vec3
}
const dot = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!

for (const [name, N] of [
  ['along the octahedron’s axis', [0, 0, 1]],
  ['tilted', unit([0.36, 0.48, 0.8])],
] as [string, Vec3][])
  test(`a flat probe ${name} reads 1 whatever its rays into the surface bring back; were every direction asked, what lies below would leak in`, () => {
    const open = (d: Vec3) => dot(d, N) > 0
    const read = (cut: boolean, below: number) => furnace([N, N, N], cut, below, open, [N])[0]!
    const shipped = [0, 1, 5].map((below) => read(true, below))
    assert.ok(
      shipped.every((e) => e === shipped[0]),
      `nothing below the plane counts: ${shipped}`,
    )
    // The 8 × 8 octahedron's quadrature: the centres of the texels the horizon does not cut, sixteen directions of those it cuts.
    assert.ok(Math.abs(shipped[0]! - 1) < 0.025, `the furnace: ${shipped[0]}`)
    const before = [0, 5].map((below) => read(false, below))
    assert.ok(Math.abs(before[0]! - 1) < 0.025, `black below, every direction asked: ${before[0]}`)
    assert.ok(
      before[1]! - before[0]! > 0.08,
      `every direction asked, what lies below leaks: ${before}`,
    )
  })

test('a probe astride a box’s edge, its pixels on both faces: the cut keeps every direction a face sees, the two laws read alike', () => {
  const [top, front] = [
    [0, 0, 1],
    [1, 0, 0],
  ] as Vec3[]
  const open = (d: Vec3) => dot(d, top!) > 0 || dot(d, front!) > 0
  for (const below of [0, 5]) {
    const shipped = furnace([top!, front!], true, below, open, [top!, front!])
    assert.deepEqual(
      shipped,
      furnace([top!, front!], false, below, open, [top!, front!]),
      `below ${below}`,
    )
    if (below === 0)
      assert.ok(
        shipped.every((e) => Math.abs(e - 1) < 0.1),
        `the furnace: ${shipped}`,
      )
  }
})

test('a direction no pixel asks is sorted under every other, and one the merges leave is cast nowhere and counted nowhere', () => {
  assert.match(rays, /let none=select\(0u,SP_RAY_NONE,spInfoPdf\(settled\)<0\.0\);/)
  assert.match(rays, /spPackRay\(spInfoCoord\(settled\),spInfoLevel\(settled\)\)\|none/)
  assert.match(
    traceScreenShader(SIDE, [4, 2]),
    /let live=probe\.depth>0\.0&&!reuse\.reused&&!\(spFlag\(SP_FLAG_IMPORTANCE\)&&spRayNone\(spRayWordAt\(vec2i\(at\)\)\)\);/,
  )
  const composite = compositeShader(SIDE, SIDE, [4, 2])
  assert.match(composite, /let adds=select\(!\(imported&&spRayNone\(word\)\),/)
  assert.match(composite, /if\(!place\.adds\)\{return;\}/)
})

test('a ray lands in the texel its noise picks only where both it and its own are whole: by the horizon it keeps its light in its own, never in one under the plane that holds no basis', () => {
  const horizon = horizonOf(record([[0, 0, 1]]))
  const texels = Array.from({ length: RAYS }, (_, s) => [s % SIDE, Math.floor(s / SIDE)])
  const none = (t: number[]) => horizon.spTexelBasis(0, t).every((b) => b === 0)
  const seen = { whole: 0, ownCut: 0, pickedCut: 0, intoNone: 0 }
  for (const own of texels)
    for (const step of [
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const picked = [own[0]! + step[0]!, own[1]! + step[1]!]
      if (picked[0]! >= SIDE || picked[1]! >= SIDE) continue
      // The ray's point in texels less a half: its own texel is `own`.
      const landed = [...horizon.spLanding(own, picked)]
      const [ownWhole, pickedWhole] = [horizon.spTexelWhole(own), horizon.spTexelWhole(picked)]
      if (ownWhole && pickedWhole) {
        assert.deepEqual(landed, picked)
        seen.whole++
        continue
      }
      assert.deepEqual(landed, own, `${own} picking ${picked}`)
      if (!ownWhole) seen.ownCut++
      if (!pickedWhole) seen.pickedCut++
      if (!ownWhole && !none(own) && none(picked)) seen.intoNone++
    }
  // Every case is met: a cut texel's ray picking a texel wholly under the plane would land its light where no basis reads it.
  assert.ok(
    Object.values(seen).every((n) => n > 0),
    JSON.stringify(seen),
  )
})
