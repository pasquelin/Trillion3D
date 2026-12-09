/**
 * BOUNCE ROOMS (#1604): the indirect light's hard chart. The engine's bounce is gathered by the
 * view probes, which read the screen first and then the world's probes, whose rays march the
 * distance fields and read the light of what they meet in the surface atlas
 * (`docs/engine/light-that-bounces.md`, `surface-atlas.md`, `distance-fields.md`). The other charts
 * of this family test one tint each in a room of their own (`indirect-light.ts`, `bounceChart.ts`);
 * this one puts every case known to break that chain in one building, in the whole engine, no
 * isolation: every pass at the quality preset's value.
 *
 * The building: a row of ten bays along x, fronts to a sunlit yard at +z, walls 20 cm thick unless
 * a bay says otherwise, a sun high on the left before it and the engine's sky with its sky light
 * above (`bounceRoomsStreet.ts`). The sealed bays, whose inside only the light under test reaches
 * (`bounceRoomsSealed.ts`): walls 2 to 5 cm thin in full sun, whose inside must stay black — a wall
 * thinner than a voxel of the fields, a floor running under it —; a dark room lit only through a
 * door ajar a few degrees onto a lit corridor — a slit narrower than a probe's cell —; a white box
 * with a red and a green wall under one ceiling panel — the whites take their hue —; a room lit by
 * an emissive bead of 5 cm — matter of a few texels —; a room lit by an emissive panel alone, no
 * light object in it; a room lit by the sky alone through a hole in its ceiling, a shaft keeping
 * the sun out. The open bays, where the sun's patch and the yard's bounce enter
 * (`bounceRoomsOpen.ts`): an S corridor whose far end has light only after two bounces; two rooms
 * where a door swings, a lamp travels from one to the other and a coloured panel slides — the
 * bounce must follow without lag and leave nothing behind —; a hall whose large flat white wall in
 * dim bounced light shows noise, boiling and blotches first; a table and a stool on thin legs lit
 * only by the bounce, a soft dark under them.
 *
 * Stations: the yard from above, the whole building and the facing row — what the probes' far
 * levels hold —; cut inside the door-ajar room, the slit before the eye; cut inside the coloured
 * box; cut inside the thin-walled room, on its far corner where two sunlit walls meet the floor;
 * cut down the S corridor's last leg to its dead end; cut close on the hall's white wall at a
 * grazing angle; then in the yard, near, looking in through the swinging door, the suite's doorway, the
 * hall's opening and the table room's door beyond, the camera gliding back out to the first.
 *
 * The load is the count of buildings: the first, then repeats along the street, one across the
 * yard turned to face it, the next along the row, and so on — each with its own colours, door
 * angle, wall thickness, well and hall opening, and its own lamp travelling, door swinging and
 * panel sliding (`bounceRoomsVariant`). More buildings, more probes alive, more surfaces in the
 * atlas and the fields, more lamps casting.
 *
 * Settings: no quality setting is touched. The sky is the engine's own, with its sky light: the
 * hole in the ceiling needs a sky whose light the probes' rays find. The exposure is the world's
 * own, adapting, as a page's: a dark room is seen as the eye sees it, and a leak into the black
 * room is drawn as bright as the adaptation makes it.
 */
import type { ChartNode, Vec3 } from './chart.ts'
import { hardChart, type Station } from './hard.ts'
import { shownNodes } from './room.ts'
import { GROUND, type BounceRoomsKit, type Castable } from './bounceRoomsShell.ts'
import {
  bayAt,
  bounceRoomsBuilding,
  bounceRoomsVariant,
  FIRST,
  LENGTH,
  PITCH,
  streetPlace,
  YARD,
  type BayName,
} from './bounceRoomsStreet.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** The fewest buildings, the most, the count a page opens at. */
const LOAD = [1, 12, 3] as const
/** Where the sun stands, its light falling toward the origin: high on the left, before the row;
 *  its strength in lux. */
