/**
 * The masonry of the indirect light's hard chart (`bounce-rooms.ts`): a building's kit, which
 * makes its boxes, its glowing matter, its hinged leaves and its lamps into one group and keeps
 * what moves;
 * walls of real thickness cut round their holes; a room's shell, its floor, ceiling and four walls,
 * each of its own colour and holes. Every wall is a solid box: a leak the image shows is the
 * engine's, never a seam of the model. The interior's back is −z, its front face at z = 0, the
 * walls standing on the yard's ground at y = 0.
 */
import type { ChartEngine, ChartNode, ChartWorld, Vec3 } from './chart.ts'

/** Real walls, metres: their thickness, a room's inner height and depth. */
export const WALL = 0.2
export const HEIGHT = 3
export const DEPTH = 5
/** The paints every building shares, sRGB: its white, its floors' warm grey, the yard's ground. */
export const WHITE = '#e4e2dc'
export const FLOOR = '#a49c90'
export const GROUND = '#8f8a80'

/** What varies from one building of the street to the next (`bounceRoomsVariant`): the coloured
 *  box's two walls, the door left ajar's angle in radians, the thin walls' thickness, the light
 *  well's half side, the hall's opening, the sliding panel's colour, the lamps' phase, seconds. */
export interface BounceRoomsVariant {
  readonly sides: readonly [left: string, right: string]
  readonly ajar: number
  readonly thin: number
  readonly well: number
  readonly hallOpening: number
  readonly panel: string
  readonly phase: number
}

/** A node the scene takes: a mesh, a group, a light. */
type SceneNode = Parameters<ChartWorld['scene']['add']>[0]
type Group = ReturnType<ChartEngine['object']['group']>
type Paint = ReturnType<ChartEngine['material']['meshStandard']>
/** A light whose shadow the chart's switch turns. */
export type Castable = SceneNode & { castShadow: boolean }

/** A building's kit: every node it makes stands in its `group`, every lamp it casts in `lights`,
 *  every motion in `movers`, a pure function of the world's time each. */
export interface BounceRoomsKit {
  readonly engine: ChartEngine
  readonly group: Group
  readonly lights: Castable[]
  readonly movers: ((time: number) => void)[]
  /** A matte box from corner `min` to corner `max`, painted `colour`. */
  box(min: Vec3, max: Vec3, colour: string): ChartNode
  /** Matter that gives light and no other: black, glowing `colour` at `intensity`, casting no
   *  shadow. A box, or a ball of `radius` at `min` where `max` is a number. */
  glow(min: Vec3, max: Vec3 | number, colour: string, intensity: number): ChartNode
  /** A leaf of `size` turning about a vertical hinge at `hinge`, its width along +x from it: the
   *  pivot, whose `rotation.y` opens it. */
  hinged(hinge: Vec3, size: Vec3, colour: string): Group
  /** A lamp made by the chart, stood in the building, its shadow switched with the others; cast
   *  as the sun casts when it is made (`casting`), so a building made late follows the switch. */
  cast<L extends Castable>(light: L): L
}

const centreOf = (min: Vec3, max: Vec3): Vec3 => [
  (min[0] + max[0]) / 2,
  (min[1] + max[1]) / 2,
  (min[2] + max[2]) / 2,
]

/** The kit of one building, its lamps casting as `casting()` says. */
export function bounceRoomsKit(engine: ChartEngine, casting: () => boolean): BounceRoomsKit {
  const { geometry, material, object } = engine
  const group = object.group()
  const spanOf = (min: Vec3, max: Vec3) =>
    geometry.box(max[0] - min[0], max[1] - min[1], max[2] - min[2])
  const paints = new Map<string, Paint>()
  const paint = (colour: string) => {
    const made = paints.get(colour) ?? material.meshStandard({ color: colour, roughness: 0.9 })
    paints.set(colour, made)
    return made
  }
  const stood = (node: ChartNode, at: Vec3, parent: Group = group) => {
    node.position.set(...at)
    parent.add(node)
    return node
  }
  const kit: BounceRoomsKit = {
    engine,
    group,
    lights: [],
    movers: [],
    box: (min, max, colour) =>
      stood(object.mesh(spanOf(min, max), paint(colour)), centreOf(min, max)),
    glow(min, max, colour, intensity) {
      const glowing = material.meshStandard({
        color: '#000000',
        emissive: colour,
        emissiveIntensity: intensity,
      })
      const ball = typeof max === 'number'
      const shape = ball ? geometry.sphere(max, 24, 12) : spanOf(min, max)
      const node = stood(object.mesh(shape, glowing), ball ? min : centreOf(min, max))
      node.castShadow = false
      return node
    },
    hinged(hinge, size, colour) {
      const pivot = object.group()
      pivot.position.set(...hinge)
      group.add(pivot)
      stood(object.mesh(geometry.box(...size), paint(colour)), [size[0] / 2, size[1] / 2, 0], pivot)
      return pivot
    },
    cast(light) {
      light.castShadow = casting()
      kit.lights.push(light)
      group.add(light)
      return light
    },
  }
  return kit
}

