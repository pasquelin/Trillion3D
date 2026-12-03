/**
 * The west bays behind the crowd (`many-lights.ts`). MATTER THAT GIVES LIGHT: a room walled off to
 * 4 m, lit by no light object at all — emissive strips on its floor, an emissive screen at its
 * back, a thin emissive crack in a wall —, so whatever light its white things, its floor and its
 * walls take comes through the indirect light alone: a dark room there is a defect. What faces
 * into it is on a channel of the light groups no lamp is in (`MANY_LIGHTS_ROOM_GROUPS`). WHAT MOVES:
 * three coloured lamps orbiting a pillar, its three shadows turning; a lamp swinging over boxes on
 * its rod, its pool and its shadows swinging; six lamps running along a rail, the first casting.
 * Every place is a pure function of the world's time, and every lamp that moves is `movable`, as
 * the engine is told of a light that moves: its shadow then takes the coarser resolution of a light
 * in motion, not a still one's.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import type { ChartNode, Vec3 } from './chart.ts'
import type { ManyLightsKit, ManyLightsLamp } from './manyLightsKit.ts'

/** The glowing room: its west side the hall's west wall, its other walls its own — the north one
 *  before the crowd, the east one, the south one before the moving bay —, each 4 m high under the
 *  hall's 8, open above. */
export const MANY_LIGHTS_ROOM = {
  ...{ x0: -20, x1: -0.6, z0: -10.6, z1: -0.6, high: 4 },
  /** Each of its walls' two skins, and the cap over a wall's top, deep, metres. */
  ...{ skin: 0.1, cap: 0.02 },
} as const
/** The room's channel of the light groups, which no lamp of the hall is in: whatever lights what
 *  faces into the room comes through the indirect light alone. The lamps that cast no shadow — the
 *  crowd's beside its north wall, the rail's over its south one — would light it through its walls
 *  else, and a dark room would no longer be a defect a person could see. */
const MANY_LIGHTS_ROOM_GROUPS = { channel0: false, channel1: true, channel2: false }

/** The glowing room, its glowing matter and the white things it must light. Each wall is two
 *  skins of 10 cm: the one facing into the room on the room's channel, the other lit as the hall's
 *  walls are, the outer ones meeting at the room's outer corners. A cap of 2 cm on the hall's
 *  channel tops each wall from a millimetre behind its inner face to its outer one, so that its top
 *  reads as one lit surface from above; that millimetre rises with the inner skin, on the room's
 *  channel, so that what the room's eye sees of a wall's top is the room's own. The room's share
 *  of the floor and of the hall's west wall are its own too. */
export function manyLightsGlowRoom(kit: ManyLightsKit) {
  const { geometry } = kit.engine
  const { x0, x1, z0, z1, high, skin, cap } = MANY_LIGHTS_ROOM
  const white = kit.paint('#e4e2dc', 0.85)
  const inside = (node: ChartNode) => {
    node.lightGroups = MANY_LIGHTS_ROOM_GROUPS
    return node
  }
  // The walls, the skin facing into the room first: the north, the south, then the east one; the
  // outer skins of the north and south ones run on past the east one's to close the corner.
  const span = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)] as const
  // A millimetre: the inner face's share of a wall's top.
  const edge = 0.001
  for (const [z, into] of [
    [z1, -skin],
    [z0, skin],
  ] as const) {
    const face = z + into,
      back = face - Math.sign(into) * edge
    inside(kit.slab([x0, x1, 0, high, ...span(z, face)], white))
    kit.slab([x0, x1 + skin, 0, high, ...span(z, z - into)], white)
    inside(kit.slab([x0, x1 - skin + edge, high, high + cap, ...span(face, back)], white))
    kit.slab([x0, x1 + skin, high, high + cap, ...span(back, z - into)], white)
  }
  inside(kit.slab([x1 - skin, x1, 0, high, z0, z1], white))
  kit.slab([x1, x1 + skin, 0, high, z0, z1], white)
  // The east wall's top between the north and south ones', which cover its ends.
  inside(kit.slab([x1 - skin, x1 - skin + edge, high, high + cap, z0 + skin, z1 - skin], white))
  kit.slab(
    [x1 - skin + edge, x1 + skin, high, high + cap, z0 + skin - edge, z1 - skin + edge],
    white,
  )
  // Its floor, and its share of the hall's west wall.
  inside(kit.slab([x0, x1, -0.2, 0, z0, z1], kit.paint('#6e6e6e', 0.7)))
  inside(kit.slab([x0 - 0.2, x0, 0, high, z0, z1], kit.paint('#7c7c7c', 0.85)))
  // Strips along the floor, a cold and a warm one, and a pink one across.
  inside(kit.put(geometry.box(6, 0.03, 0.1), kit.glow('#7fd8ff', 14), [-12, 0.015, -3]))
  inside(kit.put(geometry.box(6, 0.03, 0.1), kit.glow('#ffb060', 14), [-6, 0.015, -8]))
  inside(kit.put(geometry.box(0.1, 0.03, 4), kit.glow('#ff6ad0', 14), [-16, 0.015, -6]))
  // The screen at the back, facing the room.
  inside(kit.put(geometry.box(3.2, 1.8, 0.05), kit.glow('#9db8ff', 3), [-9, 1.6, z0 + 0.15]))
  // The cracked wall: two slabs 2 cm apart, the crack glowing between them.
  const slab = geometry.box(0.2, 3, 2)
  inside(kit.put(slab, white, [-4, 1.5, -6.01]))
  inside(kit.put(slab, white, [-4, 1.5, -3.99]))
  inside(kit.put(geometry.box(0.1, 2.8, 0.02), kit.glow('#fff0c0', 40), [-4.05, 1.5, -5]))
  const things = [
    geometry.sphere(0.5, 32, 16),
    geometry.box(0.8, 0.8, 0.8),
    geometry.cylinder(0.3, 0.3, 1.6, 24),
  ]
  for (let k = 0; k < 6; k++)
    inside(
      kit.put(things[k % 3]!, kit.paint(k % 2 ? '#e8e8e8' : '#c9c4ba', k === 3 ? 0.15 : 0.8), [
        -15 + 2 * k,
        [0.5, 0.4, 0.8][k % 3]!,
        -5 - (k % 2) * 2,
      ]),
    )
}

