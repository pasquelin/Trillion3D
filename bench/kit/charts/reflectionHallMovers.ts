/**
 * The reflection hall's blocks and movers (`reflection-hall.ts`): the blocks hovering over the
 * mirror, whose underside only the mirror sees; the balls orbiting over it, the racers over the
 * rough strips, the lamp swinging before a white screen. What moves is a pure function of the
 * world's time; the lamp that swings is `movable`, as the engine is told of a light that moves.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import { shownNodes } from './room.ts'
import { reflectionHallStripX } from './reflectionHallBays.ts'
import {
  REFLECTION_HALL_MOST,
  reflectionHallHash,
  type ReflectionHallKit,
  type ReflectionHallPaint,
} from './reflectionHallKit.ts'
import { hypot2 } from '../../../packages/math/src/float/hypot.ts'

/** The hovering blocks' side, the spacing of their grid, its centre on the floor. */
const SIDE = 0.45,
  SPACING = 0.7,
  GRID_AT = [-2, -3.4] as const
/** The orbit's centre over the mirror; the swinging lamp's pivot under the ceiling, its arm. */
const ORBIT_AT = [-1.5, -9.2] as const
const PIVOT: Vec3 = [-2.85, 7.9, -10.2]
const ARM = 2.6
/** The golden angle, which spreads the movers' phases whatever their count. */
const GOLDEN = TAU * (1 - 1 / ((1 + Math.sqrt(5)) / 2))

/** The grid's cells nearest its centre first, so that a small load holds the middle: the place
 *  of each block over the mirror, its height seeded. */
function blockPlaces(): Vec3[] {
  const side = Math.ceil(Math.sqrt(REFLECTION_HALL_MOST.blocks))
  const offset = (i: number) => (i - (side - 1) / 2) * SPACING
  const cells: [number, number][] = []
  for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) cells.push([offset(i), offset(j)])
  cells.sort(([a, b], [c, d]) => hypot2(a, b) - hypot2(c, d) || a - c || b - d)
  return cells.map(([dx, dz], k) => [
    GRID_AT[0] + dx,
    1 + 0.7 * reflectionHallHash(k, 5),
    GRID_AT[1] + dz,
  ])
}

/** Bay 3, the side never seen: blocks hovering over the mirror, grey sides, a red top, a green
 *  glowing underside. The eye above sees the red; the mirror must show the green, which the
 *  screen never drew. Returns the three parts of the blocks a load shows. */
export function reflectionHallHovering(kit: ReflectionHallKit) {
  const { world, engine, put } = kit
  const places = blockPlaces()
  const part = (height: number, paint: ReflectionHallPaint, rise: number) => {
    const shape = engine.geometry.box(SIDE + 0.02, height, SIDE + 0.02)
    return shownNodes(world.scene, (k) => {
      const [x, y, z] = places[k]!
      return put(shape, paint, [x, y + rise, z], false)
    })
  }
  return [
    part(SIDE, kit.tint('#9a9a9a', 0.5), 0),
    part(0.02, kit.tint('#d01818', 0.5), SIDE / 2),
    part(0.02, kit.glow('#20ff40', 4), -SIDE / 2),
  ]
}

/** Where the orbiter `k` is at `time`: a circle over the mirror, its radius and height by its rank. */
const orbitAt = (k: number, time: number): Vec3 => {
  const angle = 1.1 * time + GOLDEN * k
  const radius = 1.2 + 0.11 * k
  return [
    ORBIT_AT[0] + radius * Math.cos(angle),
    0.9 + 0.1 * (k % 8),
    ORBIT_AT[1] + radius * Math.sin(angle),
  ]
}

/** Where the racer `k` is at `time`: along its strip's lane, up to ten metres a second. */
const raceAt = (k: number, time: number): Vec3 => [
  reflectionHallStripX(3 * k),
  0.35,
  7 + 4.5 * Math.sin(2.2 * time + GOLDEN * k),
]

/** The swinging lamp's place at `time`: an arm from its pivot, a pendulum across the screen. */
const swingAt = (time: number): Vec3 => {
  const angle = 0.7 * Math.sin(1.3 * time)
  return [PIVOT[0] + ARM * Math.sin(angle), PIVOT[1] - ARM * Math.cos(angle), PIVOT[2]]
}

/** Bay 7, what moves and what glows: balls of light orbiting over the mirror; racers of light
 *  over the rough strips, so fast that a trail there is a history kept; a lamp swinging before a
 *  white screen with posts, whose shadows move inside the mirror's image of it. Returns the
 *  movers a load shows, the lamp, and what writes them for a time. */
export function reflectionHallMoving(kit: ReflectionHallKit) {
  const { world, engine, put, slab, tint } = kit
  const { geometry, light } = engine
  slab([-5.6, -0.1, 0, 4, -13.5, -13.4], kit.paints.white)
  const post = geometry.cylinder(0.06, 0.06, 2.4, 16)
  for (let i = 0; i < 5; i++) put(post, tint('#7a1a1a'), [-5 + 1.1 * i, 1.22, -12.4])
  const ball = geometry.sphere(0.18, 32, 16)
  const orbiters = shownNodes(world.scene, (k) =>
    put(ball, kit.glow(k % 2 ? '#20e0ff' : '#ff30d0', 5), orbitAt(k, 0), false),
  )
  const racer = geometry.sphere(0.12, 24, 12)
  const racers = shownNodes(world.scene, (k) =>
    put(racer, kit.glow('#ff8020', 6), raceAt(k, 0), false),
  )
  const bulb = put(geometry.sphere(0.1, 24, 12), kit.glow('#fff0d0', 10), swingAt(0))
  bulb.castShadow = false
  const lamp = light.spot({
    color: '#fff0d0',
    intensity: 600,
    intensityUnits: 'candelas',
    distance: 16,
    outerConeAngle: 0.6,
    innerConeAngle: 0.3,
    castShadow: true,
    mobility: 'movable',
    position: swingAt(0),
  })
  world.scene.add(lamp)
  const animate = (time: number) => {
    for (let k = 0; k < orbiters.count; k++) orbiters.nodes[k]!.position.set(...orbitAt(k, time))
    for (let k = 0; k < racers.count; k++) racers.nodes[k]!.position.set(...raceAt(k, time))
    const at = swingAt(time)
    bulb.position.set(at[0], at[1] + 0.12, at[2])
    lamp.position.set(...at)
    // Aimed at the screen straight ahead of it, low: the posts' shadows slide as it swings.
    lamp.lookAt(at[0], 0.8, -13.4)
  }
  return { orbiters, racers, lamp, animate }
}
