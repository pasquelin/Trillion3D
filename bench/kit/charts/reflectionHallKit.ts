/**
 * The reflection hall's kit (`reflection-hall.ts`): what its bays build with — a mesh put at a
 * place, a box spanning two corners, a glowing paint, the paints the hall shares, a seeded hash for
 * scatter, many copies of one shape as one node —, and the hall's shell: the floor, the walls, the
 * ceiling and its lamps, the opening at the far end and the bright towers far past it.
 */
import { boxOfHalf, stage } from './room.ts'
import { span, type ChartEngine, type ChartNode, type ChartWorld, type Vec3 } from './chart.ts'

/** A paint, a shape of the hall. */
export type ReflectionHallPaint = ReturnType<ChartEngine['material']['meshStandard']>
type ReflectionHallShape = ReturnType<ChartEngine['geometry']['box']>

/** The hall's inner size, metres: x from −HALF_WIDTH to HALF_WIDTH, z from −HALF_DEPTH (the far
 *  end) to HALF_DEPTH, y from 0 to HEIGHT. */
const HALF_WIDTH = 12,
  HALF_DEPTH = 15,
  HEIGHT = 8
/** The opening in the far wall, x from `OPENING[0]` to `OPENING[1]`, y from its sill to its lintel. */
const OPENING = [1, 5, 0.6, 6.5] as const
/** The walls' thickness. */
const THICK = 0.3

/** The least load, the most, the load a page opens at (`LoadRange`). */
export const REFLECTION_HALL_LOAD = [1, 16, 4] as const

/** What `load` lays: the chrome spheres of the curved corner, the blocks hovering over the mirror,
 *  the beads of each of the three kinds on the glossy floor, the movers of each of the two kinds —
 *  balls orbiting over the mirror, racers over the strips. The bays themselves stay. */
export const reflectionHallCounts = (load: number) => ({
  spheres: 3 * load,
  blocks: 4 * load,
  beads: 50 * load,
  movers: load,
})

/** The most of what a load lays. */
export const REFLECTION_HALL_MOST = reflectionHallCounts(REFLECTION_HALL_LOAD[1])

/** A number in [0, 1) that `k` and `salt` alone decide: scatter without a random draw. */
export function reflectionHallHash(k: number, salt = 0) {
  const x = Math.sin(k * 12.9898 + salt * 78.233 + 0.5) * 43758.5453
  return x - Math.floor(x)
}

/** What the bays build with. */
export interface ReflectionHallKit {
  readonly world: ChartWorld
  readonly engine: ChartEngine
  /** A mesh of `shape` and `paint` standing at `at`, in the scene; made apart where `add` is false. */
  put(shape: ReflectionHallShape, paint: ReflectionHallPaint, at: Vec3, add?: boolean): ChartNode
  /** The box spanning x0 to x1, y0 to y1, z0 to z1, in the scene. */
  slab(corners: readonly number[], paint: ReflectionHallPaint): ChartNode
  /** A surface that gives off `colour` at `intensity` and reflects nothing of its own. */
  glow(colour: string, intensity: number): ReflectionHallPaint
  /** A painted surface of `colour`, as rough as `roughness`, of no metal. */
  tint(colour: string, roughness?: number): ReflectionHallPaint
  readonly paints: ReturnType<typeof paintsOf>
}

/** The paints the hall shares: its mirror, its walls, its ceiling, black, a matte white, chrome. */
function paintsOf({ meshStandard }: ChartEngine['material']) {
  return {
    mirror: meshStandard({ color: '#f2f2f2', metalness: 1, roughness: 0 }),
    floor: meshStandard({ color: '#6c6c6c', roughness: 0.8 }),
    wall: meshStandard({ color: '#8a8a8a', roughness: 0.85 }),
    ceiling: meshStandard({ color: '#585858', roughness: 0.9 }),
    black: meshStandard({ color: '#0a0a0a', roughness: 0.9 }),
    white: meshStandard({ color: '#eeeeee', roughness: 0.9 }),
    chrome: meshStandard({ color: '#f4f4f4', metalness: 1, roughness: 0.02 }),
  }
}

/** The kit of `world`, built with the families of `engine`. */
export function reflectionHallKit(world: ChartWorld, engine: ChartEngine): ReflectionHallKit {
  const { geometry, material, object } = engine
  const put: ReflectionHallKit['put'] = (shape, paint, at, add = true) => {
    const node = object.mesh(shape, paint)
    node.position.set(...at)
    if (add) world.scene.add(node)
    return node
  }
  return {
    world,
    engine,
    put,
    slab: (corners, paint) => {
      const [x0, x1, y0, y1, z0, z1] = corners as [number, number, number, number, number, number]
      const { centre, half } = span(x0, x1, y0, y1, z0, z1)
      return put(boxOfHalf(geometry, half), paint, centre)
    },
    glow: (colour, intensity) =>
      material.meshStandard({ color: '#000000', emissive: colour, emissiveIntensity: intensity }),
    tint: (colour, roughness = 0.6) => material.meshStandard({ color: colour, roughness }),
    paints: paintsOf(material),
  }
}

