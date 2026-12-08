/**
 * The bays of the glass chart where layers meet (`glass-stack.ts`): the stack of panes the load
 * deepens, the surfaces that cross, the frosted panes over bars that lean away, glass thick and
 * thin. Each says why it is hard where it is built.
 */
import { lerp } from '../../../packages/math/src/scalar/reals.ts'
import {
  glassStackBlended,
  glassStackBoard,
  glassStackHash,
  glassStackPlinth,
  glassStackPut,
  glassStackTransmissive,
  type GlassStackKit,
  type GlassStackPart,
} from './glassStackGallery.ts'
import { shownNodes } from './room.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'

/** The tints of the stack and of the crossing spheres: a clear pane, then the hues. */
const TINTS = ['#ffffff', '#ff3b30', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2']
/** Where the stack starts and ends along z, and how far its panes step aside, all of them. */
const STACK_NEAR = 1.4,
  STACK_FAR = -1.6,
  STACK_STEP = 0.7

/** The panes of the stack the load lays: two at the least, three more a step of load. */
export const glassStackPanes = (load: number) => 2 + 3 * load
/** The crossing spheres the load lays. */
export const glassStackSpheres = (load: number) => 3 * load

/** Bay 1, the stack: panes one behind another over the same pixels, clear and coloured, blended
 *  and transmissive mixed, both faces drawn. Each must add its tint in its order from either side;
 *  every step of load adds three layers to the pixels of its middle. The panes step aside, all of
 *  them by `STACK_STEP`, so that their edges count the layers: one at the left edge, all in the
 *  middle. */
export function glassStackStack(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const blends = TINTS.map((tint, k) => glassStackBlended(material, tint, k === 0 ? 0.18 : 0.32))
  const clear = glassStackTransmissive(material, { tint: '#e8f4ff', side: 'double' })
  const shape = geometry.box(1.4, 1.6, 0.012)
  const panes = shownNodes(kit.world.scene, (k) => {
    const pane = object.mesh(shape, k % 4 === 3 ? clear : blends[k % TINTS.length]!)
    pane.name = 'glassStack.pane'
    return pane
  })
  return {
    lay(load) {
      const count = glassStackPanes(load)
      panes.show(count)
      for (const [k, pane] of panes.nodes.slice(0, count).entries()) {
        const u = k / (count - 1)
        pane.position.set(x - STACK_STEP / 2 + u * STACK_STEP, 1.25, lerp(STACK_NEAR, STACK_FAR, u))
      }
    },
  }
}

/** Bay 2, surfaces that cross: three coloured planes through one another along the three axes,
 *  whose order changes inside each of them, which no order of whole objects gives; and spheres the
 *  load lays, blended, passing through each other and through a pane that cuts them, both of the
 *  sphere's faces drawn back then front. Only an order kept for each pixel draws them right. */
export function glassStackCrossing(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const { scene } = kit.world
  const plane = geometry.plane(1.4, 1.4)
  const hues = ['#ff3b30', '#30d158', '#0a84ff']
  const turns = [
    [0, 0, 0],
    [0, HALF_PI, 0],
    [HALF_PI, 0, 0],
  ] as const
  for (const [k, turn] of turns.entries())
    glassStackPut(
      scene,
      object.mesh(plane, glassStackBlended(material, hues[k]!, 0.45)),
      [x - 1, 1.3, 0.2],
      [...turn],
    )
  glassStackPut(
    scene,
    object.mesh(geometry.box(1.8, 1.4, 0.01), glassStackBlended(material, '#bfe9ff', 0.3)),
    [x + 1.05, 1.1, 0],
  )
  const ball = geometry.sphere(0.22, 40, 20)
  const skins = TINTS.slice(1).map((tint) => {
    const skin = glassStackBlended(material, tint, 0.4)
    skin.twoSidedPasses = true
    return skin
  })
  // Each sphere's swing, four numbers made with it: where it hangs (x, y), its pace and its phase.
  const swings: number[] = []
  const spheres = shownNodes(kit.world.scene, (k) => {
    const sphere = object.mesh(ball, skins[k % skins.length]!)
    sphere.name = 'glassStack.sphere'
    swings.push(
      x + 1.05 + (glassStackHash(k, 1) - 0.5) * 1.5,
      0.55 + glassStackHash(k, 2) * 1.1,
      0.4 + 0.5 * glassStackHash(k, 3),
      6.28 * glassStackHash(k, 4),
    )
    return sphere
  })
  return {
    lay: (load) => spheres.show(glassStackSpheres(load)),
    // Each sphere swings along z through the pane at its own pace: pure in the time.
    animate(time) {
      for (let k = 0; k < spheres.count; k++) {
        const at = 4 * k
        const swing = 0.35 * Math.sin(time * swings[at + 2]! + swings[at + 3]!)
        spheres.nodes[k]!.position.set(swings[at]!, swings[at + 1]!, swing)
      }
    },
  }
}

/** The roughness of the frosted panes, left to right. */
const FROST = [0, 0.08, 0.2, 0.35, 0.55, 0.8]

/** Bay 3, frosted glass: six panes whose roughness climbs, over black bars on a board that leans
 *  away behind them — a few centimetres behind their foot, more than a metre behind their head —,
 *  the wall's bars past it. The blur must grow with the roughness and with the distance to what
 *  lies behind, and stay sharp on the clear pane. */
export function glassStackFrosted(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const pane = geometry.box(0.6, 1.2, 0.01)
  for (const [k, roughness] of FROST.entries()) {
    const glass = glassStackTransmissive(material, { roughness })
    glassStackPut(kit.world.scene, object.mesh(pane, glass), [x + (k - 2.5) * 0.66, 0.75, 0.45])
  }
  glassStackBoard(kit, [x, 0.8, -0.25], [4.2, 1.9], [0.06, 0.02], [-0.7, 0, 0])
  return {}
}

/** Bay 4, thick and thin, each on a plinth before a board of level bars, a red rail over them and
 *  a blue one under: a solid glass ball, which turns the bars and the rails over; a hollow bubble,
 *  its two thin faces drawn, which does not; a thick slab, which shifts them; a thin sheet, which
 *  leaves them where they are. */
export function glassStackThick(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const { scene } = kit.world
  const ball = glassStackTransmissive(material, { thickness: 0.6 })
  const bubble = glassStackTransmissive(material, { thickness: 0.004, side: 'double' })
  bubble.twoSidedPasses = true
  const slab = glassStackTransmissive(material, { thickness: 0.25, inside: '#d6f2ea', reach: 1.5 })
  const sheet = glassStackTransmissive(material, { thickness: 0.004 })
  const round = geometry.sphere(0.3, 64, 32)
  const shapes = [
    [round, ball],
    [round, bubble],
    [geometry.box(0.5, 0.6, 0.25), slab],
    [geometry.box(0.5, 0.6, 0.004), sheet],
  ] as const
  // Each stands on its plinth, its middle 0.3 m over the plinth's top.
  for (const [k, [shape, glass]] of shapes.entries()) {
    const at = x + (k - 1.5) * 1.05
    glassStackPlinth(kit, at, 0.3)
    glassStackPut(scene, object.mesh(shape, glass), [at, 0.8, 0.3])
  }
  glassStackBoard(kit, [x, 0.95, -0.9], [1.1, 4.2], [0.08, 0.035], [0, 0, HALF_PI])
  const rail = geometry.box(4.2, 0.08, 0.02)
  for (const [y, color] of [
    [1.42, '#e8261e'],
    [0.48, '#1d4fd8'],
  ] as const)
    glassStackPut(scene, object.mesh(rail, material.meshStandard({ color, roughness: 0.6 })), [
      x,
      y,
      -0.86,
    ])
  return {}
}
