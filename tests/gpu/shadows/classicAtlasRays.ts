// The CPU's ray test of the classic atlas proof (`classic-atlas.gpu.ts`): where each light puts each caster's shadow on
// the wall, and whether the masks a frame left hold it there. Every caster is a square parallel to the wall (the plane
// z = 0, facing +z), so its shadow is a square too: the caster's own moved along the sun, or scaled from a lamp's foot by
// the heights. A wall pixel is read where its answer is known for certain, and only there:
// - inside a shadow, or outside them all, `MARGIN` clear of every edge. The margin is sized to hold the filter's window,
//   the map's texels and the receiver's offsets: twice the widest of them, a sun cascade's 6 × 6 window at 3 m (a texel
//   of about 1.6 cm at most: 17 m over 2048 texels, the texels landing on a coarser level's grid);
// - its view ray as clear of every caster;
// - for the lamps, inside the spot's cone by a margin and off the point lamp's cube seams.
// There the share is exactly 1 or 0, so the test is exact where it reads; the only tolerance is the filter's rounding of a
// whole window (`LIT`, `DARK`).
// - The suns' mask holds the share, 1 lit.
// - The local lights' mask holds four bits a lamp, 15 lit, in the order the pixel's cell lists them. Both lamps reach every
//   pixel read for them, so its first two lanes hold both shares, in either order, and the others nothing.
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import type { Camera } from '../../../packages/sdk-core/src/world/camera/camera.ts'

type Vec3 = readonly [number, number, number]
/** A square caster: its centre, its height over the wall, its half side. */
export type Caster = {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly half: number
}
/** The lights as the test reads them: the way to the sun, the point lamp's place, the spot's place, axis and cone. */
export type ProofLights = {
  readonly sun: Vec3
  readonly point: Vec3
  readonly spot: { readonly at: Vec3; readonly axis: Vec3; readonly cone: number }
}
/** The masks a frame left, as words: the suns' first layer (the share's bits), the local lights' `channels` a pixel. */
export type Masks = {
  readonly width: number
  readonly suns: readonly number[]
  readonly locals: readonly number[]
  readonly channels: number
}

/** The distance, in metres on the wall, a read pixel keeps from every shadow's edge and a caster's silhouette. */
const MARGIN = 0.1
/** A point lamp's pixel this close to a seam of its cube, as a share of its largest axis, is not read. */
const SEAM = 0.08
/** The radians a read pixel keeps inside the spot's cone. */
const CONE_MARGIN = 0.1
/** One pixel read in `STRIDE` along each axis. */
const STRIDE = 3
/** The shares a lit pixel and a shadowed one may read: a whole window's filter rounds them by at most this. */
const LIT = 15 / 16,
  DARK = 1 / 16
/** The local lights' mask lanes: four bits each, eight a word, 15 lit (`maskFormat.ts`). */
const LANE_BITS = 4,
  LANES = 8,
  LANE_LIT = 15

type Answer = 'blocked' | 'open' | undefined

/** Where the wall point (x, y) stands under `light` among `casters`: inside a shadow by `MARGIN`, outside them all by as
 *  much, or neither. For the sun (`sun`), `light` is the way to it; for a lamp, its place. */
function answerAt(
  x: number,
  y: number,
  casters: readonly Caster[],
  light: Vec3,
  sun: boolean,
): Answer {
  let open = true
  for (const c of casters) {
    const k = sun ? 1 : light[2] / (light[2] - c.z)
    const sx = sun ? c.x - (light[0] * c.z) / light[2] : light[0] + (c.x - light[0]) * k
    const sy = sun ? c.y - (light[1] * c.z) / light[2] : light[1] + (c.y - light[1]) * k
    const out = Math.max(Math.abs(x - sx), Math.abs(y - sy)) - c.half * k
    if (out <= -MARGIN) return 'blocked'
    if (out < MARGIN) open = false
  }
  return open ? 'open' : undefined
}

/** The wall point pixel (px, py) of a `width` × `height` view through `camera` sees, none where its ray passes a
 *  caster or within `MARGIN` of one. */
function receiverAt(
  camera: Camera,
  [px, py]: readonly [number, number],
  [width, height]: readonly [number, number],
  casters: readonly Caster[],
) {
  const nx = ((px + 0.5) / width) * 2 - 1,
    ny = 1 - ((py + 0.5) / height) * 2
  const { origin: o, direction: d } = camera.rayThrough(nx, ny, width / height)
  for (const c of casters) {
    const t = (c.z - o.z) / d.z
    const out = Math.max(Math.abs(o.x + t * d.x - c.x), Math.abs(o.y + t * d.y - c.y)) - c.half
    if (out < MARGIN) return undefined
  }
  const t = -o.z / d.z
  return [o.x + t * d.x, o.y + t * d.y] as const
}

/** The face of the point lamp's cube at `at` that holds the wall point (x, y), in the shaders' order (+x, −x, +y, −y,
 *  +z, −z: `pagedShadowCubeFace`); none near a seam. */
function faceAt(x: number, y: number, at: Vec3) {
  const d = [x - at[0], y - at[1], -at[2]]
  const a = d.map(Math.abs) as [number, number, number]
  const axis = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] > a[2] ? 1 : 2
  const [most, next] = [...a].sort((p, q) => q - p) as [number, number]
  return most - next < SEAM * most ? undefined : 2 * axis + (d[axis]! > 0 ? 0 : 1)
}

