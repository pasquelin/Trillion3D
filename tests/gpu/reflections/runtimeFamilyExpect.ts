// What the family's floor must show (`runtimeFamilyCases.ts`): at each pixel of the grid the page read, the
// floor point its primary ray meets, the mean of the lobe the engine traces there — its rays as the engine draws them
// (`runtimeFamilyLobe.ts`), a deterministic many-sample reference over the exact geometry (`runtimeFamilyRays.ts`), each body bringing back its emission and the
// light it sends back of what the others and the floor throw on it (`runtimeFamilyLight.ts`) —, times
// the share of the lobe the rays answer (`tracedShare`): the reflection target holds that share alone, the rest being the view
// probes' rough light, and holds it before any weight — the opaque resolve weighs it on the floor's reflectance after
// (`bilateralEntries.ts`), so no Fresnel or split-sum term enters here.
// A pixel is decided when it is floor alone and neither it
// nor its four neighbours have their mirror ray end on another shape: the pixels on the edge of a reflected
// shape are antialiased, which no ray answers whole.
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { add, scale } from '../../../packages/math/src/vector/vectorTuple.fixture.ts'
import { camera } from '../../../packages/sdk-browser/src/lighting/reflections/boxes.fixture.ts'
import { gridPixels, type FamilyCase, type Rgb } from './runtimeFamilyCases.ts'
import { lobeDirections, tracedRoughness } from './runtimeFamilyLobe.ts'
import { crossings } from './runtimeFamilyRays.ts'
import { FLOOR_REACH, firstMet, radiance } from './runtimeFamilyLight.ts'
import { lcgRandom, type Random } from '../../../packages/math/src/sequence/random.ts'
import { halton } from '../../../packages/math/src/sequence/halton.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { defaultReflections } from '../../../packages/sdk-core/src/contracts/reflectionResolve.ts'

/**
 * The lobe's reference samples: the mean of the traced lobe over this many directions, on every floor — the
 * engine samples every lobe, a mirror's draws within a fraction of a degree of its centre (`sampleWgsl.ts`),
 * its images and neighbours averaging them.
 */
const LOBE_SAMPLES = 4096
/** The error the proof declares: relative to the expected value, plus an absolute floor. */
export const TOLERANCE = { relative: 0.25, absolute: 0.02 }

/**
 * The share of a lobe of roughness `rough` the engine's rays answer, by its rule (`reflectionTraceShare`, `reach.ts`) and its default
 * settings, which the family's worlds keep: the roughness biased toward a mirror under the smooth bias (`reflectionSmoothed`), whole a
 * fade under the roughness past which no ray is cast (0.3), none from it (0.4). The rest of the lobe is the view probes' rough
 * light, added by the opaque resolve: the reflection target the page reads never holds it.
 */
export function tracedShare(rough: number) {
  const { maxRoughness, roughnessFade } = defaultReflections()
  return clamp((maxRoughness - tracedRoughness(rough)) / roughnessFade, 0, 1)
}

/** Of the lobe's samples, one in this many, spread over the lobe, also draws the light the surfaces it meets send back of
 *  what reaches them; every sample counts their emission. The emission is the light the target mostly holds and costs one
 *  walk of the shapes; the light sent back costs a path some ten walks long, `SPLIT` rays at its first surface: drawn on
 *  every sample, a case of forty shapes took some seventeen minutes, past its test's five. Weighed by the stride, the
 *  estimate keeps its mean where the samples are picked apart from the lobe's draws: not every stride-th one, whose
 *  Hammersley draws all lie within a sixteenth of a turn, nor by `random`, whose next draws a pick made by it leans. */
export const REFLECTED_STRIDE = 16

/** The mean radiance of the floor's traced lobe at `here` seen along `v`, over `count` of its rays: each ray's emission, and
 *  one in `stride` of them the light each surface they meet sends back, `random` drawing it (`radiance`), weighed by `stride`;
 *  a ray under the floor brings nothing back. */
export function lobeMean(
  c: FamilyCase,
  here: Vec3,
  v: Vec3,
  count: number,
  random: Random,
  stride = REFLECTED_STRIDE,
): Rgb {
  const total: Rgb = [0, 0, 0]
  let k = 0
  for (const l of lobeDirections(c.floor.roughness, v, count)) {
    if (l[1] <= 0) continue
    const emitted = radiance(c, here, l, random, 0).rgb
    for (let m = 0; m < 3; m++) total[m] += emitted[m] / count
    // Picked by the base-3 radical inverse of the sample's rank: spread over the lobe's base-2 draws, and apart from `random`.
    if (halton(k++, 3) * stride >= 1) continue
    const { rgb } = radiance(c, here, l, random)
    for (let m = 0; m < 3; m++) total[m] += (stride * (rgb[m] - emitted[m])) / count
  }
  return total
}

type Decided = {
  index: number
  expected: Rgb
  at: [number, number]
  hit: number
  /** The floor point and the unit vector from it to the eye. */
  point: Vec3
  view: Vec3
}

