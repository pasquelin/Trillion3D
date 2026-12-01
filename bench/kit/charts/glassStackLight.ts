/**
 * The bays of the glass chart where glass meets other light (`glass-stack.ts`): mirrors that show
 * glass and stand behind it, and glowing things and a bright lamp seen through glass.
 */
import {
  GLASS_STACK_WALL_Z,
  glassStackBlended,
  glassStackPlinth,
  glassStackPut,
  glassStackTransmissive,
  type GlassStackKit,
} from './glassStackGallery.ts'
import { glassStackBottle } from './glassStackVessels.ts'

/** A mirror's thickness, metres; the face of the wall's mirror along z, its slab's centre 5 cm off
 *  the wall. */
const MIRROR = 0.04
export const GLASS_STACK_MIRROR_Z = GLASS_STACK_WALL_Z + 0.05 + MIRROR / 2

/** A mirror of `width` by `height` metres: a polished metal slab. */
const mirrorOf = ({ engine }: GlassStackKit, width: number, height: number) =>
  engine.object.mesh(
    engine.geometry.box(width, height, MIRROR),
    engine.material.meshStandard({ color: '#f4f4f4', metalness: 1, roughness: 0.02 }),
  )

/** Bay 9, glass and mirrors: a mirror on the wall with glass before it — a solid ball on a plinth,
 *  a blended pane at an angle, a bottle —, and a mirror standing aside, turned toward them. Each
 *  glass must show in each mirror as it is seen directly, its tint and its refraction, and what
 *  the wall's mirror shows must be seen through the glass before it. */
export function glassStackMirrors(kit: GlassStackKit, x: number) {
  const { geometry, material, object } = kit.engine
  const { scene } = kit.world
  const wall = glassStackPut(scene, mirrorOf(kit, 3.4, 2.4), [x, 1.4, GLASS_STACK_WALL_Z + 0.05])
  wall.name = 'glassStack.mirror'
  glassStackPut(scene, mirrorOf(kit, 1.2, 1.8), [x + 1.9, 0.95, 0.9], [0, -0.75, 0])
  glassStackPlinth(kit, x - 0.9, 0)
  const ball = glassStackTransmissive(material, { thickness: 0.5, inside: '#cfe8ff', reach: 1 })
  glassStackPut(scene, object.mesh(geometry.sphere(0.25, 64, 32), ball), [x - 0.9, 0.75, 0])
  const pane = glassStackBlended(material, '#bf5af2', 0.4)
  glassStackPut(
    scene,
    object.mesh(geometry.box(0.8, 1.1, 0.01), pane),
    [x + 0.1, 0.6, 0.5],
    [0, 0.5, 0],
  )
  const amber = glassStackTransmissive(material, {
    tint: '#ffd9a0',
    thickness: 0.2,
    inside: '#c06000',
    reach: 0.3,
  })
  glassStackPut(scene, object.mesh(glassStackBottle(geometry, 2), amber), [x + 0.9, 0, 0.2])
}

/** The glowing bars' colours and their strength: far over the white of the sunlit wall, so they
 *  bloom. */
const GLOWS = ['#18d8ff', '#ff7a18', '#ffffff']
const GLOW_STRENGTH = 14

/** Bay 10, glowing things behind glass and glass before a lamp: three emissive bars, each half
 *  covered by a glass — a blended magenta pane, a transmissive green one, a frosted one —; and a
 *  lamp, a bright bulb in a glass globe, a clear pane before it. The glow must pass each glass
 *  tinted by it, spread by the frost, and bloom past its edges; the lamp lights the floor through
 *  its globe. Hands back the lamp, whose shadows the chart's switch turns. */
export function glassStackGlow(kit: GlassStackKit, x: number) {
  const { geometry, light, material, object } = kit.engine
  const { scene } = kit.world
  const bar = geometry.box(0.08, 1.6, 0.08)
  const covers = [
    glassStackBlended(material, '#ff2bd6', 0.45),
    glassStackTransmissive(material, { tint: '#7dff9a', inside: '#20c040', reach: 0.05 }),
    glassStackTransmissive(material, { roughness: 0.45 }),
  ]
  const cover = geometry.box(0.5, 0.8, 0.01)
  for (const [k, color] of GLOWS.entries()) {
    const glow = material.meshStandard({
      color: '#000000',
      emissive: color,
      emissiveIntensity: GLOW_STRENGTH,
    })
    const at = x - 1.6 + k * 0.7
    glassStackPut(scene, object.mesh(bar, glow), [at, 0.85, -0.9])
    glassStackPut(scene, object.mesh(cover, covers[k]!), [at, 0.5, -0.4])
  }
  const lampAt = [x + 1.3, 1.0, -0.6] as const
  const bulb = material.meshStandard({
    color: '#000000',
    emissive: '#fff2d6',
    emissiveIntensity: 40,
  })
  const filament = glassStackPut(scene, object.mesh(geometry.sphere(0.05, 24, 12), bulb), [
    ...lampAt,
  ])
  const globe = glassStackTransmissive(material, { thickness: 0.004, side: 'double' })
  globe.twoSidedPasses = true
  const shell = glassStackPut(scene, object.mesh(geometry.sphere(0.2, 48, 24), globe), [...lampAt])
  // The bulb and its globe stand in the lamp's light: they cast none, or the lamp lights nothing.
  filament.castShadow = shell.castShadow = false
  const clear = glassStackTransmissive(material, { thickness: 0.02 })
  glassStackPut(scene, object.mesh(geometry.box(0.9, 1.1, 0.02), clear), [x + 1.3, 0.85, 0])
  const lamp = light.point({
    color: '#fff2d6',
    intensity: 30,
    intensityUnits: 'candelas',
    distance: 8,
    castShadow: true,
    position: [...lampAt],
  })
  scene.add(lamp)
  return { lamp }
}
