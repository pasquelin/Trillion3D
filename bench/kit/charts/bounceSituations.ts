/**
 * The situations of the colour bounce's chart (#1598, `colour-bounce.ts`), each made once: its nodes,
 * the lights its shadow switch turns, its camera, its background, and its mover, set where the page's
 * way run puts it (`drive.ts`). In each, a saturated thing that stands still and one that moves light
 * white surfaces near them. The two outdoor ones stand in the charts' room made a street (`room`):
 * its grey ground, its sun and its sky light as the car's chart has them, its wall white, its sun
 * behind the wall, so all the light of the wall's front is indirect. Every surface is matte.
 */
import type { ChartEngine, ChartWorld, Vec3 } from './chart.ts'
import { blockCar, CAR_HALF_WIDTH } from './blockCar.ts'
import { toAndFro } from './drive.ts'
import { room, SKY } from './room.ts'

/** The situations, in the order of the chart's choice. */
export const SITUATIONS = ['room', 'sunlit panel', 'lamps', 'car'] as const
export type SituationName = (typeof SITUATIONS)[number]

/** A node a situation shows: a mesh or a light. */
type SceneNode = Parameters<ChartWorld['scene']['add']>[0]
type Light = ReturnType<ChartEngine['light']['spot']>

/** What a situation shows: its nodes, in the scene while it is chosen and out of it after; its
 *  lights that cast, which the shadow switch turns; the camera's eye, aim and vertical field in
 *  degrees; the background; and its mover's drive, told the way run in metres. */
export interface Situation {
  readonly nodes: readonly SceneNode[]
  readonly lights: readonly Light[]
  readonly eye: Vec3
  readonly target: Vec3
  readonly fov: number
  readonly background: ReturnType<ChartEngine['math']['color']>
  drive(run: number): void
}

/** The saturated paints and the white, sRGB; the background where no sky is seen. */
const RED = '#d81c1c',
  GREEN = '#20c040',
  BLUE = '#1e40d8',
  WHITE = '#eeeeee',
  DARK = '#1a1a1a'

/** A matte box of `size` painted `color`, standing at `at`. */
function slab({ geometry, material, object }: ChartEngine, size: Vec3, at: Vec3, color: string) {
  const node = object.mesh(geometry.box(...size), material.meshStandard({ color, roughness: 0.9 }))
  node.position.set(...at)
  return node
}

/** The room's inside, open toward +z: its width, depth and height, its shell's thickness; the
 *  moving column's half way across. */
const ROOM = { width: 4.4, depth: 4.4, height: 3, shell: 0.1, reach: 1.1 }

/** The room: white, its left wall red, its right wall green, a wide white lamp at the ceiling —
 *  its light fading from its axis out to its cone's edge, so that its cone draws no arc on the
 *  walls —, a tall and a short white block near the coloured walls, a blue column sliding across
 *  the back. */
function roomSituation(engine: ChartEngine): Situation {
  const { width: w, depth: d, height: h, shell: s, reach } = ROOM
  const make = (size: Vec3, at: Vec3, color: string) => slab(engine, size, at, color)
  const column = make([0.6, 1.4, 0.6], [-reach, 0.7, -1.45], BLUE)
  const lamp = engine.light.spot({
    color: '#ffffff',
    intensity: 48,
    intensityUnits: 'candelas',
    outerConeAngle: 1.0,
    innerConeAngle: 0.1,
    position: [0, h - 0.05, -0.2],
    target: [0, 0, -0.2],
  })
  return {
    nodes: [
      make([w + 2 * s, s, d + s], [0, -s / 2, -s / 2], WHITE),
      make([w + 2 * s, s, d + s], [0, h + s / 2, -s / 2], WHITE),
      make([w + 2 * s, h, s], [0, h / 2, -d / 2 - s / 2], WHITE),
      make([s, h, d], [-w / 2 - s / 2, h / 2, 0], RED),
      make([s, h, d], [w / 2 + s / 2, h / 2, 0], GREEN),
      make([0.5, 1.6, 0.5], [-1.45, 0.8, 0.5], WHITE),
      make([0.7, 0.7, 0.7], [1.4, 0.35, 0.7], WHITE),
      column,
      lamp,
    ],
    lights: [lamp],
    eye: [0, 1.6, d / 2 + 0.5],
    target: [0, 1.1, -d / 2],
    fov: 60,
    background: engine.math.color(DARK),
    drive: (run) => void (column.position.x = toAndFro(run, reach)),
  }
}

/** The street: its wall's front depth, its sizes, its sun behind the wall — high enough that the
 *  wall's shadow stops short of what stands before it —; the gap between the wall and the panels'
 *  faces; a panel's sizes; the still one's place across, the moving one's middle and half way; the
 *  car's gap to the wall, the moving car's middle and half way, the parked one's place. */