/** A point lamp of `colour` in a bead, hung, `movable`: it moves; `casts` among the casters. */
function beadLamp(
  kit: ManyLightsKit,
  colour: string,
  candelas: number,
  reach: number,
  casts: boolean,
) {
  const lamp = kit.hang(
    kit.engine.light.point({
      color: colour,
      intensity: candelas,
      intensityUnits: 'candelas',
      distance: reach,
      radius: 0.05,
      mobility: 'movable',
    }),
    casts,
  )
  kit.bead(lamp, 0.05, colour)
  return lamp
}

/** The pillar the lamps orbit, the swinging lamp's pivot, the rail's run. */
const PILLAR: Vec3 = [-14, 0, -15]
const PIVOT: Vec3 = [-7, 6.5, -15]
const ROD = 4
const RAIL = { x0: -19, x1: -1, y: 4.5, z: -12 }
const RAIL_LAMPS = 6

/** The swinging lamp: its rod and shade on a group turning about the pivot, its spot, the boxes
 *  under it. */
function swinging(kit: ManyLightsKit) {
  const { geometry, light, object } = kit.engine
  const swing = object.group()
  swing.position.set(...PIVOT)
  kit.world.scene.add(swing)
  kit.put(
    geometry.cylinder(0.015, 0.015, ROD, 8),
    kit.paint('#a0a0a0', 0.6),
    [0, -ROD / 2, 0],
    swing,
  )
  const shade = kit.put(
    geometry.cylinder(0.08, 0.35, 0.3, 24, 1, true),
    kit.paint('#2a2a2c', 0.4, 1),
    [0, -ROD, 0],
    swing,
  )
  shade.castShadow = false
  const spot = kit.hang(
    light.spot({
      color: '#fff0d8',
      intensity: 160,
      intensityUnits: 'candelas',
      distance: 10,
      radius: 0.04,
      outerConeAngle: 0.7,
      innerConeAngle: 0.45,
      mobility: 'movable',
    }),
    true,
  )
  for (let k = 0; k < 5; k++)
    kit.put(geometry.box(0.5, 0.5 + 0.3 * k, 0.5), kit.paint('#c9c4ba', 0.8), [
      -9 + k,
      0.25 + 0.15 * k,
      -15 + (k % 2) - 0.5,
    ])
  return { swing, spot }
}

/** The rail and its running lamps, the first casting. */
function rail(kit: ManyLightsKit) {
  kit.put(kit.engine.geometry.box(RAIL.x1 - RAIL.x0, 0.08, 0.08), kit.paint('#a0a0a0', 0.6), [
    (RAIL.x0 + RAIL.x1) / 2,
    RAIL.y + 0.1,
    RAIL.z,
  ])
  return Array.from({ length: RAIL_LAMPS }, (_, k) => {
    const lamp = beadLamp(kit, '#ffc890', 10, 5, k === 0)
    lamp.name = `many-lights-runner-${k}`
    return lamp
  })
}

/** Builds what moves and hands back how it moves at `time`, in seconds. */
export function manyLightsMotion(kit: ManyLightsKit) {
  const pillar = kit.engine.geometry.cylinder(0.4, 0.4, 3, 32)
  kit.put(pillar, kit.paint('#d8d4cc', 0.7), [PILLAR[0], 1.5, PILLAR[2]])
  const orbiters = ['#ff4a4a', '#4aff6a', '#4a7aff'].map((colour) =>
    beadLamp(kit, colour, 12, 8, true),
  )
  const { swing, spot } = swinging(kit)
  const runners = rail(kit)
  return (time: number) => {
    for (const [k, lamp] of orbiters.entries()) {
      const turn = 0.6 * time + (k * TAU) / 3
      lamp.position.set(
        PILLAR[0] + 2 * Math.cos(turn),
        1.2 + 0.5 * k,
        PILLAR[2] + 2 * Math.sin(turn),
      )
    }
    const angle = 0.5 * Math.sin(1.4 * time)
    swing.rotation.z = angle
    swingSpot(spot, angle)
    for (const [k, lamp] of runners.entries()) {
      const share = (((time * 0.12 + k / RAIL_LAMPS) % 1) + 1) % 1
      lamp.position.set(RAIL.x0 + share * (RAIL.x1 - RAIL.x0), RAIL.y, RAIL.z)
    }
  }
}

/** The swinging spot at its rod's end at `angle` about z, shining along the rod, away from the
 *  pivot: its place and its target written in the world, the rod's own turn. */
function swingSpot(spot: ManyLightsLamp, angle: number) {
  const [px, py, pz] = PIVOT
  const dx = Math.sin(angle),
    dy = -Math.cos(angle)
  spot.position.set(px + ROD * dx, py + ROD * dy, pz)
  spot.target.position.set(px + (ROD + 3) * dx, py + (ROD + 3) * dy, pz)
}
