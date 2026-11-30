/**
 * The reflection hall's still bays along its sides and its middle (`reflection-hall.ts`): the
 * mirror floor and what leaves the screen over it, what a pillar hides from the eye, the strips
 * from mirror to rough before their stripes, the two mirrors facing each other, the alcove only
 * the bounce lights and the mirror that shows it.
 */
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import type { ReflectionHallKit } from './reflectionHallKit.ts'

/** The strips from mirror to rough: their count, their width, the left edge of the first. Each
 *  strip's roughness is its rank over the last's, 0 to 1. */
const STRIPS = 11,
  STRIP = 0.45,
  STRIPS_FROM = -11.5
/** The middle of the strip `i`, along x: the lane a racer of the strips runs (`reflectionHallMovers.ts`). */
export const reflectionHallStripX = (i: number) => STRIPS_FROM + STRIP * ((i % STRIPS) + 0.5)

/** Bay 1, what leaves the screen: the mirror floor of the hall's middle; tall bright columns
 *  standing on it, rings glowing under the ceiling, a red cone, a yellow ball hung high. Tilt the
 *  eye down on the floor and they leave the frame by its top; pan it and they leave by its side:
 *  their reflection must stay, which only the rays traced in the scene can give. */
export function reflectionHallLeaving(kit: ReflectionHallKit) {
  const { engine, put, slab, glow, tint, paints } = kit
  const { geometry } = engine
  slab([-6, 6, 0, 0.02, -14, 12], paints.mirror)
  const columns = [
    [-5.4, 2.5, '#ff2a2a'],
    [-5.4, 6.5, '#2a6bff'],
    [0.6, 8.5, '#ffb020'],
  ] as const
  for (const [x, z, colour] of columns)
    slab([x - 0.13, x + 0.13, 0.02, 6.02, z - 0.13, z + 0.13], glow(colour, 5))
  const rings = [
    [-3, 3, '#20e0ff'],
    [-1.5, 6, '#ff30d0'],
  ] as const
  for (const [x, z, colour] of rings)
    put(geometry.torus(0.6, 0.06, 12, 64), glow(colour, 5), [x, 6.6, z]).rotation.x = HALF_PI
  put(geometry.cone(0.5, 3, 48), tint('#c81e1e', 0.5), [-4.2, 1.52, 0.5])
  put(geometry.sphere(0.5, 48, 24), tint('#e8c020', 0.45), [-2, 5.2, 2])
  put(geometry.cylinder(0.01, 0.01, 2.3, 6), paints.black, [-2, 6.85, 2])
}

/** Bay 2, what is hidden: a cyan block topped by a yellow light stands behind a pillar from the
 *  eye of its station, in plain view of a wall mirror beside them. The screen never drew it, so
 *  the mirror must find it in the scene; the camera gliding off slides the pillar across it. */
export function reflectionHallHidden(kit: ReflectionHallKit) {
  const { engine, put, slab, glow, tint, paints } = kit
  slab([1.65, 2.35, 0.02, 5, 4.15, 4.85], tint('#b4b4b4', 0.8))
  slab([1.7, 2.3, 0.02, 1.22, 1.2, 1.8], tint('#18c8d0', 0.5))
  put(engine.geometry.sphere(0.25, 32, 16), glow('#ffe030', 5), [2, 1.5, 1.5])
  slab([4.42, 4.47, 0.1, 3.1, 0.5, 7], paints.mirror)
}

/** Bay 4, rough to mirror: strips along the hall whose roughness climbs 0 to 1, before a black
 *  wall of bright bars, so the blur of each strip reads against one pattern; a thin pole stands on
 *  each, its reflection sharp at the foot, wider with distance on the rough ones. */
export function reflectionHallStrips(kit: ReflectionHallKit) {
  const { engine, put, slab, glow, paints } = kit
  const pole = engine.geometry.cylinder(0.025, 0.025, 2.2, 12)
  for (let i = 0; i < STRIPS; i++) {
    const metal = engine.material.meshStandard({
      color: '#d8d8d8',
      metalness: 1,
      roughness: i / (STRIPS - 1),
    })
    const x0 = STRIPS_FROM + STRIP * i
    slab([x0, x0 + STRIP, 0, 0.02, -2.3, 12.3], metal)
    put(pole, paints.white, [reflectionHallStripX(i), 1.12, 1])
  }
  const [left, right] = [STRIPS_FROM, STRIPS_FROM + STRIPS * STRIP]
  slab([left, right, 0, 4, -2.6, -2.5], paints.black)
  const bar = glow('#ffffff', 4)
  for (let j = 0; j < 8; j++) slab([left, right, 0.3 + 0.5 * j, 0.42 + 0.5 * j, -2.5, -2.48], bar)
  for (const x of [-11, -9, -7]) slab([x - 0.06, x + 0.06, 0, 4, -2.5, -2.47], bar)
}

/** Bay 5, mirror facing mirror: two wall mirrors face each other across a yellow block and a
 *  lamp, a corridor of images that must repeat and dim, each image a ray's bounce further. */
export function reflectionHallCorridor(kit: ReflectionHallKit) {
  const { world, engine, put, slab, glow, tint, paints } = kit
  for (const x of [-11.6, -6.4]) slab([x - 0.03, x + 0.03, 0.2, 4.2, -13.5, -4.5], paints.mirror)
  slab([-9.35, -8.65, 0, 0.7, -9.95, -9.25], tint('#e8c020', 0.5))
  slab([-9.35, -8.65, 0.7, 0.76, -9.95, -9.25], tint('#c81e1e', 0.5))
  put(engine.geometry.sphere(0.1, 24, 12), glow('#ffd9a0', 8), [-9, 2.6, -8]).castShadow = false
  world.scene.add(
    engine.light.point({
      color: '#ffd9a0',
      intensity: 60,
      intensityUnits: 'candelas',
      distance: 7,
      castShadow: false,
      position: [-9, 2.45, -8],
    }),
  )
}

/** Bay 8, lit by bounce, seen in a mirror: a white alcove in the near wall that no lamp reaches,
 *  a red ball and a blue block in it; a spot lights a white plate on the floor before it, whose
 *  bounce alone lights the alcove; a wall mirror faces it from across the hall. From the whole
 *  hall's station the alcove is behind the eye: the mirror must show it lit. Returns the spot. */
export function reflectionHallAlcove(kit: ReflectionHallKit) {
  const { world, engine, put, slab, tint, paints } = kit
  const { white } = paints
  slab([6.9, 7.1, 0, 3, 12.5, 15], white)
  slab([11.5, 12, 0, 3, 12.5, 15], white)
  slab([6.9, 12, 3, 3.2, 12.5, 15], white)
  slab([7.1, 11.5, 0, 0.01, 12.5, 15], white)
  slab([7.1, 11.5, 0, 3, 14.9, 15], white)
  put(engine.geometry.sphere(0.45, 48, 24), tint('#d02020', 0.6), [8.3, 0.46, 13.8])
  slab([10, 10.6, 0.01, 1.41, 13.5, 14.1], tint('#2040d0', 0.6))
  slab([7, 11.5, 0, 0.01, 8, 12.4], white)
  slab([6.5, 11.5, 0.1, 4.1, 1.97, 2.03], paints.mirror)
  const spot = engine.light.spot({
    color: '#fff0dc',
    intensity: 900,
    intensityUnits: 'candelas',
    distance: 12,
    outerConeAngle: 0.24,
    innerConeAngle: 0.14,
    castShadow: true,
    position: [9.25, 7.5, 10],
    target: [9.25, 0, 10],
  })
  world.scene.add(spot)
  return spot
}
