/**
 * The shapes a ragdoll's guides draw (`ragdollHelper.ts`): a capsule's outline about its own y,
 * and the cone a joint's swing keeps its twist axis in — its outline, and the triangles of its
 * surface a pick reads (`ragdollPick.ts`). Made once a guide is built, never per frame.
 */
import { TAU } from '../../../../math/src/constants.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'
import { RAGDOLL_PART_AT } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { circle } from '../../api/helperLines.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** Sides of a drawn circle, and of a cone's rim. */
const SIDES = 24

/** A capsule's outline about its own y: its two rims, four sides and its caps' arcs. */
export function capsuleLines(radius: number, half: number) {
  const out: number[] = []
  for (const y of [-half, half]) {
    const rim = circle(radius, SIDES, 'xz')
    for (let i = 1; i < rim.length; i += 3) rim[i] = y
    appendAll(out, rim)
  }
  for (const [x, z] of [
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
  ])
    out.push(x, -half, z, x, half, z)
  // Each cap's two half circles, across x and across z.
  const arc = (side: number, k: number) => {
    const a = (k / SIDES) * TAU
    return [Math.cos(a) * radius, side * (half + Math.sin(a) * radius)]
  }
  for (const side of [1, -1])
    for (let i = 0; i < SIDES / 2; i++) {
      const [[u0, y0], [u1, y1]] = [arc(side, i), arc(side, i + 1)]
      out.push(u0, y0, 0, u1, y1, 0, 0, y0, u0, 0, y1, u1)
    }
  return out
}

/** A joint's cone: its apex and the points of its rim, `SIDES + 1` (the first again last). */
export type ConeRim = { apex: Vector3; rim: Vector3[] }

/** The cone a joint keeps its twist axis in, from its frame at `o` of `f` (`RAGDOLL_PART_AT`'s
 *  joint frame on its parent: apex, twist axis, plane axis; its limits `RAGDOLL_PART_AT.limits`):
 *  apex at the joint, along the twist, the swing's half angles about the plane's normal and the
 *  plane axis, `length` long. */
export function coneRim(f: Float32Array, o: number, length: number): ConeRim {
  const apex = new Vector3(f[o], f[o + 1], f[o + 2]),
    twist = new Vector3(f[o + 3], f[o + 4], f[o + 5]),
    plane = new Vector3(f[o + 6], f[o + 7], f[o + 8]),
    normal = new Vector3().crossVectors(twist, plane)
  const limits = o - RAGDOLL_PART_AT.jointOnParent + RAGDOLL_PART_AT.limits
  const normalHalf = f[limits],
    planeHalf = f[limits + 1]
  const rim = Array.from({ length: SIDES + 1 }, (_, i) => {
    const phi = (i / SIDES) * TAU,
      c = Math.cos(phi),
      s = Math.sin(phi)
    // The swing's ellipse: toward the plane axis by the normal half cone, toward the normal by the
    // plane half cone.
    const tilt = 1 / length2(c / Math.max(normalHalf, 1e-3), s / Math.max(planeHalf, 1e-3))
    return twist
      .clone()
      .multiplyScalar(Math.cos(tilt))
      .addScaledVector(plane, Math.sin(tilt) * c)
      .addScaledVector(normal, Math.sin(tilt) * s)
      .multiplyScalar(length)
      .add(apex)
  })
  return { apex, rim }
}

/** A cone's outline: its rim, and a line from its apex to every quarter of it. */
export function coneLines({ apex, rim }: ConeRim) {
  const out: number[] = []
  rim.forEach((point, i) => {
    if (i < SIDES) {
      appendAll(out, point.toArray())
      appendAll(out, rim[i + 1].toArray())
    }
    if (i % (SIDES / 4) === 0) {
      appendAll(out, apex.toArray())
      appendAll(out, point.toArray())
    }
  })
  return out
}

/** A cone's surface as triangles, nine numbers each, apex to rim: what is drawn of it — its base
 *  is open —, and what a pick meets. */
export function coneTriangles({ apex, rim }: ConeRim) {
  const out: number[] = []
  for (let i = 0; i < rim.length - 1; i++) {
    appendAll(out, apex.toArray())
    appendAll(out, rim[i].toArray())
    appendAll(out, rim[i + 1].toArray())
  }
  return Float64Array.from(out)
}
