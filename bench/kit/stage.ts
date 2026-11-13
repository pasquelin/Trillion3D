/**
 * The room a site example stages one feature in, as the site's kit builds it
 * (`site/examples/kit/stage.ts`), so that a page the bench plays holds the world it holds in a
 * browser: the same floor, wall, sun and sky light, built with the engine families the page hands in.
 */
import type * as Engine from '../../packages/sdk-browser/src/index.ts'

/** The engine families `K` the page hands in, as it imports them. */
type Families<K extends keyof typeof Engine> = Pick<typeof Engine, K>

/** A stage's size, metres: its floor's `width` (x) and `depth` (z), its back wall's `height`; and
 *  its `daylight`, the share of its sun's and sky's light it is given, 1 unset. */
interface StageSize {
  width?: number
  depth?: number
  height?: number
  daylight?: number
}

/** Texels of one metre of the floor's grid. */
const TILE = 128

/** One metre of the floor: grey tiles of 25 cm, a darker line on each metre's edge. */
function gridTexels() {
  const texels = new Uint8Array(TILE * TILE * 4)
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const metre = x < 2 || y < 2,
        quarter = x % (TILE / 4) === 0 || y % (TILE / 4) === 0
      const value = metre ? 92 : quarter ? 128 : 150
      texels.set([value, value, value + 6, 255], (y * TILE + x) * 4)
    }
  return texels
}

/**
 * A room built for one feature: a floor of grey tiles with a line every metre, a pale back wall
 * behind the subject, a sun that casts its shadows and a sky's light. The floor's top is at 0 and
 * its middle at the origin; the wall stands at its back (−z). Both are solid, static bodies.
 */
export function stage(
  world: Pick<Engine.World, 'scene'>,
  engine: Families<'geometry' | 'light' | 'material' | 'math' | 'object' | 'texture' | 'wrap'>,
  { width = 14, depth = 10, height = 5, daylight = 1 }: StageSize = {},
) {
  const { geometry, light, material, math, object, texture, wrap } = engine
  const grid = texture.data(gridTexels(), TILE, TILE, 'rgba')
  grid.colorSpace = 'srgb'
  grid.wrap = wrap.repeat
  grid.repeat.set(width, depth)
  const floor = object.mesh(
    geometry.box(width, 0.2, depth),
    material.meshStandard({ map: grid, roughness: 0.85, physics: 'stone' }),
  )
  floor.position.y = -0.1
  floor.physics = 'static'
  const wall = object.mesh(
    geometry.box(width, height, 0.2),
    material.meshStandard({ color: '#d8d3ca', roughness: 0.9, physics: 'stone' }),
  )
  wall.position.set(0, height / 2, -depth / 2 - 0.1)
  wall.physics = 'static'
  world.scene.background = math.color('#cfd6de')
  world.scene.sky = { atmosphere: false, sun: false, skyLight: false, clouds: false }
  const sun = light.directional({
    color: '#fff3e0',
    intensity: 3 * daylight,
    castShadow: true,
    position: [-4, 9, 7],
  })
  world.scene.add(
    floor,
    wall,
    sun,
    light.hemisphere({ color: '#e4ecff', groundColor: '#6b6660', intensity: 1.3 * daylight }),
  )
  return { floor, wall }
}
