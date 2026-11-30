/**
 * The bays of the fog's hard chart (`fog-shafts.ts`) that hold one case each: what cuts the sun's
 * shafts — a fan turning in one, a screen sliding through another —; a pane of glass and a mirror
 * standing in the third; the lamp that runs round a post; the shaped lights — a spot through a
 * pattern of panes, a spot between barn doors, a spot whose shadow cuts the fog past a post —; the
 * glowing sign behind the bordered volumes. Each says why it is hard where it is made.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import type { ChartEngine, ChartWorld, Vec3 } from './chart.ts'
import { FOG_SHAFTS_HALL, FOG_SHAFTS_OPENINGS, fogShaftsSlab } from './fogShaftsHall.ts'

/** Where the low sun stands, from the west and a little behind the hall: its light runs east, down
 *  some 15 degrees and a little toward the open side. */
export const FOG_SHAFTS_SUN: Vec3 = [-100, 28, 15]

/** The middle of the shaft through `opening` at depth `x`, along the sun's light from the middle
 *  of the opening. */
export function fogShaftsAlong(opening: keyof typeof FOG_SHAFTS_OPENINGS, x: number): Vec3 {
  const { z0, z1, y0, y1 } = FOG_SHAFTS_OPENINGS[opening]
  const run = (x + FOG_SHAFTS_HALL.halfX) / -FOG_SHAFTS_SUN[0]
  return [x, (y0 + y1) / 2 - run * FOG_SHAFTS_SUN[1], (z0 + z1) / 2 - run * FOG_SHAFTS_SUN[2]]
}

/** The fan's turns a second, the screen's sweep (metres) and pace (radians a second), the lamp's
 *  orbit: its middle, its radius, its turn's seconds. */
const FAN_TURNS = 1.5
const SCREEN = { sweep: 3.2, pace: 1.4 } as const
const ORBIT = { at: [0, 2.4, -9] as Vec3, radius: 3, seconds: 1.1 } as const

/** An upright post of `side` metres square standing on the floor at `at`'s x and z, `height` tall. */
function upright(
  world: ChartWorld,
  engine: ChartEngine,
  paint: Parameters<typeof fogShaftsSlab>[2],
  at: Vec3,
  side: number,
  height: number,
) {
  const half = side / 2
  fogShaftsSlab(
    world,
    engine,
    paint,
    [at[0] - half, 0, at[2] - half],
    [at[0] + half, height, at[2] + half],
  )
}

/** The lamp that runs: a warm bulb holding a point light, the post it runs round. */
function runningLamp(
  world: ChartWorld,
  engine: ChartEngine,
  paint: Parameters<typeof fogShaftsSlab>[2],
) {
  const { geometry, light, material, object } = engine
  upright(world, engine, paint, ORBIT.at, 0.3, 4.8)
  const runner = object.mesh(
    geometry.sphere(0.09, 12, 8),
    material.meshStandard({ color: '#000000', emissive: '#ffb060', emissiveIntensity: 12 }),
  )
  runner.castShadow = false
  runner.name = 'fog-shafts-runner'
  runner.add(
    light.point({
      color: '#ffb060',
      intensity: 120,
      intensityUnits: 'candelas',
      distance: 8,
      castShadow: false,
    }),
  )
  return runner
}

/** What moves in the hall, made in `world`, and its `animate`: the fan in the blinds' shaft, its two
 *  crossed blades as long as the shaft is tall, whose cut the shaft must follow at once; the screen
 *  sliding across the fence's shaft on its rail; the lamp running round its post faster than a
 *  history can follow, its bulb with it. */
export function fogShaftsMovers(world: ChartWorld, engine: ChartEngine) {
  const { geometry, material, object } = engine
  const metal = material.meshStandard({ color: '#5c6066', metalness: 0.6, roughness: 0.4 })
  const hubAt = fogShaftsAlong('blinds', -25)
  upright(world, engine, metal, hubAt, 0.12, hubAt[1])
  const fan = object.mesh(geometry.box(0.2, 0.3, 0.3), metal)
  fan.name = 'fog-shafts-fan'
  fan.position.set(hubAt[0] + 0.25, hubAt[1], hubAt[2])
  fan.add(
    object.mesh(geometry.box(0.03, 4, 0.4), metal),
    object.mesh(geometry.box(0.03, 0.4, 4), metal),
  )
  const screenAt = fogShaftsAlong('fence', -22)
  // The screen's rail, over the shaft, ten metres long.
  const [x, , z] = screenAt
  fogShaftsSlab(world, engine, metal, [x - 0.05, 4.3, z - 5], [x + 0.05, 4.4, z + 5])
  const screen = object.mesh(
    geometry.box(0.05, 4, 2.4),
    material.meshStandard({ color: '#2f3b46', roughness: 0.7 }),
  )
  screen.name = 'fog-shafts-screen'
  screen.position.set(screenAt[0], 2.2, screenAt[2])
  const runner = runningLamp(world, engine, metal)
  world.scene.add(fan, screen, runner)
  return {
    animate(time: number) {
      fan.rotation.x = TAU * FAN_TURNS * time
      screen.position.z = screenAt[2] + SCREEN.sweep * Math.sin(SCREEN.pace * time)
      const turn = (TAU * time) / ORBIT.seconds
      runner.position.set(
        ORBIT.at[0] + ORBIT.radius * Math.cos(turn),
        ORBIT.at[1] + 0.6 * Math.sin(2 * turn),
        ORBIT.at[2] + ORBIT.radius * Math.sin(turn),
      )
    },
  }
}

