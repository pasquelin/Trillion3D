// The rays of a probe go to no direction below the horizon of every pixel it stands for (#1598): the nine coefficients of the pixels'
// cosine lobes spill under a pixel's horizon (a fifth of the sphere on a flat face, at the 0.005 least probability a ray is traced at),
// and those rays went into the probe's own surface for no pixel. The screen data keeps a ball round the pixels' normals — their mean
// rounded to the record's halves, the farthest normal from it rounded up, two where a pixel asks every direction (`spPdfBallWords`,
// `screenDataWgsl.ts`) —, the rays read it (`spPdfWanted`, `probesWgsl.ts`) and give the direction this image's ray of a texel takes no
// probability where it lies below that ball's horizon (`spRayPdf`, `importanceWgsl.ts`): its place goes to the most probable rays.
// Every normal lies in the ball, so no direction above any pixel's horizon is cut; on a flat face the cut is the horizon itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { raysShader } from './importanceWgsl.ts'
import { screenDataShader } from './screenDataWgsl.ts'

const rays = raysShader(8, 8, [4, 2])
const data = screenDataShader([4, 2])

type Ball = {
  spPdfCentre: (m: Vec3) => Vec3
  spHalfUp: (x: number) => number
  spPdfBallWords: (centre: Vec3, farthest: number, spherical: boolean) => number[]
}
type Wanted = { spPdfWanted: (index: number, d: Vec3) => boolean }
type RayPdf = { spRayPdf: (...args: [number, number[], Vec3, boolean, number, boolean]) => number }

const ball = shaderRun<Ball>(data, ['spPdfCentre', 'spHalfUp', 'spPdfBallWords'], {})
const unit = (v: readonly number[]): Vec3 => {
  const length = Math.hypot(...v)
  return v.map((c) => c / length) as Vec3
}
const dot = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!

/** Whether the rays take a direction along `d` from the record the screen data writes for pixels of normals `normals` (`spherical`:
 *  one asks every direction): their mean's centre, the farthest normal from it, the two words, read back as the rays read them. */
function wantedBy(normals: readonly Vec3[], spherical = false) {
  const sum = normals.reduce((s, n) => s.map((c, k) => c + n[k]!) as Vec3, [0, 0, 0] as Vec3)
  const centre = ball.spPdfCentre(sum.map((c) => c / normals.length) as Vec3)
  const farthest = maxOf(normals.map((n) => Math.hypot(...n.map((c, k) => c - centre[k]!))))
  const words = ball.spPdfBallWords(centre, farthest, spherical)
  const { spPdfWanted } = shaderRun<Wanted>(rays, ['spPdfWanted'], {
    brdfSh: [0, 0, 0, 0, 0, words[0], words[1]],
  })
  return (d: Vec3) => spPdfWanted(0, d)
}

/** Directions over the whole sphere: a latitude-longitude grid, poles and the horizons' neighbourhood included. */
const SPHERE: Vec3[] = []
for (let i = 0; i <= 40; i++) {
  const z = -1 + i / 20
  for (let j = 0; j < 48; j++) {
    const a = (j / 48) * 2 * Math.PI
    const s = Math.sqrt(Math.max(1 - z * z, 0))
    SPHERE.push(unit([s * Math.cos(a), s * Math.sin(a), z]))
  }
}

test('on a flat face the rays give no direction below its horizon, and every direction above it: the cut is the horizon, to the record’s halves', () => {
  const N = unit([0.36, 0.48, 0.8])
  const wanted = wantedBy([N, N, N])
  for (const d of SPHERE) {
    const c = dot(d, N)
    if (c > 1e-6) assert.equal(wanted(d), true, `${d}: above the horizon`)
    if (c < -2e-3) assert.equal(wanted(d), false, `${d}: below it`)
  }
  // Straight into the face, and a ray grazing under it.
  assert.equal(wanted(N.map((c) => -c) as Vec3), false)
  const along = unit([0.8, 0, -0.36])
  assert.ok(Math.abs(dot(along, N)) < 1e-9)
  assert.equal(wanted(unit(along.map((c, k) => c - 0.01 * N[k]!))), false, 'grazing under it')
  assert.equal(wanted(unit(along.map((c, k) => c + 0.01 * N[k]!))), true, 'grazing over it')
  // The radius is held at or above the farthest normal's distance: a half rounded down would let that normal out.
  for (const x of [1e-4, 0.2017, Math.SQRT1_2, 1 / 3]) assert.ok(ball.spHalfUp(x) >= x, `${x}`)
})

test('across an edge or on a curve no direction a pixel asks is cut; on a gentle curve the directions under every horizon still are; a pixel that asks every direction keeps them all', () => {
  const sets: [string, Vec3[]][] = [
    ['an edge', [unit([1, 0, 0]), unit([0, 0, 1])]],
    ['a curve', [unit([0.2, 0, 1]), unit([-0.2, 0, 1]), unit([0, 0.2, 1]), unit([0, 0, 1])]],
    ['a corner', [unit([1, 0, 0]), unit([0, 1, 0]), unit([0, 0, 1])]],
  ]
  for (const [why, normals] of sets) {
    const wanted = wantedBy(normals)
    for (const d of SPHERE) {
      const highest = maxOf(normals.map((n) => dot(d, n)))
      if (highest > 1e-6) assert.equal(wanted(d), true, `${why}, ${d}: above a horizon`)
    }
  }
  const curve = wantedBy(sets[1]![1])
  assert.equal(curve([0, 0, -1]), false, 'under every horizon of the curve')
  assert.equal(curve(unit([1, 0, -0.3])), false)
  const sheet = wantedBy([unit([0, 0, 1])], true)
  for (const d of SPHERE) assert.equal(sheet(d), true, `${d}: a sheet asks every direction`)
})

test('the rays give a texel whose ray no pixel asks no probability, whatever its lobes say, and a mover’s direction still comes first', () => {
  const pdf = (wanted: boolean, mover: boolean) =>
    shaderRun<RayPdf>(rays, ['spRayPdf'], {
      sp: { weights: [0, 0, 0.005, 0] },
      spCosinePdf: () => 0.09,
      spPdfWanted: () => wanted,
    }).spRayPdf(0, [3, 3], [0, 0, -1], true, 1 / 64, mover)
  assert.equal(pdf(false, false), -1, 'under every other: the merges take it first')
  assert.ok(pdf(true, false) >= 0.005, 'asked: as its lobes and light say')
  assert.ok(pdf(false, true) > 1e30, 'a mover’s direction first')
  // The ray the cut is told of is the one the texel casts this image, and the screen data writes the ball beside the coefficients.
  assert.match(
    rays,
    /if\(live\)\{ray=equalAreaDecode\(\(vec2f\(t\)\+blueNoiseVec2\(spProbeTile\(index,probePixels\[index\]\),sp\.mode\.w\)\)\/f32\(SP_TRACE\)\);\}/,
  )
  assert.match(rays, /pdf=spRayPdf\(index,t,ray,lit,share,kept\.mover&&probe\.speed==0\.0\);/)
  assert.match(data, /let ball=spPdfBallWords\(centre,partial\[0\]\[0\],totals\[14\]>0\.0\);/)
  assert.match(
    data,
    /partial\[lane\]\[0\]=max\(partial\[lane\]\[0\],partial\[lane\+stride\]\[0\]\);/,
  )
})