/** A hole in a flat piece: from `u0` to `u1` along it, from `v0` to `v1` across it, metres from its
 *  start and its foot. */
export type Hole = readonly [u0: number, u1: number, v0: number, v1: number]

/** The rectangles that cover a piece `length` by `height` round `holes`, which do not overlap
 *  along it: a full strip between two holes, a sill under each and a lintel over it. */
export function bounceRoomsPieces(length: number, height: number, holes: readonly Hole[]) {
  const pieces: Hole[] = []
  let at = 0
  for (const [u0, u1, v0, v1] of [...holes].sort((a, b) => a[0] - b[0])) {
    if (u0 > at) pieces.push([at, u0, 0, height])
    if (v0 > 0) pieces.push([u0, u1, 0, v0])
    if (v1 < height) pieces.push([u0, u1, v1, height])
    at = u1
  }
  if (at < length) pieces.push([at, length, 0, height])
  return pieces
}

/** The box a rectangle of a piece stands as. */
type Lay = (u0: number, u1: number, v0: number, v1: number) => readonly [Vec3, Vec3]

/** A flat piece `length` by `height` cut round `holes`, each of its rectangles laid by `lay`. */
function piece(
  kit: BounceRoomsKit,
  lay: Lay,
  [length, height]: readonly [number, number],
  colour: string,
  holes: readonly Hole[] = [],
) {
  for (const [u0, u1, v0, v1] of bounceRoomsPieces(length, height, holes))
    kit.box(...lay(u0, u1, v0, v1), colour)
}

/** A wall across x from `x0` for `length`, between depths `z0` and `z1`, `height` high. */
export function bounceRoomsWallX(
  kit: BounceRoomsKit,
  x0: number,
  [z0, z1]: readonly [number, number],
  size: readonly [length: number, height: number],
  colour: string,
  holes?: readonly Hole[],
) {
  piece(
    kit,
    (u0, u1, v0, v1) => [
      [x0 + u0, v0, z0],
      [x0 + u1, v1, z1],
    ],
    size,
    colour,
    holes,
  )
}

/** A wall along z from `z0` for `length`, between `x0` and `x1` across, `height` high. */
export function bounceRoomsWallZ(
  kit: BounceRoomsKit,
  [x0, x1]: readonly [number, number],
  z0: number,
  size: readonly [length: number, height: number],
  colour: string,
  holes?: readonly Hole[],
) {
  piece(
    kit,
    (u0, u1, v0, v1) => [
      [x0, v0, z0 + u0],
      [x1, v1, z0 + u1],
    ],
    size,
    colour,
    holes,
  )
}

/** The sides of a room. */
type Side = 'front' | 'back' | 'left' | 'right' | 'roof' | 'floor'

/** A room's shell: its inner left face at `x0`, its inner `width`, its walls' thickness `t`; its
 *  height and depth (`HEIGHT`, `DEPTH`); each side's colour (white, the floor grey) and holes —
 *  measured inside, a front or back wall's along x from `x0` and up, a side wall's along z from
 *  the back and up, the roof's along x from `x0` and along z from the back. */
export interface Shell {
  readonly x0: number
  readonly width: number
  readonly t?: number
  readonly height?: number
  readonly depth?: number
  readonly colours?: Partial<Record<Side, string>>
  readonly holes?: Partial<Record<Exclude<Side, 'floor'>, readonly Hole[]>>
}

/** `holes` moved by `du` along and `dv` across: the front, back and roof span the corners. */
const shifted = (holes: readonly Hole[] = [], du: number, dv = 0): Hole[] =>
  holes.map(([u0, u1, v0, v1]) => [u0 + du, u1 + du, v0 + dv, v1 + dv])

/** Builds the shell `room`: the front and back walls and the roof over the corners, the side walls
 *  between them, the floor inside, a centimetre over the ground the walls stand on. */
export function bounceRoomsShell(kit: BounceRoomsKit, room: Shell) {
  const { x0, width, t = WALL, height = HEIGHT, depth = DEPTH, colours = {}, holes = {} } = room
  const x1 = x0 + width
  const across = [width + 2 * t, height] as const
  const along = [depth, height] as const
  const colour = (side: Side) => colours[side] ?? (side === 'floor' ? FLOOR : WHITE)
  bounceRoomsWallX(kit, x0 - t, [0, t], across, colour('front'), shifted(holes.front, t))
  bounceRoomsWallX(
    kit,
    x0 - t,
    [-depth - t, -depth],
    across,
    colour('back'),
    shifted(holes.back, t),
  )
  bounceRoomsWallZ(kit, [x0 - t, x0], -depth, along, colour('left'), holes.left)
  bounceRoomsWallZ(kit, [x1, x1 + t], -depth, along, colour('right'), holes.right)
  piece(
    kit,
    (u0, u1, v0, v1) => [
      [x0 - t + u0, height, -depth - t + v0],
      [x0 - t + u1, height + t, -depth - t + v1],
    ],
    [width + 2 * t, depth + 2 * t],
    colour('roof'),
    shifted(holes.roof, t, t),
  )
  kit.box([x0, 0, -depth], [x1, 0.01, 0], colour('floor'))
}