/** A light pattern of window panes, five by five, made by code: lit panes between dark bars, so the
 *  spot's beam in the fog is a bundle of square shafts whose edges must stay sharp. */
function panes({ material }: ChartEngine) {
  const g = material.graph('lightPattern')
  const cell = g.abs(g.subtract(g.frac(g.multiply(g.texCoord(), 5)), 0.5))
  const open = g.saturate(g.multiply(g.subtract(g.constant(0.36, 0.36), cell), 40))
  const pane = g.multiply(g.componentMask(open, 'r'), g.componentMask(open, 'g'))
  g.output('emissive', g.lerp(g.constant(0, 0, 0), g.constant(1, 0.95, 0.85), pane))
  return material.lightPattern({ graph: g })
}

/** A spot of the shaped lights' bay, casting its shadow into the fog too. */
function shapedSpot(
  { light }: ChartEngine,
  position: Vec3,
  target: Vec3,
  outerConeAngle: number,
  color: string,
) {
  const spot = light.spot({
    color,
    intensity: 1500,
    intensityUnits: 'candelas',
    distance: 16,
    outerConeAngle,
    innerConeAngle: outerConeAngle * 0.85,
    castShadow: true,
    position,
    target,
  })
  spot.shadowsFog = true
  return spot
}

/** The shaped lights' bay, at the back of the hall's east side: the spot through the panes; the
 *  spot in a housing whose four barn doors leave a narrow slot, the doors' shadow cast from a
 *  hand's breadth — the nearest a shadow map holds; the spot whose shadow cuts a dark wedge in its
 *  beam's fog past a post. Hands back the three lights. */
export function fogShaftsShaped(world: ChartWorld, engine: ChartEngine) {
  const pattern = shapedSpot(engine, [13, 8.5, 4], [13.5, 0, 8], 0.42, '#fff4e0')
  pattern.lightPattern = panes(engine)
  const black = engine.material.meshStandard({ color: '#1c1c1e', metalness: 0.4, roughness: 0.5 })
  const slot: Vec3 = [18, 7.5, 7]
  const doors = shapedSpot(engine, slot, [slot[0], 0, slot[2] + 0.01], 0.9, '#dfe8ff')
  fogShaftsSlab(
    world,
    engine,
    black,
    [slot[0] - 0.5, slot[1] + 0.05, slot[2] - 0.8],
    [slot[0] + 0.5, slot[1] + 0.45, slot[2] + 0.8],
  )
  for (const side of [-1, 1]) {
    const x = slot[0] + side * 0.22
    fogShaftsSlab(
      world,
      engine,
      black,
      [x - 0.01, slot[1] - 0.9, slot[2] - 0.6],
      [x + 0.01, slot[1] + 0.05, slot[2] + 0.6],
    )
    const z = slot[2] + side * 0.6
    fogShaftsSlab(
      world,
      engine,
      black,
      [slot[0] - 0.22, slot[1] - 0.9, z - 0.01],
      [slot[0] + 0.22, slot[1] + 0.05, z + 0.01],
    )
  }
  const post = shapedSpot(engine, [12, 6.5, 14], [17, 0, 11], 0.5, '#ffe0c0')
  upright(world, engine, black, [14, 0, 12.8], 0.3, 5.5)
  world.scene.add(pattern, doors, post)
  return [pattern, doors, post] as const
}

/** What stands still in the light: a pane of clear glass and a mirror plate standing in the
 *  lattice's shaft, turned across it; the sign at the back of the hall, far brighter than the fog
 *  before it, behind the rows of bordered volumes, which must dim and tint it, never let it glow
 *  through. */
export function fogShaftsStill(world: ChartWorld, engine: ChartEngine) {
  const { geometry, material, object } = engine
  const glassAt = fogShaftsAlong('lattice', -22)
  const glass = object.mesh(
    geometry.box(0.02, 2.8, 2.4),
    material.meshPhysical({
      color: '#ffffff',
      transmission: 1,
      roughness: 0.03,
      ior: 1.5,
      thickness: 0.02,
    }),
  )
  glass.position.set(glassAt[0], 1.4, glassAt[2])
  glass.rotation.y = 0.5
  const mirrorAt = fogShaftsAlong('lattice', -18.5)
  const mirror = object.mesh(
    geometry.box(0.03, 2.2, 1.6),
    material.meshStandard({ color: '#ffffff', metalness: 1, roughness: 0.02 }),
  )
  mirror.position.set(mirrorAt[0], 1.1, mirrorAt[2])
  mirror.rotation.y = -0.6
  const sign = object.mesh(
    geometry.box(6, 1.4, 0.1),
    material.meshStandard({ color: '#000000', emissive: '#ff5a2a', emissiveIntensity: 24 }),
  )
  sign.position.set(0, 6.5, FOG_SHAFTS_HALL.halfZ - 1.1)
  const bar = object.mesh(
    geometry.box(6, 0.25, 0.1),
    material.meshStandard({ color: '#000000', emissive: '#3ad8ff', emissiveIntensity: 24 }),
  )
  bar.position.set(0, 5.4, FOG_SHAFTS_HALL.halfZ - 1.1)
  world.scene.add(glass, mirror, sign, bar)
}