/** One placement of many copies: where it stands and its scale on each axis. */
export type ReflectionHallPlacement = readonly [x: number, y: number, z: number, scale: Vec3]

/** One node drawing `shape` in `paint` at each of `placements`, all of them drawn till its count
 *  says fewer. */
export function reflectionHallCopies(
  { world, engine }: ReflectionHallKit,
  shape: ReflectionHallShape,
  paint: ReflectionHallPaint,
  placements: readonly ReflectionHallPlacement[],
) {
  const copies = engine.object.instanced(shape, paint, placements.length)
  const matrices = new Float32Array(16 * placements.length)
  for (const [k, [x, y, z, [sx, sy, sz]]] of placements.entries())
    matrices.set([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, x, y, z, 1], 16 * k)
  copies.setMatrices(matrices)
  world.scene.add(copies)
  return copies
}

/** A ceiling lamp: where it hangs, how far it reaches, whether it casts its shadows. */
type Lamp = readonly [x: number, z: number, reach: number, casts: boolean]

/** The ceiling's lamps. None reaches the alcove by the near wall's right end, which the bounce
 *  alone lights (`reflectionHallAlcove`): each reach ends short of it. */
const LAMPS: readonly Lamp[] = [
  [-6, 6, 14, true],
  [0, -2, 14, true],
  [0, 5, 10, false],
  [-6, -9, 12, false],
  [8.5, -11, 14, true],
  [8.5, -3, 12, false],
]

/** The far wall, its opening left open: what lies past it is the sky's dark and the towers. */
function farWall({ slab, paints }: ReflectionHallKit) {
  const [x0, x1, sill, lintel] = OPENING
  const back = [-HALF_DEPTH - THICK, -HALF_DEPTH] as const
  slab([-HALF_WIDTH, x0, 0, HEIGHT, ...back], paints.wall)
  slab([x1, HALF_WIDTH, 0, HEIGHT, ...back], paints.wall)
  slab([x0, x1, 0, sill, ...back], paints.wall)
  slab([x0, x1, lintel, HEIGHT, ...back], paints.wall)
}

/** The towers far past the opening, bright, their tops lit: what the floor reflects from the far
 *  end, its rays leaving the hall for hundreds of metres. Ground under them, dark. */
function farTowers(kit: ReflectionHallKit) {
  const { slab, glow, paints } = kit
  slab([-1000, 1000, -0.5, -0.2, -1000, 1000], paints.floor)
  const towers: readonly (readonly [x: number, z: number, side: number, tall: number])[] = [
    [14, -440, 30, 150],
    [-60, -520, 40, 90],
    [90, -600, 50, 120],
  ]
  for (const [k, [x, z, side, tall]] of towers.entries()) {
    slab([x - side / 2, x + side / 2, 0, tall, z - side / 2, z + side / 2], glow('#ffe2b0', 6 - k))
    slab(
      [x - side / 4, x + side / 4, tall, tall + 6, z - side / 4, z + side / 4],
      glow('#ff3020', 12),
    )
  }
}

/** The hall in `world`: before a dark sky's colour, no sky drawn, a fixed exposure (`stage`); its
 *  floor, walls and ceiling, closed but for the far opening, so that every ray inside meets
 *  something; its ceiling lamps, each a glowing panel the mirrors show. Returns the lamps that
 *  cast their shadows, which the `shadows` switch turns. */
export function reflectionHallShell(kit: ReflectionHallKit) {
  const { world, engine, slab, glow, paints } = kit
  stage(world, engine.math, '#141a26')
  const [w, d] = [HALF_WIDTH, HALF_DEPTH]
  slab([-w, w, -0.2, 0, -d, d], paints.floor)
  slab([-w, w, HEIGHT, HEIGHT + THICK, -d, d], paints.ceiling)
  slab([-w - THICK, -w, 0, HEIGHT, -d, d], paints.wall)
  slab([w, w + THICK, 0, HEIGHT, -d, d], paints.wall)
  slab([-w, w, 0, HEIGHT, d, d + THICK], paints.wall)
  farWall(kit)
  farTowers(kit)
  const panel = glow('#fff4e0', 4)
  const casting: { castShadow: boolean }[] = []
  for (const [x, z, reach, casts] of LAMPS) {
    slab([x - 0.35, x + 0.35, HEIGHT - 0.06, HEIGHT, z - 0.35, z + 0.35], panel).castShadow = false
    const lamp = engine.light.point({
      color: '#fff4e0',
      intensity: 320,
      intensityUnits: 'candelas',
      distance: reach,
      castShadow: casts,
      position: [x, HEIGHT - 0.4, z],
    })
    world.scene.add(lamp)
    if (casts) casting.push(lamp)
  }
  return casting
}
