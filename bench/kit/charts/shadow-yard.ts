/**
 * SHADOW YARD (#1604): the engine's shadows put in difficulty, all in one world — the sun's paged
 * shadow maps and their cache of pages, its contact shadows, the maps of local lights that cast —
 * with every pass on at the quality preset's value and no isolation. An open yard a kilometre deep
 * under a low sun ten degrees over the ground, in the engine's sky: the air and its sky light, no
 * cloud, the yard's own sun the air's (`atmosphereSunIndex`). Every shadow of the sun runs east, +x,
 * long; each bay stands at the west of its own ground, its shadows laid on still ground beside it.
 *
 * The bays, west to east:
 * 1. Thin casters (`shadowYardThin.ts`): a wire grid, a chain-link fence, a picket fence, rods from
 *    2 cm down to 2 mm and a cloud of 1200 leaves, broadside to the sun: shadows thinner than a
 *    texel, which break into dashes, grey into a band or vanish.
 * 2. Contact to the far end (`shadowYardFar.ts`): bolts and pebbles of 1 to 3 cm at the foot of a
 *    colonnade of 167 columns a kilometre long, its shadows crossing the ground all the way: the
 *    sun's contact shadow and finest pages, and its coarsest ones, in one image.
 * 3. A low sun on long ground (`shadowYardFar.ts`): a post and a box whose shadows stretch thirty
 *    and ten metres over ground nearly parallel to the light, a texel drawn long across it.
 * 4. The terminator, 5. acne, detached shadows and leaks, 7. coloured glass and 10. curved on curved
 *    (`shadowYardSurfaces.ts`): spheres of 8, 12 and 24 segments at a grazing angle; slabs at 1 to
 *    45 degrees to the light, a box flush on the ground, a wall a centimetre off it, a thin-walled
 *    shed that must stay dark inside; panes of rising opacity over a white floor; a torus knot over
 *    a sphere over a grid of bars.
 * 8. What moves (`shadowYardMoving.ts`): a ring of blocks walking round, a fan, a gate, a bobbing
 *    block, each on still ground: the cache throws the pages they pass and nowhere else.
 * 6. Soft edges and 9. many lights (`shadowYardHall.ts`), under a roof that keeps the sun out: a
 *    rectangle light over a post and bars at rising heights on a white floor; a cluttered floor
 *    under spots and points that each cast, one in three circling.
 *
 * The stations: 1, the whole yard from high in the south-east; 2, a cut to a close view of the bolts
 * and pebbles at the colonnade's foot, a contact shadow a few pixels wide; 3, down the colonnade to
 * its far end, the column shadows read a kilometre off; 4, low under the fences, the thin shadows
 * seen at a grazing angle; 5, the rectangle light's bay, its widening penumbras; 6, the roofed bay
 * of many lights; 7, a cut to a view straight down on the movers, where a trail or a stale page
 * would show on still ground; from there the tour glides back up to the first. Between 3 and 4,
 * 4 and 5, 5 and 6 the eye passes a point it does not stand at — north of the leaf cloud, along
 * the hall's south side to its open east one, round the end of its middle wall —, so that no glide
 * carries it through a solid: each is a station of the list, stood at for no time.
 *
 * The load, 1 to 12, opening at 3: four lights that cast under the roof and six blocks in the ring
 * each, so 4 to 48 lights and 6 to 72 blocks; everything else stands at every load. Nothing of the
 * quality preset is set: the shadows need no switch. The yard sets its sun's contact shadow
 * (`contactShadowLength`, the light's own) so that the pebbles show theirs, and leaves the exposure
 * automatic, as a page's: the yard in the sun and the hall in its shade are both read.
 */
import { hardChart, type Station } from './hard.ts'
import { BOLTS_AT, COLONNADE_X, shadowYardFar } from './shadowYardFar.ts'
import { shadowYardHall } from './shadowYardHall.ts'
import { SUN_AT, shadowYardKit, type Bay, type YardKit } from './shadowYardKit.ts'
import { shadowYardMoving } from './shadowYardMoving.ts'
import { shadowYardSurfaces } from './shadowYardSurfaces.ts'
import { shadowYardThin } from './shadowYardThin.ts'

