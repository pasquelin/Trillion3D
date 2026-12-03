// The exact geometry of the family (`runtimeFamilyCases.ts`): the crossings of a ray with each shape, closed
// form where one exists (sphere, ellipsoid, box, post, quad, disc) and the root of the torus's quartic
// bracketed and bisected to 1e-9, in the shape's own frame; and the radiance a ray brings back through up
// to three layers, as the proxy's contract says (a blended surface weighs its own radiance by its opacity and
// lets the rest through, an opaque one ends the ray). Nothing here reads the engine: the contract's layer
// count is `LAYERS`.
import { dotVector3 } from '../../../packages/math/src/vector/vector.ts'
import { subtract, type Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { add } from '../../../packages/math/src/vector/vectorTuple.fixture.ts'
import { slabCut } from '../../../packages/math/src/geometry/slab.ts'
import { rayRectangle, raySphere } from './rayShapes.ts'
import type { FamilyCase, Rgb, Shape } from './runtimeFamilyCases.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

/** Surfaces met in a ray before it ends: a blended one is looked through, up to this many. */
const LAYERS = 3

/** A world vector in a shape's frame: the inverse of its pose, `pitch` about x then `yaw` about y. */
function unturn(v: Vec3, yaw: number, pitch: number): Vec3 {
  const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)]
  const x = v[0] * cy - v[2] * sy,
    y0 = v[1],
    z0 = v[0] * sy + v[2] * cy
  return [x, y0 * cp + z0 * sp, -y0 * sp + z0 * cp]
}

/** Where shape `s` stands once its move is made: its centre plus the move. */
const finalCentre = (s: Shape): Vec3 => (s.kind === 'skinned' ? s.centre : add(s.centre, s.move))

/** The parameters `t > 1e-6` at which the ray `o + t d` crosses shape `s`, ascending. */
export function crossings(s: Shape, o: Vec3, d: Vec3): number[] {
  const lo = unturn(subtract(o, finalCentre(s)), s.yaw, s.pitch),
    ld = unturn(d, s.yaw, s.pitch)
  if (s.kind === 'skinned') {
    // The upper bone's move weighs linearly in height, from 0 at the foot to 1 at the top: the bent post is
    // the straight one sheared, and a ray in the sheared frame is a ray again.
    const k = 1 / (2 * s.size[1])
    for (const at of [0, 2]) {
      lo[at] -= s.move[at] * (lo[1] + s.size[1]) * k
      ld[at] -= s.move[at] * ld[1] * k
    }
  }
  const hits: number[] = []
  const [a, b] = s.size
  const quadratic = (qa: number, qb: number, qc: number) => {
    const disc = qb * qb - 4 * qa * qc
    if (qa === 0 || disc < 0) return []
    const root = Math.sqrt(disc)
    return [(-qb - root) / (2 * qa), (-qb + root) / (2 * qa)]
  }
  if (s.kind === 'sphere' || s.kind === 'morph') {
    // An ellipsoid: the axes a, a(1 + 0.6 w), a; a sphere at weight zero — the unit sphere in its
    // scaled frame.
    const k: Vec3 = [1 / a, 1 / (a * (1 + 0.6 * s.weight)), 1 / a]
    const p: Vec3 = [lo[0] * k[0], lo[1] * k[1], lo[2] * k[2]],
      q: Vec3 = [ld[0] * k[0], ld[1] * k[1], ld[2] * k[2]]
    const span = new Float64Array(2)
    if (raySphere(span, p, q, [0, 0, 0], 1)) appendAll(hits, span)
  } else if (s.kind === 'box') {
    const span = new Float64Array([-Infinity, Infinity])
    if (
      slabCut(
        span,
        s.size.map((half) => -half),
        0,
        s.size,
        0,
        lo,
        ld,
      )
    )
      appendAll(hits, span)
  } else if (s.kind === 'post' || s.kind === 'skinned') {
    // A cylinder along y, capped: sides, then the two caps.
    for (const t of quadratic(
      ld[0] ** 2 + ld[2] ** 2,
      2 * (lo[0] * ld[0] + lo[2] * ld[2]),
      lo[0] ** 2 + lo[2] ** 2 - a * a,
    )) {
      if (Math.abs(lo[1] + t * ld[1]) <= b) hits.push(t)
    }
    for (const cap of [-b, b]) {
      const t = (cap - lo[1]) / ld[1]
      if (Math.abs(ld[1]) > 1e-12 && (lo[0] + t * ld[0]) ** 2 + (lo[2] + t * ld[2]) ** 2 <= a * a)
        hits.push(t)
    }
  } else if (s.kind === 'quad') {
    // The rectangle in the shape's plane y = 0, a along x and b along z.
    const t = rayRectangle(lo, ld, [0, 0, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], a, b)
    if (!Number.isNaN(t)) hits.push(t)
  } else if (s.kind === 'disc') {
    const t = -lo[1] / ld[1]
    const [x, z] = [lo[0] + t * ld[0], lo[2] + t * ld[2]]
    if (Math.abs(ld[1]) > 1e-12 && x * x + z * z <= a * a) hits.push(t)
  } else {
    // The torus about y: its implicit function along the ray, sampled across the bounding sphere and
    // bisected where it changes sign.
    const reach = a + b,
      f = (t: number) => {
        const x = lo[0] + t * ld[0],
          y = lo[1] + t * ld[1],
          z = lo[2] + t * ld[2]
        const g = x * x + y * y + z * z + a * a - b * b
        return g * g - 4 * a * a * (x * x + z * z)
      }
    const mid = -dotVector3(lo, ld),
      span = Math.sqrt(Math.max(0, reach * reach - (dotVector3(lo, lo) - mid * mid)))
    if (span > 0) {
      const steps = 256
      let previous = f(mid - span)
      for (let i = 1; i <= steps; i++) {
        const t1 = mid - span + (2 * span * i) / steps,
          value = f(t1)
        if (previous * value < 0) {
          let [x0, x1, f0] = [t1 - (2 * span) / steps, t1, previous]
          for (let k = 0; k < 60; k++) {
            const m = (x0 + x1) / 2,
              fm = f(m)
            if (f0 * fm <= 0) x1 = m
            else [x0, f0] = [m, fm]
          }
          hits.push((x0 + x1) / 2)
        }
        previous = value
      }
    }
  }
  return hits.filter((t) => t > 1e-6).sort((x, y) => x - y)
}

/** What the ray brings back: the emission of what it meets, a blended surface weighing its own and letting
 *  the rest through, an opaque one (emitting or dark) ending it; the third layer is the last. The
 *  environment is black. `first` names the first thing met, or -1. */
export function radiance(c: FamilyCase, o: Vec3, d: Vec3): { rgb: Rgb; first: number } {
  const hits: { t: number; at: number }[] = []
  c.shapes.forEach((s, at) => {
    const t = crossings(s, o, d)
    // A closed blended solid is met at its front and its back; an opaque or open one at its first face.
    const both = s.opacity < 1 && s.kind !== 'quad' && s.kind !== 'disc'
    for (const x of both ? t : t.slice(0, 1)) hits.push({ t: x, at })
  })
  hits.sort((x, y) => x.t - y.t)
  const rgb: Rgb = [0, 0, 0]
  let through = 1
  for (const { at } of hits.slice(0, LAYERS)) {
    const s = c.shapes[at],
      weight = through * s.opacity
    for (let k = 0; k < 3; k++) rgb[k] += weight * s.emission[k]
    through *= 1 - s.opacity
    if (s.opacity === 1) break
  }
  return { rgb, first: hits.length ? hits[0].at : -1 }
}
