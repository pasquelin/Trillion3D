/**
 * The shadow yard's receivers (`shadow-yard.ts`, bays 4, 5, 7 and 10): where the map's depth meets
 * the surface it shades.
 *
 * - The terminator: spheres of 8, 12 and 24 segments under the grazing sun, a rod before each
 *   casting across its lit face. Its smooth normals turn past the light before its flat facets do:
 *   a facet in its own shadow shows as a dark scallop along the line where light turns to shade.
 * - Acne, detached shadows and leaks: slabs at 1, 3, 8, 20 and 45 degrees to the sun, where a bias
 *   too small stripes the slab and one too large lets the light under; a box flush on the ground,
 *   whose shadow must meet its foot; a thin wall a centimetre off the ground, under which a thread
 *   of light and no more must pass; a shed of two-centimetre walls whose door faces away from the
 *   sun, inside which no sunlight may show.
 * - Coloured glass: panes of rising opacity over a white floor, each asking its shadow
 *   (`transparentShadow`) but one, which casts none; the shadow is as dark as the pane is opaque and
 *   grey, the paged maps carrying no tint (`docs/sdk/lights/a-see-through-surface-casts-no-shadow.md`).
 * - Curved on curved: a torus knot casting onto a sphere that sits on a raised grid of bars, the
 *   grid casting onto the ground: a shadow on a curve, from a curve, through thin bars.
 */
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import { SUN_ELEVATION, type Placement, type YardKit } from './shadowYardKit.ts'

/** The spheres' segments round. */
export const SPHERE_SEGMENTS = [8, 12, 24] as const
/** The slabs' angles to the sun's light, degrees. */
export const SLAB_GRAZING = [1, 3, 8, 20, 45] as const
/** The panes' opacities and colours, and whether each asks its shadow. */
export const PANES = [
  { opacity: 0.25, colour: '#d23c3c', asks: true },
  { opacity: 0.5, colour: '#3cb44b', asks: true },
  { opacity: 0.75, colour: '#3c64d2', asks: true },
  { opacity: 0.5, colour: '#e0a020', asks: false },
  { opacity: 0.9, colour: '#8c3cc8', asks: true },
] as const

const GREY = '#b8b8b8',
  WHITE = '#f2f2f2'

/** The terminator's spheres, 70 cm across, in a row along z, and the rod before each. */
function terminator(kit: YardKit, x: number, z0: number) {
  const { geometry } = kit.engine
  for (const [k, segments] of SPHERE_SEGMENTS.entries()) {
    const z = z0 + k * 2.5
    kit.put(geometry.sphere(0.7, segments, segments / 2), kit.paint(GREY, 0.6), [x, 0.7, z])
    kit.block([0.04, 2, 0.04], kit.paint('#707070'), [x - 1.6, 1, z + 0.25])
  }
}

/** The slabs, each on a post, turned about z so the light meets it at its angle (`SLAB_GRAZING`):
 *  a slab tilted `r` toward the sun meets a light `SUN_ELEVATION` over the ground at `r` plus it. */
function slabs(kit: YardKit, x: number, z0: number) {
  const grey = kit.paint(GREY)
  for (const [k, grazing] of SLAB_GRAZING.entries()) {
    const z = z0 + k * 1.6
    kit.block([1.2, 0.04, 1.2], grey, [x, 0.8, z], [0, 0, grazing * DEG2RAD - SUN_ELEVATION])
    kit.block([0.05, 0.78, 0.05], grey, [x, 0.39, z])
  }
}

/** The shed: two-centimetre walls two metres a side and a roof, its door on the east, away from
 *  the sun, so that only the sky lights its inside. */
function shed(kit: YardKit, [x, , z]: Vec3) {
  const wall = kit.paint('#c9c2b4'),
    thin = 0.02,
    side = 2
  const parts: [Vec3, Vec3][] = [
    [
      [thin, side, side],
      [x - side / 2, side / 2, z],
    ],
    [
      [side, side, thin],
      [x, side / 2, z - side / 2],
    ],
    [
      [side, side, thin],
      [x, side / 2, z + side / 2],
    ],
    [
      [side + thin, thin, side + thin],
      [x, side + thin / 2, z],
    ],
    // The east wall round a door 80 cm wide and 1.6 m tall.
    [
      [thin, side, 0.6],
      [x + side / 2, side / 2, z - 0.7],
    ],
    [
      [thin, side, 0.6],
      [x + side / 2, side / 2, z + 0.7],
    ],
    [
      [thin, 0.4, 0.8],
      [x + side / 2, 1.8, z],
    ],
  ]
  for (const [size, at] of parts) kit.block(size, wall, at)
}

/** Acne, detached shadows and leaks: the slabs, a box flush on the ground, a thin wall a centimetre
 *  off it, the shed. */
function leaks(kit: YardKit) {
  slabs(kit, -15, -7.5)
  const grey = kit.paint(GREY)
  kit.block([1, 0.5, 1], grey, [-10, 0.25, -6.5])
  kit.block([0.02, 1.2, 2.5], grey, [-10, 0.01 + 0.6, -3])
  shed(kit, [-10, 0, 1.5])
}

/** The panes over a white floor, standing broadside to the sun. */
function glass(kit: YardKit, x: number, z0: number) {
  const { geometry, material } = kit.engine
  kit.block([11, 0.02, 7.5], kit.paint(WHITE, 0.9), [x + 5, 0.01, z0 + 2.6])
  for (const [k, { opacity, colour, asks }] of PANES.entries()) {
    const look = material.meshStandard({
      color: colour,
      roughness: 0.1,
      transparent: true,
      opacity,
      transparentShadow: asks,
    })
    kit.put(geometry.box(0.01, 1, 1), look, [x, 0.9, z0 + k * 1.3])
  }
}

/** A torus knot leaning over a sphere that sits on a grid of bars raised 12 cm off the ground. */
function curved(kit: YardKit, [x, , z]: Vec3) {
  const { geometry } = kit.engine
  const bars: Placement[] = []
  for (let u = 0; u <= 3 + 1e-6; u += 0.1)
    bars.push({ at: [x + u, 0.12, z], size: [0.01, 0.01, 2] })
  for (let v = -1; v <= 1 + 1e-6; v += 0.1)
    bars.push({ at: [x + 1.5, 0.13, z + v], size: [3, 0.01, 0.01] })
  for (const [u, v] of [
    [0, -1],
    [0, 1],
    [3, -1],
    [3, 1],
  ] as const)
    bars.push({ at: [x + u, 0.06, z + v], size: [0.03, 0.12, 0.03] })
  kit.crowd(kit.unit, kit.paint('#6c7075', 0.4), bars)
  kit.put(geometry.sphere(0.5, 48, 24), kit.paint(WHITE, 0.5), [x + 1.2, 0.64, z])
  kit.put(
    geometry.torusKnot(0.45, 0.1, 256, 24),
    kit.paint('#c08a5a', 0.45),
    [x, 1.15, z],
    [0, Math.PI / 2, 0],
  )
}

/** The receivers' bays down the yard's first column east of the thin casters. */
export function shadowYardSurfaces(kit: YardKit) {
  terminator(kit, -14, 5.5)
  leaks(kit)
  glass(kit, -15, 14)
  curved(kit, [-9.5, 0, -12])
  return {}
}
