/**
 * The bays of the glass chart that hold vessels (`glass-stack.ts`): glass inside glass, and the
 * coloured shadows of panes and of the bottles the load lays on the white floor.
 */
import type { ChartEngine } from './chart.ts'
import {
  glassStackBlended,
  glassStackPlinth,
  glassStackPut,
  glassStackTransmissive,
  type GlassStackKit,
  type GlassStackPart,
} from './glassStackGallery.ts'
import { shownNodes } from './room.ts'

/** A bottle's profile, radius and height in metres, from the middle of its foot round to the
 *  middle of its stopper: 0.32 m tall. */
const BOTTLE = [
  [0, 0],
  [0.07, 0],
  [0.075, 0.01],
  [0.075, 0.19],
  [0.06, 0.23],
  [0.025, 0.26],
  [0.022, 0.32],
  [0, 0.32],
] as const
/** A tumbler's profile: its outer wall up to the rim, its inner wall down to a thick foot. */
const TUMBLER = [
  [0, 0],
  [0.15, 0],
  [0.17, 0.5],
  [0.155, 0.5],
  [0.135, 0.04],
  [0, 0.04],
] as const

/** A bottle `scale` times the size of `BOTTLE`, its foot at its origin. */
export const glassStackBottle = (geometry: ChartEngine['geometry'], scale: number) =>
  geometry.lathe(
    BOTTLE.map(([r, y]) => [r * scale, y * scale] as const),
    48,
  )

/** The bottles the load lays. */
export const glassStackBottles = (load: number) => 2 * load

/** Bay 5, one inside another, each on a plinth: a thick tumbler holding a red liquid that bends
 *  less than its glass; a coloured ball inside a ball of glass; a green bottle with a red block
 *  inside. What lies inside must be seen through both surfaces, tinted by both. */
export function glassStackNested(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const { scene } = kit.world
  const glass = glassStackTransmissive(material, { thickness: 0.03, side: 'double' })
  const liquid = glassStackTransmissive(material, {
    tint: '#ff9a9a',
    ior: 1.33,
    thickness: 0.28,
    inside: '#d01020',
    reach: 0.15,
  })
  for (const at of [-1.3, 0, 1.3]) glassStackPlinth(kit, x + at, 0.3)
  glassStackPut(scene, object.mesh(geometry.lathe(TUMBLER, 64), glass), [x - 1.3, 0.5, 0.3])
  glassStackPut(scene, object.mesh(geometry.cylinder(0.142, 0.134, 0.26, 48), liquid), [
    x - 1.3,
    0.67,
    0.3,
  ])
  const outer = glassStackTransmissive(material, { thickness: 0.6 })
  const inner = glassStackTransmissive(material, {
    tint: '#ffd27a',
    thickness: 0.26,
    inside: '#e08a00',
    reach: 0.2,
  })
  glassStackPut(scene, object.mesh(geometry.sphere(0.3, 64, 32), outer), [x, 0.8, 0.3])
  glassStackPut(scene, object.mesh(geometry.sphere(0.13, 48, 24), inner), [x, 0.8, 0.3])
  const green = glassStackTransmissive(material, {
    tint: '#b8f0c0',
    thickness: 0.3,
    inside: '#2f9a48',
    reach: 0.4,
  })
  glassStackPut(scene, object.mesh(glassStackBottle(geometry, 2), green), [x + 1.3, 0.5, 0.3])
  const block = material.meshStandard({ color: '#e8261e', roughness: 0.4 })
  glassStackPut(
    scene,
    object.mesh(geometry.box(0.09, 0.09, 0.09), block),
    [x + 1.3, 0.64, 0.3],
    [0.5, 0.7, 0],
  )
  return {}
}

/** The hues of the shadows' bay. */
const HUES = ['#e8261e', '#f2c40c', '#1fa83a', '#1d4fd8']

/** The two glasses of each hue: blended asking for its shadow, and transmissive tinted inside. */
const glassesOf = (material: ChartEngine['material']) =>
  HUES.map((hue) => [
    glassStackBlended(material, hue, 0.55, true),
    glassStackTransmissive(material, { tint: hue, thickness: 0.02, inside: hue, reach: 0.05 }),
  ])

/** Bay 6, coloured shadows: a row of upright coloured panes, blended and transmissive in turn, each
 *  hue twice side by side, once in each glass; and before them the bottles the load lays in rows,
 *  on the white floor in the sun. Each shadow must take its glass's colour, a dark core where a
 *  bottle's walls are crossed twice, and a hue's two shadows tell its two glasses apart. */
export function glassStackShadows(kit: GlassStackKit, x: number): GlassStackPart {
  const { geometry, material, object } = kit.engine
  const glasses = glassesOf(material)
  const pane = geometry.box(0.55, 0.8, 0.01)
  for (let k = 0; k < 2 * HUES.length; k++) {
    const node = object.mesh(pane, glasses[k >> 1]![k % 2]!)
    node.name = 'glassStack.shadowPane'
    node.castShadow = true
    glassStackPut(
      kit.world.scene,
      node,
      [x + (k - 3.5) * 0.55, 0.42, -0.4],
      [0, 0.25 * (k - 3.5), 0],
    )
  }
  const shape = glassStackBottle(geometry, 1)
  // Eight bottles a row, the rows coming forward; the hue and the kind turn with the rank.
  const bottles = shownNodes(kit.world.scene, (k) => {
    const bottle = object.mesh(shape, glasses[k % HUES.length]![Math.floor(k / HUES.length) % 2]!)
    bottle.name = 'glassStack.bottle'
    bottle.castShadow = true
    bottle.position.set(x + ((k % 8) - 3.5) * 0.48, 0, 0.7 + Math.floor(k / 8) * 0.5)
    return bottle
  })
  return { lay: (load) => bottles.show(glassStackBottles(load)) }
}
