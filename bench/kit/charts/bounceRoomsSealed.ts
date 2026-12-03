/**
 * The sealed bays of the indirect light's hard chart (`bounce-rooms.ts`): rooms whose only light
 * is the one each tests, so that whatever else lights their inside is the engine's error. Each
 * takes its building's kit, the inner left face of its room along x and its building's variant.
 * Every room is `ROOM` wide inside, `DEPTH` deep and `HEIGHT` high.
 */
import type { Vec3 } from './chart.ts'
import {
  bounceRoomsShell,
  bounceRoomsWallX,
  DEPTH,
  HEIGHT,
  WALL,
  WHITE,
  type BounceRoomsKit,
  type BounceRoomsVariant,
} from './bounceRoomsShell.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'

/** A sealed room's inner width, metres. */
export const ROOM = 4
/** The door left ajar: the partition's depth, the doorway's start from the room's left and its
 *  width, the door's height and thickness; the corridor's lamps, in candelas. */
export const AJAR = { partition: -1.6, from: 0.6, width: 0.9, height: 2.1, leaf: 0.04 }
const CORRIDOR_CANDELAS = 60
/** The emissive bead's radius and glow; the panel's glow; the ceiling panel's light, in nits. */
const BEAD = { radius: 0.025, glow: 600 }
const PANEL_GLOW = 12
const CEILING_NITS = 40
/** The light well's shaft over the roof: its height and its walls' thickness. */
const SHAFT = { height: 1.2, wall: 0.1 }

/** A white block on the floor from `x` to `x + w` across, `z` to `z + d` deep, `h` high. */
const block = (kit: BounceRoomsKit, x: number, z: number, [w, h, d]: Vec3, colour = WHITE) =>
  kit.box([x, 0.01, z], [x + w, h, z + d], colour)

/** THE THIN WALL: a room sealed by walls and a roof `variant.thin` thick, 2 to 5 cm, the sun
 *  blazing on its roof, its front and its left. Its inside has no light at all: any it shows came
 *  through a wall thinner than a voxel of the distance fields, or under it along the floor. A
 *  white block stands in its far corner, so a leak along the floor and the walls has a face to
 *  land on. */
export function thinWallRoom(kit: BounceRoomsKit, x0: number, variant: BounceRoomsVariant) {
  bounceRoomsShell(kit, { x0, width: ROOM, t: variant.thin })
  block(kit, x0, -DEPTH, [0.6, 1.2, 0.6])
}

/** THE DOOR AJAR: a dark room behind a partition, its door open `variant.ajar` — two to ten
 *  degrees — onto a corridor lit by two lamps and open to the yard. The leaf, as wide as the
 *  doorway, hangs on the partition's corridor face and swings into the corridor: its free edge
 *  leaves the jamb a slit of its width times the angle, 3 to 16 cm, 6 cm in the first building,
 *  and that slit is all the room's light: the view probes must find it from the room's every pixel
 *  and light the room softly, with no blotch where a probe saw the slit and its neighbour did not.
 *  Hard because the slit is narrower than a probe's cell and a voxel of the fields. */
export function doorAjarRoom(kit: BounceRoomsKit, x0: number, variant: BounceRoomsVariant) {
  const { partition, from, width, height, leaf } = AJAR
  bounceRoomsShell(kit, { x0, width: ROOM, holes: { front: [[ROOM - 1.3, ROOM - 0.3, 0, 2.2]] } })
  bounceRoomsWallX(kit, x0, [partition, partition + WALL], [ROOM, HEIGHT], WHITE, [
    [from, from + width, 0, height],
  ])
  // Hung against the corridor face, opening toward the corridor, +z: the free edge leaves the jamb.
  kit.hinged(
    [x0 + from, 0.01, partition + WALL + leaf / 2],
    [width, height, leaf],
    WHITE,
  ).rotation.y = -variant.ajar
  for (const x of [1, 3])
    kit.cast(
      kit.engine.light.point({
        color: '#fff1dc',
        intensity: CORRIDOR_CANDELAS,
        intensityUnits: 'candelas',
        position: [x0 + x, HEIGHT - 0.3, partition / 2 + WALL / 2],
      }),
    )
  block(kit, x0 + 1.6, -3.8, [0.8, 0.8, 0.8])
}