const SUN_AT: Vec3 = [-6, 10, 8]
const SUN_LUX = 6

/** A point of the bay `name`: `dx` from its inner left face, `y` up, `z` deep. */
const inBay = (name: BayName, dx: number, y: number, z: number): Vec3 => [bayAt(name).x0 + dx, y, z]

/** The tour (`Station`): a cut into each sealed room, the camera through no wall. */
const BOUNCE_ROOMS_STATIONS: readonly Station[] = [
  { eye: [LENGTH / 2, 14, 34], target: [LENGTH / 2, 1.5, -2], fov: 55, glide: 0 },
  { eye: inBay('ajar', 3.4, 1.5, -4.6), target: inBay('ajar', 1, 1, -1.6), fov: 60, glide: 0 },
  { eye: inBay('colour', 2, 1.5, -0.3), target: inBay('colour', 2, 1.2, -5), fov: 65, glide: 0 },
  { eye: inBay('thin', 3.6, 2.2, -0.4), target: inBay('thin', 0.2, 0.2, -4.8), fov: 70, glide: 0 },
  {
    eye: inBay('corridor', 3, 1.5, -4.7),
    target: inBay('corridor', 3, 1, -0.2),
    fov: 60,
    glide: 0,
  },
  { eye: inBay('hall', 1, 1.6, -3.8), target: inBay('hall', 5.5, 2, -5), fov: 55, glide: 3 },
  { eye: inBay('suite', 2, 1.6, 7), target: inBay('hall', 4, 1.2, -3), fov: 50 },
]

export const bounceRooms = hardChart({
  id: 'bounce-rooms',
  title: 'Indirect light: rooms lit by what bounces',
  shows:
    'A building of rooms under a sun and a sky: a door ajar, a coloured box, walls a few centimetres thin, a glowing bead, a hole in a ceiling, an S corridor, a swinging door and a travelling lamp. The load repeats the building along a street.',
  right:
    'Each room is lit only by what it lets in, softly and with no blotch: the whites take the coloured walls’ hue, the thin-walled room stays black, the far end of the S is dim but never black. What moves is followed at once and leaves no glow behind.',
  stations: BOUNCE_ROOMS_STATIONS,
  load: LOAD,
  build(world, engine) {
    const { geometry, light, material, object } = engine
    world.scene.sky = { atmosphere: true, sun: false, skyLight: true, clouds: false }
    const reach = PITCH * ceilDiv(LOAD[1] - 1, 2) + LENGTH
    const ground = object.mesh(
      geometry.box(reach + 80, 0.1, YARD + 80),
      material.meshStandard({ color: GROUND, roughness: 0.95 }),
    )
    ground.position.set(reach / 2, -0.05, YARD / 2)
    const sun = light.directional({
      color: '#fff4e4',
      intensity: SUN_LUX,
      castShadow: true,
      atmosphereSunIndex: 0,
      position: [...SUN_AT],
    })
    // A building made after the shadows' switch turned casts as the sun does.
    const casting = () => sun.castShadow
    const first = bounceRoomsBuilding(engine, FIRST, casting)
    world.scene.add(ground, sun, first.group)
    const lights: Castable[] = [sun, ...first.lights]
    const repeats: BounceRoomsKit[] = []
    // A building is a group: the kit's `shownNodes` adds and removes it as it would a mesh.
    const shown = shownNodes(world.scene, (k) => {
      const kit = bounceRoomsBuilding(engine, bounceRoomsVariant(k), casting)
      const { x, z, turn } = streetPlace(k)
      kit.group.position.set(x, 0, z)
      kit.group.rotation.y = turn
      appendAll(lights, kit.lights)
      repeats.push(kit)
      return kit.group as unknown as ChartNode
    })
    return {
      lights,
      lay: (load) => shown.show(load - 1),
      animate(time) {
        for (const move of first.movers) move(time)
        for (let k = 0; k < shown.count; k++) for (const move of repeats[k]!.movers) move(time)
      },
    }
  },
})