/** Whether the wall point (x, y) lies inside the spot's cone by `CONE_MARGIN`. */
function inCone(x: number, y: number, { at, axis, cone }: ProofLights['spot']) {
  const d = [x - at[0], y - at[1], -at[2]] as const
  const along = d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]
  return Math.acos(along / (length3(...d) * length3(...axis))) <= cone - CONE_MARGIN
}

/** Whether pixel `i`'s first two lanes hold the shares of `answers`, in either order, and its others nothing. */
function lanesHold({ locals, channels }: Masks, i: number, answers: readonly Answer[]) {
  const lanes: number[] = []
  for (let w = 0; w < channels; w++)
    for (let lane = 0; lane < LANES; lane++)
      lanes.push((locals[i * channels + w]! >>> (lane * LANE_BITS)) & LANE_LIT)
  const want = answers.map((a) => (a === 'open' ? LANE_LIT : 0)).sort((p, q) => p - q)
  const got = lanes.slice(0, 2).sort((p, q) => p - q)
  return got[0] === want[0] && got[1] === want[1] && lanes.slice(2).every((lane) => lane === 0)
}

/** A light's pixels read, inside a shadow and outside them all; the point lamp's shadowed ones by its cube's face too. */
type Tally = { blocked: number; open: number; faces: number[] }
/** What a frame's masks hold against the test: each light's pixels read, the suns' and the lamps' pixels read wrong, the
 *  pixels the mover's last step uncovered (`trail`, lit now) and covered (`lead`, shadowed now), the first wrong ones. */
export type Rays = {
  sun: Tally
  spot: Tally
  point: Tally
  wrong: { sun: number; lamps: number }
  trail: { samples: number; wrong: number }
  lead: { samples: number; wrong: number }
  first: { px: number; py: number; lights: string; read: number }[]
}

const tally = (): Tally => ({ blocked: 0, open: 0, faces: [0, 0, 0, 0, 0, 0] })

/** Counts `now` against `then` (the mover where it stood before its last step) for a pixel read right or not (`ok`). */
function follows(rays: Rays, now: Answer, then: Answer, ok: boolean) {
  const moved = now === 'open' && then === 'blocked' ? rays.trail : undefined
  const came = now === 'blocked' && then === 'open' ? rays.lead : undefined
  for (const count of [moved, came])
    if (count) {
      count.samples++
      if (!ok) count.wrong++
    }
}

/** The frame's masks against the test, the view `view` pixels through `camera`, the casters `now` and, for a frame the
 *  mover stepped in, `before`. */
export function readRays(
  masks: Masks,
  camera: Camera,
  view: readonly [number, number],
  lights: ProofLights,
  now: readonly Caster[],
  before?: readonly Caster[],
): Rays {
  const rays: Rays = {
    ...{ sun: tally(), spot: tally(), point: tally(), wrong: { sun: 0, lamps: 0 } },
    ...{ trail: { samples: 0, wrong: 0 }, lead: { samples: 0, wrong: 0 }, first: [] },
  }
  const shares = new Float32Array(Uint32Array.from(masks.suns).buffer)
  const was = (x: number, y: number, light: Vec3, sun: boolean) =>
    before && answerAt(x, y, before, light, sun)
  for (let py = 1; py < view[1]; py += STRIDE)
    for (let px = 1; px < view[0]; px += STRIDE) {
      const at = receiverAt(camera, [px, py], view, now)
      if (!at) continue
      const [x, y] = at,
        i = py * masks.width + px
      const sun = answerAt(x, y, now, lights.sun, true)
      if (sun) {
        const ok = sun === 'open' ? shares[i]! >= LIT : shares[i]! <= DARK
        count(rays, 'sun', sun, ok, { px, py, read: shares[i]! })
        follows(rays, sun, was(x, y, lights.sun, true), ok)
      }
      const face = faceAt(x, y, lights.point)
      if (face === undefined || !inCone(x, y, lights.spot)) continue
      const spot = answerAt(x, y, now, lights.spot.at, false),
        point = answerAt(x, y, now, lights.point, false)
      if (!spot || !point) continue
      const ok = lanesHold(masks, i, [spot, point])
      count(rays, 'spot', spot, ok, { px, py, read: masks.locals[i * masks.channels]! })
      count(rays, 'point', point, true, { px, py, read: 0 }, face)
      follows(rays, spot, was(x, y, lights.spot.at, false), ok)
      follows(rays, point, was(x, y, lights.point, false), ok)
    }
  return rays
}

/** One pixel of `light` counted, `ok` or not (the lamps' wrong once a pixel: their lanes are read together). */
function count(
  rays: Rays,
  light: 'sun' | 'spot' | 'point',
  answer: Answer,
  ok: boolean,
  at: { px: number; py: number; read: number },
  face?: number,
) {
  const t = rays[light]
  if (answer === 'blocked') {
    t.blocked++
    if (face !== undefined) t.faces[face]!++
  } else t.open++
  if (ok) return
  rays.wrong[light === 'sun' ? 'sun' : 'lamps']++
  if (rays.first.length < 8) rays.first.push({ ...at, lights: light === 'sun' ? 'sun' : 'lamps' })
}