/** THE COLOURED BOX: a sealed white room, its left wall and its right wall of the variant's two
 *  colours, a tall and a low white block, one panel of light in the ceiling — a glowing face and
 *  a rectangle light under it. The whites must take the colour of the wall they face, the more
 *  the nearer: the first bounce, read from matter the probes see through the surface atlas. */
export function colouredBox(kit: BounceRoomsKit, x0: number, variant: BounceRoomsVariant) {
  const [left, right] = variant.sides
  bounceRoomsShell(kit, { x0, width: ROOM, colours: { left, right } })
  block(kit, x0 + 0.5, -3.6, [0.7, 1.8, 0.7])
  block(kit, x0 + 2.6, -2.2, [0.8, 0.8, 0.8])
  const middle = x0 + ROOM / 2
  kit.glow([middle - 0.5, HEIGHT - 0.02, -3], [middle + 0.5, HEIGHT, -2], '#fff6ea', 5)
  const panel = kit.cast(
    kit.engine.light.rectArea({
      color: '#fff6ea',
      intensity: CEILING_NITS,
      intensityUnits: 'nits',
      width: 1,
      height: 1,
    }),
  )
  // A rectangle light looks down its own −z: turned to look down.
  panel.position.set(middle, HEIGHT - 0.03, -DEPTH / 2)
  panel.rotation.x = -HALF_PI
}

/** A SMALL BRIGHT SOURCE: a dark sealed room lit by one emissive bead of a few centimetres on a
 *  white plinth. Matter that small is a few texels of the surface atlas and less than a voxel: its
 *  light must still reach the walls, evenly, with no flicker as the probes' rays find it or miss
 *  it. */
export function beadRoom(kit: BounceRoomsKit, x0: number) {
  bounceRoomsShell(kit, { x0, width: ROOM })
  block(kit, x0 + 1.85, -2.65, [0.3, 0.9, 0.3])
  kit.glow([x0 + 2, 0.9 + BEAD.radius, -2.5], BEAD.radius, '#ffd9a8', BEAD.glow)
  block(kit, x0 + 0.4, -4.4, [0.6, 1.4, 0.6])
}

/** MATTER ALONE: a sealed white room lit only by an emissive panel on its back wall, no light
 *  object in it, a grey block before it. The panel's light reaches the room only through the
 *  surface atlas and the probes: the floor before it and the block must be lit, the block
 *  casting a soft shade. */
export function matterRoom(kit: BounceRoomsKit, x0: number) {
  bounceRoomsShell(kit, { x0, width: ROOM })
  kit.glow([x0 + 1.2, 1, -DEPTH], [x0 + 2.8, 2, -DEPTH + 0.02], '#cfe6ff', PANEL_GLOW)
  block(kit, x0 + 1.6, -3.4, [0.8, 1, 0.8], '#9a9a9a')
}

/** THE SKY THROUGH A HOLE: a sealed room lit only by a square hole in its ceiling, `variant.well`
 *  half its side, under a shaft deep enough that the sun never reaches the floor: the sky light
 *  alone, through a few cells of the probes. A white block stands under it. */
export function skyWellRoom(kit: BounceRoomsKit, x0: number, variant: BounceRoomsVariant) {
  const { well } = variant
  const [u, v] = [ROOM / 2, DEPTH / 2]
  bounceRoomsShell(kit, {
    x0,
    width: ROOM,
    holes: { roof: [[u - well, u + well, v - well, v + well]] },
  })
  const [x, z, top, wall] = [x0 + u, -v, HEIGHT + WALL, SHAFT.wall]
  const reach = well + wall
  const shaft = (min: Vec3, max: Vec3) => kit.box(min, max, WHITE)
  shaft([x - reach, top, z - reach], [x + reach, top + SHAFT.height, z - well])
  shaft([x - reach, top, z + well], [x + reach, top + SHAFT.height, z + reach])
  shaft([x - reach, top, z - well], [x - well, top + SHAFT.height, z + well])
  shaft([x + well, top, z - well], [x + reach, top + SHAFT.height, z + well])
  block(kit, x0 + 1.5, -3, [1, 0.5, 1])
}
