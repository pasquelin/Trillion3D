/**
 * The bays of the glass chart that compare and that move (`glass-stack.ts`): three ways of seeing
 * through side by side, and glass in motion — a pane sliding over fine bars, a ball rolling, panes
 * turning till they are seen edge on.
 */
import type { ChartEngine } from './chart.ts'
import {
  glassStackBlended,
  glassStackBoard,
  glassStackPut,
  glassStackTransmissive,
  type GlassStackKit,
  type GlassStackPart,
} from './glassStackGallery.ts'

/** The orange of the three see-throughs, the same in each. */
const ORANGE = '#ff8c1a'
/** The side of the cut-out picture, texels, and its holes: a grid of round holes, `HOLES` a side. */
const SIDE = 128,
  HOLES = 4

/** The cut-out picture: white and opaque, round holes of no alpha on a grid. A picture made by
 *  code, on a page alone (`texture`). */
function holedPicture(texture: NonNullable<ChartEngine['texture']>) {
  const bytes = new Uint8Array(SIDE * SIDE * 4)
  const cell = SIDE / HOLES
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const dx = (x % cell) / cell - 0.5,
        dy = (y % cell) / cell - 0.5
      const open = dx * dx + dy * dy < 0.33 * 0.33
      bytes.set([255, 255, 255, open ? 0 : 255], (y * SIDE + x) * 4)
    }
  return texture.data(bytes, SIDE, SIDE, 'rgba')
}

/** The cut-out pane, 1 by 1.4 m at `at`: the holed picture cut by `alphaTest` where a picture can
 *  be made, else a lattice of bars whose holes are the geometry's own. */
function cutOut({ engine, world }: GlassStackKit, at: readonly [number, number, number]) {
  const { geometry, material, object, texture } = engine
  if (texture) {
    const cut = material.meshStandard({
      color: ORANGE,
      roughness: 0.3,
      map: holedPicture(texture),
      alphaTest: 0.5,
      side: 'double',
    })
    glassStackPut(world.scene, object.mesh(geometry.box(1, 1.4, 0.01), cut), [...at])
    return
  }
  const solid = material.meshStandard({ color: ORANGE, roughness: 0.3 })
  const upright = geometry.box(0.06, 1.4, 0.01),
    rung = geometry.box(1, 0.06, 0.01)
  for (let k = 0; k <= 5; k++)
    glassStackPut(world.scene, object.mesh(upright, solid), [
      at[0] - 0.47 + k * 0.188,
      at[1],
      at[2],
    ])
  for (let k = 0; k <= 7; k++)
    glassStackPut(world.scene, object.mesh(rung, solid), [at[0], at[1] - 0.67 + k * 0.191, at[2]])
}

/** Bay 7, three kinds of see-through side by side in one orange: blended by its opacity, casting
 *  the shadow its opacity asks; transmissive, refracting and tinting what lies behind; cut out,
 *  whole or none at each pixel. Each must read as its kind, its shadow too. */
export function glassStackKinds(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const pane = geometry.box(1, 1.4, 0.01)
  const blended = glassStackBlended(material, ORANGE, 0.5, true)
  const transmissive = glassStackTransmissive(material, {
    tint: '#ffc48a',
    inside: ORANGE,
    reach: 0.05,
  })
  glassStackPut(kit.world.scene, object.mesh(pane, blended), [x - 1.25, 0.85, 0.3])
  glassStackPut(kit.world.scene, object.mesh(pane, transmissive), [x, 0.85, 0.3])
  cutOut(kit, [x + 1.25, 0.85, 0.3])
  return {}
}

/** The ball's radius and how far it rolls either way, metres; the slide's reach. */
const BALL = 0.25
export const GLASS_STACK_ROLL = 1.5,
  GLASS_STACK_SLIDE = 0.55

/** Bay 8, what moves: a clear pane sliding before a board of bars a centimetre apart, which must
 *  neither shimmer nor smear; a solid glass ball rolling to and fro on the floor, its refraction
 *  following it; three panes turning on their axes, two upright and one level, each seen edge on
 *  twice a turn, where its blend must thin to its edge and not flash. */
export function glassStackMoving(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const { scene } = kit.world
  glassStackBoard(kit, [x - 0.9, 0.9, -0.6], [1.8, 1.4], [0.02, 0.008])
  const slider = glassStackPut(
    scene,
    object.mesh(
      geometry.box(0.6, 0.8, 0.012),
      glassStackTransmissive(material, { tint: '#e0f0ff' }),
    ),
    [x - 0.9, 0.9, 0],
  )
  slider.name = 'glassStack.slider'
  const ball = glassStackPut(
    scene,
    object.mesh(
      geometry.sphere(BALL, 64, 32),
      glassStackTransmissive(material, { thickness: 2 * BALL }),
    ),
    [x, BALL, 1.1],
  )
  ball.name = 'glassStack.ball'
  const hues = ['#ff3b30', '#0a84ff', '#30d158']
  const turning = hues.map((hue, k) =>
    glassStackPut(
      scene,
      object.mesh(geometry.box(0.7, 0.7, 0.01), glassStackBlended(material, hue, 0.45)),
      [x + 1.05 + (k % 2) * 0.55, 0.55 + k * 0.5, -0.5 + k * 0.25],
    ),
  )
  return {
    animate(time) {
      slider.position.x = x - 0.9 + GLASS_STACK_SLIDE * Math.sin(time * 0.5)
      const along = GLASS_STACK_ROLL * Math.sin(time * 0.45)
      ball.position.x = x + along
      // Rolling without sliding: the turn is the way gone over the radius.
      ball.rotation.z = -along / BALL
      turning[0]!.rotation.y = time * 0.6
      turning[1]!.rotation.y = -time * 0.35
      turning[2]!.rotation.x = time * 0.5
    },
  }
}
