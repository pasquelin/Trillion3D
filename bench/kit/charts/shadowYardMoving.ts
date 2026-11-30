/**
 * The shadow yard's movers (`shadow-yard.ts`, bay 8): what takes pages of the shadow maps' cache
 * away. A ring of blocks walking round, a four-blade fan turning broadside to the sun, a gate
 * swinging on its hinge, a block that bobs, each casting on still ground: the pages its old shadow
 * and its new one fall in are drawn again every image, and none elsewhere — a cache that throws
 * more redraws the yard, one that throws less leaves a shadow where a block no longer is. Every
 * mover is `movable`, its shadow kept in the maps' dynamic layer. The load adds blocks to the ring,
 * a ring of 24 at a time, each ring wider and walking the other way.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import type { Vec3 } from './chart.ts'
import { shownNodes } from './room.ts'
import type { Bay, YardKit, YardNode } from './shadowYardKit.ts'

/** The blocks a load adds to the ring. */
export const BLOCKS_PER_LOAD = 6
/** The middle of the ring, on the ground. */
export const RING_CENTRE: Vec3 = [13, 0, 4]
/** The blocks of one ring; the first ring's radius and how much wider each next one is, metres; how
 *  fast the rings walk round, radians a second. */
const PER_RING = 24,
  RADIUS = 2,
  WIDER = 1.3,
  WALK = 0.35
/** Where the fan's hub, the gate's hinge and the bobbing block stand. */
export const FAN_AT: Vec3 = [3, 2.4, 10.5]
export const HINGE_AT: Vec3 = [3, 0, -3]
export const BOB_AT: Vec3 = [3, 0.9, 3.5]

/** Where block `k` of the ring stands at `time` seconds: its place on its ring, turned to face its
 *  way. */
export function ringPlace(k: number, time: number): { at: Vec3; yaw: number } {
  const ring = Math.floor(k / PER_RING)
  const way = ring % 2 === 0 ? 1 : -1
  const angle = ((k % PER_RING) / PER_RING) * TAU + way * WALK * time
  const radius = RADIUS + ring * WIDER
  return {
    at: [RING_CENTRE[0] + radius * Math.cos(angle), 0.4, RING_CENTRE[2] + radius * Math.sin(angle)],
    yaw: -angle,
  }
}

/** The fan's turn, the gate's swing and the block's height at `time` seconds. */
export const fanTurn = (time: number) => 1.6 * time
export const gateSwing = (time: number) => 1.1 * Math.sin(0.7 * time)
export const bobHeight = (time: number) => BOB_AT[1] + 0.6 * Math.sin(1.3 * time)

/** `node` made a mover: its shadow in the maps' dynamic layer. */
function moving<N extends YardNode>(node: N) {
  node.mobility = 'movable'
  return node
}

/** The fan: a mast and a hub of four blades turning about x, broadside to the sun. */
function fan(kit: YardKit) {
  const { object } = kit.engine
  const steel = kit.paint('#7b8086', 0.5)
  kit.block([0.1, FAN_AT[1], 0.1], steel, [FAN_AT[0] + 0.12, FAN_AT[1] / 2, FAN_AT[2]])
  const hub = moving(kit.place(object.group(), FAN_AT))
  for (let k = 0; k < 4; k++) {
    const arm = kit.place(object.group(), [0, 0, 0], [(k * TAU) / 4, 0, 0], hub)
    moving(kit.block([0.03, 1.1, 0.22], steel, [0, 0.62, 0], [0, 0, 0], arm))
  }
  return hub
}

/** The gate: a post, and a panel of slats 1.6 m wide hung on it. */
function gate(kit: YardKit) {
  const { object } = kit.engine
  const wood = kit.paint('#a88f6c')
  kit.block([0.1, 1.6, 0.1], wood, [HINGE_AT[0], 0.8, HINGE_AT[2] - 0.06])
  const leaf = moving(kit.place(object.group(), HINGE_AT))
  for (let k = 0; k < 8; k++)
    moving(kit.block([0.04, 1.3, 0.12], wood, [0, 0.75, 0.1 + k * 0.2], [0, 0, 0], leaf))
  for (const y of [0.3, 1.2])
    moving(kit.block([0.05, 0.08, 1.6], wood, [0.04, y, 0.8], [0, 0, 0], leaf))
  return leaf
}

/** The movers and the ring a load fills. */
export function shadowYardMoving(kit: YardKit): Bay {
  const { world } = kit
  const orange = kit.paint('#d9822b', 0.6)
  const ring = shownNodes(world, () => {
    const block = moving(kit.engine.object.mesh(kit.unit, orange))
    block.scale.set(0.5, 0.8, 0.5)
    return block
  })
  const hub = fan(kit)
  const leaf = gate(kit)
  const bob = moving(kit.block([0.6, 0.6, 0.6], kit.paint('#4a7fc1', 0.5), BOB_AT))
  return {
    lay: (load) => ring.show(load * BLOCKS_PER_LOAD),
    animate(time) {
      for (let k = 0; k < ring.count; k++) {
        const { at, yaw } = ringPlace(k, time)
        const block = ring.nodes[k]!
        block.position.set(...at)
        block.rotation.y = yaw
      }
      hub.rotation.x = fanTurn(time)
      leaf.rotation.y = gateSwing(time)
      bob.position.y = bobHeight(time)
    },
  }
}