/** The decided pixels of the grid of an image `width × height` and what each must show. */
export function expectedFloor(
  c: FamilyCase,
  width: number,
  height: number,
  lobeSamples = LOBE_SAMPLES,
): Decided[] {
  const eye: Vec3 = c.eye
  const view = camera(eye, c.target, width, height, c.fov * DEG2RAD)
  const primary = (i: number, j: number) => view.ray(i + 0.5, j + 0.5)
  /** The floor point of the ray `d` from the eye, or null when a shape or the sky comes first. */
  const floorPoint = (d: Vec3): Vec3 | null => {
    if (d[1] >= -1e-6) return null
    const t = -eye[1] / d[1],
      p: Vec3 = add(eye, scale(d, t))
    if (Math.abs(p[0]) > FLOOR_REACH || Math.abs(p[2]) > FLOOR_REACH) return null
    return c.shapes.some((s) => crossings(s, eye, d)[0] < t) ? null : p
  }
  const mirror = (d: Vec3): Vec3 => [d[0], -d[1], d[2]]
  const rough = c.floor.roughness
  // No ray past the bar: the target holds nothing of the lobe, which needs no sample.
  const share = tracedShare(rough),
    count = share > 0 ? lobeSamples : 0
  // The draws of the reflected light, the case's own: the same case expects the same values at every run.
  const random = lcgRandom(c.seed)
  const out: Decided[] = []
  for (const [index, [i, j]] of gridPixels(width, height).entries()) {
    const here = floorPoint(primary(i, j))
    if (!here) continue
    const first = (p: Vec3, d: Vec3) => firstMet(c, p, mirror(d))
    const own = first(here, primary(i, j))
    let rim = false
    for (const [di, dj] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const d = primary(i + di, j + dj),
        p = floorPoint(d)
      if (!p || first(p, d) !== own) rim = true
    }
    if (rim) continue
    const d = primary(i, j),
      v: Vec3 = [-d[0], -d[1], -d[2]]
    out.push({
      index,
      expected: lobeMean(c, here, v, count, random).map((e) => e * share) as Rgb,
      at: [i, j],
      hit: own,
      point: here,
      view: v,
    })
  }
  return out
}

/** What the first thing a decided pixel's mirror ray meets is (`hit`, a shape of `c` or -1): `none`, or the shape's kind, and
 *  `blended`, `moving` where it is so — the classes `judge` tallies the decided and failing pixels by. */
function classesOf(c: FamilyCase | undefined, hit: number) {
  if (!c || hit < 0) return ['none']
  const s = c.shapes[hit]
  const moving = s.kind !== 'skinned' && s.move.some((v) => v !== 0)
  return [s.kind, ...(s.opacity < 1 ? ['blended'] : []), ...(moving ? ['moving'] : [])]
}

/** The decided pixels `samples` (RGB, the grid order) meets, the share of them within the tolerance, and the
 *  worst one: the pixel off by the largest share of what it must show; with the case `c`, the pixels failed and
 *  decided by what their mirror ray meets first (`byFirst`, `classesOf`): a class far above the others names what
 *  the reflection loses — the blended shapes, the moved ones, a kind the run-time fields or imprints miss, a lobe's light (`none`). */
export function judge(decided: Decided[], samples: number[], c?: FamilyCase) {
  let passed = 0
  // The failing pixels by what is wrong: nothing shown where something is expected (`missing`), something
  // shown where nothing is (`spurious`), both nonzero but off (`energy`: `over` brighter, `under` darker).
  const kinds = { missing: 0, spurious: 0, over: 0, under: 0 }
  const byFirst: Record<string, [failed: number, decided: number]> = {}
  // The same tallies by the shape met first: a shape the reflection loses whole fails all its pixels.
  const byShape: Record<number, [failed: number, decided: number]> = {}
  let worst = {
    index: -1,
    got: [0, 0, 0] as Rgb,
    expected: [0, 0, 0] as Rgb,
    off: 0,
    at: [0, 0],
    hit: -1,
  }
  for (const { index, expected, at, hit } of decided) {
    const got = [0, 1, 2].map((m) => samples[index * 3 + m]) as Rgb
    const off = maxOf(
      [0, 1, 2].map((m) => {
        const miss = Math.abs(got[m] - expected[m])
        return Math.max(0, miss - TOLERANCE.absolute) / Math.max(expected[m], TOLERANCE.absolute)
      }),
    )
    const failed = off > TOLERANCE.relative
    if (!failed) passed++
    else {
      const [g, e] = [maxOf(got), maxOf(expected)]
      if (e <= TOLERANCE.absolute) kinds.spurious++
      else if (g <= TOLERANCE.absolute) kinds.missing++
      else if (g > e) kinds.over++
      else kinds.under++
    }
    if (hit >= 0) {
      const tally = (byShape[hit] ??= [0, 0])
      tally[0] += failed ? 1 : 0
      tally[1]++
    }
    for (const k of classesOf(c, hit)) {
      const tally = (byFirst[k] ??= [0, 0])
      tally[0] += failed ? 1 : 0
      tally[1]++
    }
    if (off > worst.off) worst = { index, got, expected, off, at, hit }
  }
  return {
    kinds,
    byFirst,
    byShape,
    decided: decided.length,
    passed,
    rate: decided.length ? passed / decided.length : 1,
    worst,
  }
}