const STREET = { wallZ: -1.5, width: 24, depth: 20, height: 1.8 }
const STREET_SUN: Vec3 = [-2, 10, -6.6]
const GAP = 1.5
const PANEL: Vec3 = [2.4, 1.6, 0.1]
const PANELS = { still: -3.2, middle: 1.7, reach: 1.7 }
const CARS = { gap: 1, middle: 1.5, reach: 2.5, parked: -4.2 }

/** The two street situations, sharing the street's nodes (`room`, which adds them to the scene). */
function streetSituations(world: Pick<ChartWorld, 'scene' | 'exposure'>, engine: ChartEngine) {
  const { floor, wall, sun, sky } = room(world, engine, {
    ...STREET,
    sunAt: STREET_SUN,
    wallColour: WHITE,
  })
  const street = [floor, wall, sun, sky]
  const background = engine.math.color(SKY)
  const face = STREET.wallZ + GAP + PANEL[2] / 2
  const panel = (x: number, color: string) => slab(engine, PANEL, [x, PANEL[1] / 2, face], color)
  const still = panel(PANELS.still, RED)
  const moving = panel(PANELS.middle - PANELS.reach, GREEN)
  const lane = STREET.wallZ + CARS.gap + CAR_HALF_WIDTH
  const driven = blockCar(engine, RED, lane)
  const parked = blockCar(engine, BLUE, lane)
  parked.drive(CARS.parked)
  driven.drive(CARS.middle - CARS.reach)
  const panels: Situation = {
    nodes: [...street, still, moving],
    lights: [sun],
    eye: [7.5, 1.4, STREET.wallZ + 0.8],
    target: [-3, 0.8, STREET.wallZ + 0.5],
    fov: 55,
    background,
    drive: (run) => void (moving.position.x = PANELS.middle + toAndFro(run, PANELS.reach)),
  }
  const cars: Situation = {
    nodes: [...street, parked.body, driven.body],
    lights: [sun],
    eye: [0.5, 3.4, STREET.wallZ + 8.5],
    target: [0, 0.7, STREET.wallZ + 0.5],
    fov: 45,
    background,
    drive: (run) => driven.drive(CARS.middle + toAndFro(run, CARS.reach)),
  }
  return { panels, cars }
}

/** The lamps' floor and wall: the wall's front depth, the lamps' height, how far before the wall
 *  they shine, how far apart the still ones stand — the green one sweeping between them —, their
 *  cones, narrow enough that none reaches the wall, and their strength in candelas. */
const LAMPS = { wallZ: -1.5, height: 2.6, before: 1, apart: 2, outer: 0.34, inner: 0.18 }
const CANDELAS = 20

/** The lamps: no sun, a dim sky, a white floor and a white wall, a red and a blue spot lamp still,
 *  a green one sweeping along the wall between them, all aimed straight down. */
function lampSituation(engine: ChartEngine): Situation {
  const { wallZ, height, before, apart, outer, inner } = LAMPS
  const z = wallZ + before
  const spot = (color: string, x: number) =>
    engine.light.spot({
      color,
      intensity: CANDELAS,
      intensityUnits: 'candelas',
      outerConeAngle: outer,
      innerConeAngle: inner,
      position: [x, height, z],
      target: [x, 0, z],
    })
  const red = spot('#ff0000', -apart)
  const green = spot('#00ff00', -apart)
  const blue = spot('#0000ff', apart)
  return {
    nodes: [
      slab(engine, [12, 0.1, 8], [0, -0.05, wallZ + 3.9], WHITE),
      slab(engine, [12, 3.2, 0.1], [0, 1.6, wallZ - 0.05], WHITE),
      engine.light.hemisphere({ color: '#ffffff', groundColor: '#7a7a7a', intensity: 0.15 }),
      red,
      green,
      blue,
    ],
    lights: [red, green, blue],
    eye: [0, 1.8, wallZ + 6.5],
    target: [0, 0.7, wallZ],
    fov: 50,
    background: engine.math.color(DARK),
    drive: (run) => {
      green.position.x = green.target.position.x = toAndFro(run, apart)
    },
  }
}

/** Every situation, made in `world` with `engine`'s families, by its name. The street's nodes stand
 *  in the scene once made (`room`); the chart shows the one chosen. */
export function situationsOf(
  world: Pick<ChartWorld, 'scene' | 'exposure'>,
  engine: ChartEngine,
): Record<SituationName, Situation> {
  const { panels, cars } = streetSituations(world, engine)
  return {
    room: roomSituation(engine),
    'sunlit panel': panels,
    lamps: lampSituation(engine),
    car: cars,
  }
}