/** The yard's ground: its west and east, its south and its far north, a kilometre off. */
const GROUND = { west: -90, east: 70, south: 40, north: -1030 } as const
/** The sun's contact shadow, a share of the screen's height. */
const CONTACT = 0.03

export const SHADOW_YARD_STATIONS: readonly Station[] = [
  { eye: [40, 45, 75], target: [-8, 0, 2], fov: 50, glide: 0 },
  {
    eye: [BOLTS_AT[0] + 1, 0.3, BOLTS_AT[2] + 1],
    target: [BOLTS_AT[0], 0.01, BOLTS_AT[2]],
    fov: 30,
  },
  { eye: [COLONNADE_X + 5, 1.8, -2], target: [COLONNADE_X, 1.5, -1000], fov: 28 },
  // Passing north of the leaf cloud (−z): straight on, the eye would brush the wire grid's post.
  { eye: [-33, 2, -2.5], target: [-31, 0.1, 8], fov: 36, stand: 0 },
  { eye: [-24, 0.35, 23], target: [-31, 0.1, 8], fov: 45 },
  // Along the hall's south side and in from its open east one, not through its west wall.
  { eye: [50, 2.5, 22], target: [33, 0.4, 13.5], fov: 45, stand: 0 },
  { eye: [46.5, 2.2, 13.5], target: [33, 0.4, 13.5], fov: 45 },
  // Round the east end of the wall between the two bays, not through it.
  { eye: [49.5, 2.6, 7], target: [34, 0.3, -1], fov: 50, stand: 0 },
  { eye: [47, 3, -0.5], target: [34, 0.3, -1], fov: 55, glide: 0 },
  { eye: [10, 38, 4.01], target: [10, 0, 4], fov: 45 },
]

/** The ground, the sky, and the low sun that casts with a contact shadow. */
function yard(kit: YardKit) {
  const { light } = kit.engine
  const { west, east, south, north } = GROUND
  const ground = kit.block([east - west, 0.2, south - north], kit.paint('#a29d93', 0.95), [
    (west + east) / 2,
    -0.1,
    (south + north) / 2,
  ])
  ground.castShadow = false
  kit.world.scene.sky = {
    atmosphere: true,
    sun: false,
    skyLight: true,
    clouds: false,
    heightFog: false,
  }
  const sun = light.directional({
    color: '#ffe6c8',
    intensity: 6,
    castShadow: true,
    atmosphereSunIndex: 0,
    contactShadowLength: CONTACT,
  })
  return kit.place(sun, SUN_AT)
}

export const shadowYard = hardChart({
  id: 'shadow-yard',
  title: 'Shadows: a yard of thin, far and moving casters',
  shows:
    'A yard under a low sun holds what breaks shadows: wires and leaves, pebbles by a colonnade a kilometre long, grazing slopes, a thin shed, glass, and casters that move. Under a roof, an area light and many lamps cast on a cluttered floor.',
  right:
    'Every wire and leaf casts an unbroken shadow, the far columns cast theirs, no slope is striped and the shed stays dark inside. Shadows widen away from their caster under the area light, and nothing that moves leaves a shadow behind.',
  stations: SHADOW_YARD_STATIONS,
  load: [1, 12, 3],
  build(world, engine) {
    const kit = shadowYardKit(world, engine)
    const sun = yard(kit)
    const bays: Bay[] = [
      shadowYardThin(kit),
      shadowYardFar(kit),
      shadowYardSurfaces(kit),
      shadowYardMoving(kit),
      shadowYardHall(kit),
    ]
    return {
      lights: [sun, ...bays.flatMap(({ lights = [] }) => lights)],
      lay(load) {
        for (const bay of bays) bay.lay?.(load)
      },
      animate(time) {
        for (const bay of bays) bay.animate?.(time)
      },
    }
  },
})
