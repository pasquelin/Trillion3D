// What a ray brings back in the family's scenes (`runtimeFamilyCases.ts`): the light leaving the surfaces it meets, by the rendering
// equation over the exact geometry (`runtimeFamilyRays.ts`), with no light but the bodies' emission and a black environment. A body is
// the standard material its world gives it (`runtimeFamilyWorld.ts`): a dielectric (F0 0.04) of roughness 1 and of its colour, which
// sends back the light the others and the floor throw on it — a Lambert lobe weighed by what the Fresnel term leaves, and a GGX lobe
// (height-correlated Smith visibility) weighed by that term. The floor (y = 0) sends back what reaches it by its own lobe: a white metal's
// GGX alone, or a white dielectric's two. A blended surface weighs its own radiance by its opacity and lets the rest through, an opaque
// one ends the ray, up to three layers, as the proxy's contract says. The integral is drawn: rays from each surface met, up to
// `BOUNCES` reflections deep, each estimate unbiased — the expected image averages thousands of them.
import { PI, TAU } from '../../../packages/math/src/constants.ts'
import { dotVector3, length3 } from '../../../packages/math/src/vector/vector.ts'
import { frameAround } from '../../../packages/math/src/vector/frame.ts'
import { unit, type Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { reflect } from '../../../packages/math/src/vector/vectorTuple.fixture.ts'
import type { Random } from '../../../packages/math/src/sequence/random.ts'
import { ggxDistribution } from '../../../packages/sdk-core/src/lighting/ggxLobe.ts'
import type { FamilyCase, Rgb, Shape } from './runtimeFamilyCases.ts'
import { crossings, normalAt } from './runtimeFamilyRays.ts'

/** Surfaces met in a ray before it ends: a blended one is looked through, up to this many. */
const LAYERS = 3
/** Reflections a path is followed through past the surface a ray first meets: past them, a surface's
 *  emission alone. The bodies' colours are at most 1 and the sky black, so what is left is a share of
 *  their light a few bodies' colours small. */
const BOUNCES = 3
/** Rays drawn from a surface the expected image's own ray meets; one at each reflection deeper. */
const SPLIT = 4
/** Half the floor's side: past it, nothing. */
export const FLOOR_REACH = 30
/** The bodies' material, the standard one's defaults: a dielectric of index 1.5, of roughness 1. */
const BODY = { f0: 0.04, alpha: 1 }
/** A surface's offset along its normal before a ray leaves it. */
const LIFT = 1e-5

/** Schlick's Fresnel term at the cosine `vh` of the view to the half vector. */
const fresnel = (f0: number, vh: number) => f0 + (1 - f0) * (1 - Math.max(vh, 0)) ** 5

/** The height-correlated Smith masking-shadowing over `4 nl nv`, of width α. */
function visibility(nv: number, nl: number, alpha: number) {
  const a2 = alpha * alpha
  const gv = nl * Math.sqrt(a2 + (1 - a2) * nv * nv),
    gl = nv * Math.sqrt(a2 + (1 - a2) * nl * nl)
  return 0.5 / (gv + gl)
}

/** Smith's Λ of the direction at the cosine `nx` to the normal, of width α: its masking is `1 / (1 + Λ)`, and two directions'
 *  height-correlated masking-shadowing `1 / (1 + Λ₁ + Λ₂)`. */
const lambda = (nx: number, alpha: number) =>
  (Math.sqrt(alpha * alpha + (1 - alpha * alpha) * nx * nx) / nx - 1) / 2

/** A direction about the unit normal `n`, drawn by the cosine. */
function cosineDirection(n: Vec3, random: Random): Vec3 {
  const rows = frameAround(new Array<number>(6), n[0], n[1], n[2])
  const phi = TAU * random(),
    r2 = random(),
    side = Math.sqrt(r2),
    up = Math.sqrt(1 - r2)
  const [x, y] = [side * Math.cos(phi), side * Math.sin(phi)]
  return unit([
    x * rows[0] + y * rows[3] + up * n[0],
    x * rows[1] + y * rows[4] + up * n[1],
    x * rows[2] + y * rows[5] + up * n[2],
  ])
}

/** A half vector among the normals seen along `v` (the frame of the normal, z up), of width α: the visible normals' draw on a
 *  spherical cap, unbiased — its reflection weighs `F G₂ / G₁`. */
function visibleNormal(v: Vec3, alpha: number, random: Random): Vec3 {
  const seen = unit([alpha * v[0], alpha * v[1], v[2]])
  const phi = TAU * random()
  const z = (1 - random()) * (1 + seen[2]) - seen[2]
  const sine = Math.sqrt(Math.max(0, 1 - z * z))
  const h: Vec3 = [sine * Math.cos(phi) + seen[0], sine * Math.sin(phi) + seen[1], z + seen[2]]
  const stretched: Vec3 = [alpha * h[0], alpha * h[1], Math.max(0, h[2])]
  return length3(...stretched) > 0 ? unit(stretched) : [0, 0, 1]
}

/** The light the surface of normal `n` at `p` sends back along `v` (unit, toward the eye) of what reaches it, a body's of
 *  `albedo`: `rays` drawn by the cosine, each weighed by π times the material's lobe. */
function bodyReflects(
  c: FamilyCase,
  p: Vec3,
  n: Vec3,
  v: Vec3,
  albedo: Rgb,
  random: Random,
  bounces: number,
  rays: number,
): Rgb {
  const out: Rgb = [0, 0, 0]
  const nv = Math.max(dotVector3(n, v), 1e-6)
  for (let k = 0; k < rays; k++) {
    const l = cosineDirection(n, random)
    const nl = dotVector3(n, l)
    if (nl <= 0) continue
    const h = unit([l[0] + v[0], l[1] + v[1], l[2] + v[2]])
    const f = fresnel(BODY.f0, dotVector3(v, h))
    const specular =
      PI * f * ggxDistribution(dotVector3(n, h), BODY.alpha ** 2) * visibility(nv, nl, BODY.alpha)
    const coming = radiance(c, lifted(p, n), l, random, bounces).rgb
    for (let m = 0; m < 3; m++) out[m] += (((1 - f) * albedo[m] + specular) * coming[m]) / rays
  }
  return out
}

/** The light the floor sends back along `v` (unit, up, toward the eye) at `p` of what reaches it: the GGX lobe drawn among its
 *  visible normals, a dielectric's Lambert lobe by the cosine. */
function floorReflects(c: FamilyCase, p: Vec3, v: Vec3, random: Random, bounces: number): Rgb {
  const { metal, roughness, albedo } = c.floor
  const alpha = roughness * roughness,
    f0 = metal ? 1 : 0.04
  const up: Vec3 = [0, 1, 0]
  const out: Rgb = [0, 0, 0]
  const from = lifted(p, up)
  // The specular lobe: the floor's frame is x, z across and y up.
  const h0 = visibleNormal([v[0], v[2], v[1]], alpha, random)
  const h: Vec3 = [h0[0], h0[2], h0[1]]
  const l = reflect([-v[0], -v[1], -v[2]], h)
  if (l[1] > 0) {
    const f = fresnel(f0, dotVector3(v, h))
    // The lobe over the visible normals' density: F G₂(v, l) / G₁(v).
    const seen = lambda(Math.max(v[1], 1e-6), alpha)
    const weight = (f * (1 + seen)) / (1 + seen + lambda(l[1], alpha))
    const coming = radiance(c, from, l, random, bounces).rgb
    const tint = metal ? albedo : [1, 1, 1]
    for (let m = 0; m < 3; m++) out[m] += weight * tint[m] * coming[m]
  }
  if (!metal) {
    const d = cosineDirection(up, random)
    const hd = unit([d[0] + v[0], d[1] + v[1], d[2] + v[2]])
    const coming = radiance(c, from, d, random, bounces).rgb
    const kept = 1 - fresnel(f0, dotVector3(v, hd))
    for (let m = 0; m < 3; m++) out[m] += kept * albedo[m] * coming[m]
  }
  return out
}

/** `p` moved off its surface along `n`, so a ray leaving it does not meet it again where it starts. */
const lifted = (p: Vec3, n: Vec3): Vec3 => [
  p[0] + LIFT * n[0],
  p[1] + LIFT * n[1],
  p[2] + LIFT * n[2],
]

/** The surfaces the ray `o + t d` meets, nearer first: a closed blended solid at its front and its back, an opaque or open one at its
 *  first face. */
function hitsOf(c: FamilyCase, o: Vec3, d: Vec3) {
  const hits: { t: number; at: number }[] = []
  c.shapes.forEach((s, at) => {
    const t = crossings(s, o, d)
    const both = s.opacity < 1 && s.kind !== 'quad' && s.kind !== 'disc'
    for (const x of both ? t : t.slice(0, 1)) hits.push({ t: x, at })
  })
  return hits.sort((x, y) => x.t - y.t)
}

/** The shape of `c` the ray `o + t d` meets first, or -1. */
export function firstMet(c: FamilyCase, o: Vec3, d: Vec3) {
  const hits = hitsOf(c, o, d)
  return hits.length ? hits[0].at : -1
}

/** Where the ray `o + t d` meets the floor, `t`, or Infinity where it rises or passes its side. */
function floorT(o: Vec3, d: Vec3) {
  if (d[1] >= -1e-9) return Infinity
  const t = -o[1] / d[1]
  const [x, z] = [o[0] + t * d[0], o[2] + t * d[2]]
  return t > 1e-6 && Math.abs(x) <= FLOOR_REACH && Math.abs(z) <= FLOOR_REACH ? t : Infinity
}

/**
 * What the ray `o + t d` brings back: at each surface it meets, the emission and, `bounces` deep still, the light the surface sends back
 * of what reaches it, a blended one weighing them by its opacity and letting the rest through, an opaque one (or the floor) ending it;
 * the third layer is the last. `first` names the shape met first, or -1. `random` draws the rays the reflections are estimated by.
 */
export function radiance(
  c: FamilyCase,
  o: Vec3,
  d: Vec3,
  random: Random,
  bounces = BOUNCES,
): { rgb: Rgb; first: number } {
  const floor = floorT(o, d)
  const hits = hitsOf(c, o, d).filter(({ t }) => t < floor)
  // The surface the expected image's own ray meets draws `SPLIT` rays; the reflections past it one each.
  const rays = bounces === BOUNCES ? SPLIT : 1
  const v: Vec3 = [-d[0], -d[1], -d[2]]
  const rgb: Rgb = [0, 0, 0]
  let through = 1
  for (const { t, at } of hits.slice(0, LAYERS)) {
    const s: Shape = c.shapes[at],
      weight = through * s.opacity
    const leaving: Rgb = [...s.emission]
    if (bounces > 0) {
      const p: Vec3 = [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]
      const back = bodyReflects(c, p, normalAt(s, o, d, t), v, s.albedo, random, bounces - 1, rays)
      for (let k = 0; k < 3; k++) leaving[k] += back[k]
    }
    for (let k = 0; k < 3; k++) rgb[k] += weight * leaving[k]
    through *= 1 - s.opacity
    if (s.opacity === 1) return { rgb, first: hits[0].at }
  }
  if (floor < Infinity && bounces > 0 && hits.length < LAYERS) {
    const p: Vec3 = [o[0] + floor * d[0], 0, o[2] + floor * d[2]]
    const back = floorReflects(c, p, v, random, bounces - 1)
    for (let k = 0; k < 3; k++) rgb[k] += through * back[k]
  }
  return { rgb, first: hits.length ? hits[0].at : -1 }
}
