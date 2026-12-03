/**
 * MATERIAL WALL (#1604): the engine's materials and surfaces, all at once. A studio with a long wall
 * of twelve bays on two tiers, each bay a grid that varies two parameters of one family of the
 * surface, every cell wearing a material of its own: the count of distinct materials on the screen
 * is what loads the material pass — its bins, its classes, its records — and every case known to
 * break a surface model stands beside the others. Lower tier, the lobes (`materialWallLobes.ts`):
 * 1, roughness against metalness; 2, a clear coat's strength against its roughness over a rough
 * red base; 3, a sheen's colour against its roughness on a dark cloth; 4, anisotropy's strength
 * against its rotation on brushed discs and spheres; 5, iridescence's thickness against its index
 * on a dielectric and a metal — not drawn, the engine having no thin-film lobe, which the world
 * says by name; 6, transmission's index against its thickness and its attenuation's colour, each
 * sphere before a striped card. Upper tier, matter (`materialWallMatter.ts`): 7, leaves and
 * subsurface-profile blocks lit from behind; 8, strips whose emissive strength climbs by decades
 * to a thousand, which must bloom without clipping to white; 9, the furnace, white spheres from
 * mirror to matte in a closed box whose walls glow evenly and which no lamp reaches — a surface
 * that keeps and loses no energy vanishes into its wall; 10, plates of fine sharp bumps and fine
 * grooves of geometry, glossy, whose highlight must widen with distance, never sparkle; 11,
 * perforated sheets — an alpha test of a picture made by code, or holes of geometry without one —
 * and leaves lit from both sides; 12, spheres wearing maps made by code where the page hands
 * `texture`, plain colours without. Each bay's header says why it is hard.
 *
 * The light: one neutral key light, a sun that travels slowly across the wall so that highlights
 * cross every sphere; a rectangular panel above the camera, whose reflection shows a highlight's
 * shape on every smooth surface; a blue rim light grazing the wall from its left end; a sky light;
 * and behind each open bay a warm lamp that shines through subsurface matter (`transmission`). The
 * stage is the room's (`stage`): no sky drawn, a fixed exposure, which the furnace needs to be read
 * against its wall. No quality setting is set: every pass runs at the preset's value.
 *
 * The stations: the whole wall; close on shelf 1, the classic grid; close and from the side on
 * shelf 6, where the stripes bend; close on shelf 8, the glow; a cut into the furnace, the camera
 * inside its box, and a cut out; close on shelf 10, the relief seen near; along the wall at a
 * grazing angle, where the far sections repeat; far back, the wall small, where the bumps and
 * grooves fall many to a pixel. Between shelf 10 and the view along the wall the eye passes a point
 * it does not stand at, out before the furnace's box, so that no glide carries it through it: a
 * station of the list, stood at for no time.
 *
 * The load multiplies the density of every grid, from 3 by 3 to 9 by 9 cells a bay — as many
 * spheres as a shelf holds, each with its own material —, then the sections of the wall repeated
 * along it, one more a step, six at the most: from 108 materials to near six thousand.
 */
import { TAU } from '../../../packages/math/src/constants.ts'
import type { ChartEngine, ChartWorld, Vec3 } from './chart.ts'
import { hardChart, type Station } from './hard.ts'
import { stage } from './room.ts'
import { materialWallBayAt, materialWallKit, materialWallLaid } from './materialWallLay.ts'

/** The wall's middle, which the key light and the panel aim at. */
const MIDDLE: Vec3 = [0, 3.1, 0]
/** The seconds the key light takes to cross the wall and come back, and how far it swings either
 *  side of the wall's normal, radians. */
const SWEEP_SECONDS = 48
const SWING = 0.9

/** Where the key light stands at `time`: on a circle 14 m round the wall's middle, 10 m up,
 *  swinging from the left to the right and back. */
export function materialWallKeyAt(time: number): Vec3 {
  const angle = SWING * Math.sin((TAU * time) / SWEEP_SECONDS)
  return [MIDDLE[0] + 14 * Math.sin(angle), 10, 14 * Math.cos(angle)]
}

/** The eye before bay `b`'s grid, `out` metres from it and `aside` to its right. */
const before = (b: number, out: number, aside = 0, up = 0): Vec3 => {
  const [x, y] = materialWallBayAt(b)
  return [x + aside, y + up, out]
}
const at = materialWallBayAt

