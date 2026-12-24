// The exact geometry of the family (`runtimeFamilyCases.ts`): the crossings of a ray with each shape, closed
// form where one exists (sphere, ellipsoid, box, post, quad, disc) and the root of the torus's quartic
// bracketed and bisected to 1e-9, in the shape's own frame, and the normal of a shape where a ray meets it.
// What a ray brings back of them is `runtimeFamilyLight.ts`'s. Nothing here reads the engine.
import { dotVector3, length2 } from '../../../packages/math/src/vector/vector.ts'
import { subtract, unit, type Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { add } from '../../../packages/math/src/vector/vectorTuple.fixture.ts'
import { slabCut } from '../../../packages/math/src/geometry/slab.ts'
import { rayRectangle, raySphere } from './rayShapes.ts'
import type { Shape } from './runtimeFamilyCases.ts'
import { appendAll, maxOf } from '../../../packages/math/src/sequence/lists.ts'

/** A world vector in a shape's frame: the inverse of its pose, `pitch` about x then `yaw` about y. */
function unturn(v: Vec3, yaw: number, pitch: number): Vec3 {
  const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)]
  const x = v[0] * cy - v[2] * sy,
    y0 = v[1],
    z0 = v[0] * sy + v[2] * cy
  return [x, y0 * cp + z0 * sp, -y0 * sp + z0 * cp]
}

/** A vector of a shape's frame in the world: `unturn` undone, yaw about y then pitch about x reversed. */
function turn(v: Vec3, yaw: number, pitch: number): Vec3 {
  const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)]
  const y0 = v[1] * cp - v[2] * sp,
    z0 = v[1] * sp + v[2] * cp
  return [v[0] * cy + z0 * sy, y0, -v[0] * sy + z0 * cy]
}

/** Where shape `s` stands once its move is made: its centre plus the move. */
const finalCentre = (s: Shape): Vec3 => (s.kind === 'skinned' ? s.centre : add(s.centre, s.move))

/** The ray `o + t d` in shape `s`'s own frame, a skinned post's straightened: the same `t` meets the same point. */
function ownRay(s: Shape, o: Vec3, d: Vec3) {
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
  return { lo, ld }
}

/** The parameters `t > 1e-6` at which the ray `o + t d` crosses shape `s`, ascending. */
export function crossings(s: Shape, o: Vec3, d: Vec3): number[] {
  const { lo, ld } = ownRay(s, o, d)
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

/** The unit normal of shape `s` where the ray `o + t d` meets it, turned toward the ray's origin: the side the ray sees. */
export function normalAt(s: Shape, o: Vec3, d: Vec3, t: number): Vec3 {
  const { lo, ld } = ownRay(s, o, d)
  const p: Vec3 = [lo[0] + t * ld[0], lo[1] + t * ld[1], lo[2] + t * ld[2]]
  const [a, b] = s.size
  let n: Vec3
  if (s.kind === 'sphere' || s.kind === 'morph') {
    // The gradient of the ellipsoid's implicit function: each axis divided by its squared half axis.
    const ky = 1 / (a * (1 + 0.6 * s.weight))
    n = [p[0] / (a * a), p[1] * ky * ky, p[2] / (a * a)]
  } else if (s.kind === 'box') {
    // The face the point lies on: the axis it is farthest along, for its half side.
    const far = [0, 1, 2].map((k) => Math.abs(p[k]) / s.size[k])
    const k = far.indexOf(maxOf(far))
    n = [0, 0, 0]
    n[k] = Math.sign(p[k]) || 1
  } else if (s.kind === 'post' || s.kind === 'skinned') {
    // The side or a cap, whichever the point lies nearer.
    const radial = length2(p[0], p[2])
    n =
      Math.abs(radial - a) < Math.abs(Math.abs(p[1]) - b)
        ? [p[0], 0, p[2]]
        : [0, Math.sign(p[1]) || 1, 0]
    if (s.kind === 'skinned') {
      // Back through the shear: the gradient of the straight post times the shear's Jacobian, transposed.
      const k = 1 / (2 * b)
      n = [n[0], n[1] - k * (s.move[0] * n[0] + s.move[2] * n[2]), n[2]]
    }
  } else if (s.kind === 'quad' || s.kind === 'disc') n = [0, 1, 0]
  else {
    // The torus: away from the nearest point of its ring.
    const radial = length2(p[0], p[2]) || 1
    n = [p[0] - (a * p[0]) / radial, p[1], p[2] - (a * p[2]) / radial]
  }
  const world = unit(turn(n, s.yaw, s.pitch))
  return dotVector3(world, d) > 0 ? [-world[0], -world[1], -world[2]] : world
}
