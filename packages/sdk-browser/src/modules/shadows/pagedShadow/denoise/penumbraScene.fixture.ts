// Surfaces of many normals and depths under the edge of a far occluder's shadow: what the suns' penumbra (`penumbraWgsl.ts`) makes of
// it, against the exact share of the sun's disk each point keeps, and against the filter it had before (`penumbraBefore.fixture.ts`).
import { cross, unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { dotVector3 } from '../../../../../../math/src/vector/vector.ts'
import { type World, litShare, mean, penumbraOf } from './penumbra.fixture.ts'

const SCENE = 128
const MIDDLE = SCENE / 2
/** The width of a pixel at 10 from the eye. */
const SCENE_PIXEL = 20 / SCENE
const TANGENT = 0.1
const NEAR_GROUND: Vec3 = unit([0, 0.9, 0.4])

/** What the eye sees at a pixel: its depth and its normal. */
interface Seen {
  z: number
  normal: Vec3
}
export type Surfaces = (x: number, y: number) => Seen

const rayOf = (x: number, y: number): Vec3 => [
  ((x + 0.5) * 2) / SCENE - 1,
  1 - ((y + 0.5) * 2) / SCENE,
  -1,
]
/** A number of 0 to 1 of its own for each whole a, b, c. */
const scattered = (a: number, b: number, c = 0) => {
  let h = Math.imul((a * 374761393 + b * 668265263 + c * 2147483647) | 0, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** The depth at a pixel of the plane of normal `n` at `z` under the pixel (cx, cy); none behind the eye. */
const planeDepth = (n: Vec3, z: number, cx: number, cy: number) => {
  const offset = z * dotVector3(rayOf(cx, cy), n)
  return (x: number, y: number) => {
    const t = offset / dotVector3(rayOf(x, y), n)
    return t > 0 ? t : 1000
  }
}
const behind = planeDepth(unit([0, 0.3, 1]), 16, MIDDLE, MIDDLE)
const BEHIND: Vec3 = unit([0, 0.3, 1])

/** Leaves of `radius` pixels, each its own plane turned up to `lean` from the eye, before a wall. */
export function foliage(radius: number, count: number, lean: number): Surfaces {
  const leaves = Array.from({ length: count }, (_, i) => {
    const turn = 2 * Math.PI * scattered(i, 1)
    const tilt = lean * Math.sqrt(scattered(i, 2))
    const [x, y] = [SCENE * scattered(i, 3), SCENE * scattered(i, 4)]
    const normal: Vec3 = [
      Math.sin(tilt) * Math.cos(turn),
      Math.sin(tilt) * Math.sin(turn),
      Math.cos(tilt),
    ]
    return { x, y, normal, depth: planeDepth(normal, 9 + 2 * scattered(i, 5), x, y) }
  })
  return (x, y) => {
    let seen: Seen = { z: behind(x, y), normal: BEHIND }
    for (const leaf of leaves) {
      if (Math.hypot(x + 0.5 - leaf.x, y + 0.5 - leaf.y) >= radius) continue
      const z = leaf.depth(x, y)
      if (z < seen.z) seen = { z, normal: leaf.normal }
    }
    return seen
  }
}

/** A standing trunk of `radius` pixels before a wall. */
export const trunk =
  (radius: number): Surfaces =>
  (x, y) => {
    const u = (x + 0.5 - MIDDLE) / radius
    if (Math.abs(u) >= 1) return { z: behind(x, y), normal: BEHIND }
    const out = Math.sqrt(1 - u * u)
    return { z: 10 - out * radius * SCENE_PIXEL, normal: [u, 0, out] }
  }

/** A ground whose normals are turned by up to `rough` from one stone of `grain` pixels to the next. */
export const gravel = (rough: number, grain: number): Surfaces => {
  const depth = planeDepth(NEAR_GROUND, 10, MIDDLE, MIDDLE)
  return (x, y) => {
    const [i, j] = [Math.floor(x / grain), Math.floor(y / grain)]
    const turned = NEAR_GROUND.map((v, k) => v + rough * (2 * scattered(i, j, k + 1) - 1))
    return { z: depth(x, y), normal: unit(turned as unknown as Vec3) }
  }
}

/** The mean errors, in 255ths, over the pixels within the penumbra, `radius` pixels of half width at 10 from the eye, of a straight
 *  edge's shadow on `surfaces` under a sun toward `light`: the pass's, the one's before, and the mask's as the filtered read draws it. */
export function sceneErrors(surfaces: Surfaces, light: Vec3, radius: number, thinned = 0.1) {
  const seen = Array.from({ length: SCENE ** 2 }, (_, i) =>
    surfaces(i % SCENE, Math.floor(i / SCENE)),
  )
  const seenAt = (x: number, y: number) => seen[y * SCENE + x]!
  const half = radius * SCENE_PIXEL
  const side = unit(cross(light, unit([0.8, 0.5, -0.3])))
  const from = seenAt(MIDDLE, MIDDLE).z * dotVector3(side, rayOf(MIDDLE, MIDDLE))
  const across = (x: number, y: number) => seenAt(x, y).z * dotVector3(side, rayOf(x, y)) - from
  const share = (x: number, y: number) =>
    Math.max(0, Math.min(1, across(x, y) / (1.5 * SCENE_PIXEL) + 0.5))
  const world: World = {
    share,
    distance: (x, y) => (share(x, y) < 1 ? half / TANGENT : -1),
    wall: (x, y) => seenAt(x, y).z,
    normal: (x, y) => seenAt(x, y).normal,
    suns: [[...light, TANGENT]],
    size: SCENE,
  }
  const [now, before] = [penumbraOf(world), penumbraOf({ ...world, before: true })]
  const errors = { now: [] as number[], before: [] as number[], mask: [] as number[] }
  for (let y = 24; y < SCENE - 24; y++)
    for (let x = 24; x < SCENE - 24; x++) {
      const d = across(x, y)
      if (Math.abs(d) >= half || scattered(x, y, 9) > thinned) continue
      const exact = litShare(d, half)
      errors.now.push(255 * Math.abs(now.at(x, y) - exact))
      errors.before.push(255 * Math.abs(before.at(x, y) - exact))
      errors.mask.push(255 * Math.abs(share(x, y) - exact))
    }
  return {
    pixels: errors.now.length,
    now: mean(errors.now),
    before: mean(errors.before),
    mask: mean(errors.mask),
  }
}