export const MATERIAL_WALL_STATIONS: readonly Station[] = [
  { eye: [0, 3.1, 15], target: MIDDLE, fov: 42 },
  { eye: before(0, 3.4, 0.6, 0.3), target: at(0) },
  { eye: before(5, 2.6, 1.1, 0.2), target: at(5), fov: 48 },
  // A cut into the furnace's box, and out of it: a glide would cross its wall.
  { eye: before(7, 4.2, 0, -0.2), target: at(7), glide: 0 },
  { eye: before(8, 1.55), target: at(8), fov: 80, stand: 6, glide: 0 },
  { eye: before(9, 1.6, 0, -0.1), target: at(9), fov: 50 },
  // Out before the furnace's box, not through it, on the way along the wall.
  { eye: [0.8, 3.4, 2.8], target: [10, 2.6, -0.2], fov: 47, stand: 0 },
  { eye: [-12.5, 1.5, 1.4], target: [10, 2.6, -0.2], fov: 45 },
  { eye: [0, 3.4, 65], target: [1.4, 3.6, 0], fov: 12 },
]

/** The studio round the wall: a floor long and deep enough for the far station and every section, a
 *  dark wall behind the bays. */
function studio(world: ChartWorld, { geometry, material, object }: ChartEngine) {
  const floor = object.mesh(
    geometry.box(260, 0.2, 90),
    material.meshStandard({ color: 0x3a3c40, roughness: 0.8 }),
  )
  floor.position.set(40, -0.1, 25)
  const wall = object.mesh(
    geometry.box(260, 8, 0.2),
    material.meshStandard({ color: 0x24262a, roughness: 0.9 }),
  )
  wall.position.set(40, 4, -2.7)
  world.scene.add(floor, wall)
}

/** The studio's lights; the key's place written by `animate`. */
function lights(world: ChartWorld, { light }: ChartEngine) {
  const key = light.directional({
    color: '#ffffff',
    intensity: 3,
    castShadow: true,
    mobility: 'movable',
    target: MIDDLE,
  })
  key.position.set(...materialWallKeyAt(0))
  const panel = light.rectArea({
    color: '#ffffff',
    intensity: 6,
    intensityUnits: 'nits',
    width: 6,
    height: 1.2,
    position: [0, 7.5, 7],
    castShadow: false,
  })
  panel.lookAt(...MIDDLE)
  const rim = light.spot({
    color: '#3f9dff',
    intensity: 160,
    intensityUnits: 'candelas',
    position: [-14, 6.5, 2.5],
    target: [6, 3, -0.5],
    outerConeAngle: 0.5,
    innerConeAngle: 0.3,
    castShadow: false,
  })
  const sky = light.hemisphere({ color: '#b9c8e0', groundColor: '#4a4038', intensity: 0.6 })
  world.scene.add(key, panel, rim, sky)
  return key
}

export const materialWall = hardChart({
  id: 'material-wall',
  title: 'Materials: a wall of every surface',
  shows:
    'A wall of twelve shelves, each a grid that varies two parameters of a surface, every sphere wearing its own material. A key light crosses it slowly, a panel shows its shape in each highlight, and a white furnace holds spheres from mirror to matte.',
  right:
    'Each grid changes evenly from corner to corner, highlights keep the panel’s shape, glows bloom without turning flat white, and far plates never sparkle. In the furnace every white sphere vanishes into its wall.',
  stations: MATERIAL_WALL_STATIONS,
  load: [1, 12, 4],
  build(world, engine) {
    stage(world, engine.math, '#1d1f23')
    studio(world, engine)
    const key = lights(world, engine)
    const casting = [key]
    // Each open bay's lamp shines through the subsurface matter it shadows, and casts as the key
    // does when a new section makes it.
    const backlight = () => {
      const lamp = engine.light.point({
        color: '#ffd29a',
        intensity: 4,
        intensityUnits: 'candelas',
        distance: 5,
        castShadow: key.castShadow,
        transmission: true,
      })
      casting.push(lamp)
      return lamp
    }
    const lay = materialWallLaid(materialWallKit(engine), world.scene, backlight)
    return {
      lights: casting,
      lay,
      animate: (time) => key.position.set(...materialWallKeyAt(time)),
    }
  },
})
