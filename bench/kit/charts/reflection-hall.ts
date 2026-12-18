/**
 * REFLECTION HALL (#1604): the reflections in the whole engine, in the cases known to break them.
 * A pixel's reflection is first sought in the screen — the last lit image marched along its ray —,
 * then, where the screen cannot answer, in the scene: the meshes' distance fields and the world
 * field lit by the surface atlas, a sharp ray sent whole to the scene's triangles where the image
 * traces them; and each pixel's reflected light accumulates over the images
 * (`docs/engine/light-that-bounces/reflection-rays-classification.md`, "Reflection rays"). What the screen never drew — what
 * left the frame, what hides behind something, the side the eye never faces — must still be
 * reflected: a reflection that vanishes when what it shows leaves the screen is the defect this
 * chart is built around. The mirror and rough metal charts judge one block's trail with every
 * other history kept out (`reflection.ts`); this one keeps every pass on, as on a page.
 *
 * A closed hall, 24 m wide, 30 m deep, 8 m high, walls and ceiling round it, so that every ray
 * inside meets something; an opening at its far end. Its bays:
 * 1. What leaves the screen: tall glowing columns, glowing rings under the ceiling, a red cone, a
 *    yellow ball hung high, over the mirror floor of the hall's middle. Tilted down on the floor
 *    or panned aside, the eye loses them past the frame's top or side; their reflection must stay.
 * 2. What is hidden: a cyan block and a yellow light behind a pillar from the eye, in view of a
 *    wall mirror beside them; the camera gliding off slides the pillar across.
 * 3. The side never seen: blocks hovering over the mirror, red on top, green glowing underneath;
 *    the mirror must show the green.
 * 4. Rough to mirror: eleven metal strips whose roughness climbs 0 to 1 before a black wall of
 *    bright bars, a thin pole on each: sharp at its foot, wider with distance on the rough ones.
 * 5. Mirror facing mirror: two wall mirrors across a yellow block and a lamp, images that repeat
 *    and dim.
 * 6. Curved reflectors: chrome spheres, a concave bowl, a chrome torus knot, in a checkered corner.
 * 7. What moves and what glows: balls of light orbiting over the mirror, racers over the rough
 *    strips — a trail there is a history kept —, a lamp swinging before a white screen and posts,
 *    whose shadows move inside the mirror's image.
 * 8. Lit by bounce, seen in a mirror: a white alcove in the near wall no lamp reaches, lit by a
 *    spot's bounce off a white plate, shown by a wall mirror across the hall — behind the eye of
 *    the whole hall's station.
 * 9. Layers: a pool of clear water, a glass pane over an orange ball, clear-coated spheres over a
 *    rough paint: a reflection and what lies behind it together.
 * 10. Thin and small: a grid of centimetre wires over the mirror, beads 1 to 5 cm across on a
 *    glossy black floor.
 * 11. Far content: through the opening, bright towers hundreds of metres away, reflected in the
 *    mirror floor and the pool.
 *
 * Stations: the whole hall, the alcove's mirror at the right; the mirror floor alone, tilted down
 * so that what it reflects is past the frame's top; the same eye panned aside, what stood at the
 * left gone by the side; behind the pillar, the hidden block in the wall mirror, the glide off it
 * sliding the pillar across; low along the strips at a grazing angle; between the facing mirrors;
 * close on the curved reflectors; the far end, its towers in the floor and the pool. The eye
 * passes four points it does not stand at, so that no glide carries it through a solid or a
 * racer — up out of the racers' reach where their lanes end, round the end of the bars' black
 * wall into the corridor of facing mirrors, out of it over the hovering blocks, over the wall
 * mirror on the way back —: each is a station of the list, stood at for no time.
 *
 * The load multiplies the reflectors and what they reflect — chrome spheres, hovering blocks,
 * beads, orbiting balls and racers (`reflectionHallCounts`) —, never the bays. The chart sets no
 * quality setting: the reflections are on at every preset but the lowest, each at its preset's
 * level. It stands the hall on a fixed exposure, no sky drawn (`stage`): the tour goes from the
 * bright towers to a dim corridor, and an exposure that followed would change every reflection's
 * brightness between stations.
 */
import { hardChart, type Station } from './hard.ts'
import {
  reflectionHallAlcove,
  reflectionHallCorridor,
  reflectionHallHidden,
  reflectionHallLeaving,
  reflectionHallStrips,
} from './reflectionHallBays.ts'
import {
  reflectionHallCurved,
  reflectionHallLayers,
  reflectionHallThin,
} from './reflectionHallCorner.ts'
import {
  REFLECTION_HALL_LOAD,
  reflectionHallCounts,
  reflectionHallKit,
  reflectionHallShell,
} from './reflectionHallKit.ts'
import { reflectionHallHovering, reflectionHallMoving } from './reflectionHallMovers.ts'

/** The tour, in the order the header names. */
export const REFLECTION_HALL_STATIONS: readonly Station[] = [
  { eye: [6, 5, 13], target: [-2, 1, -8], fov: 55 },
  { eye: [-2.5, 2.4, 10.5], target: [-2.5, 0, 6.5], fov: 45 },
  { eye: [-2.5, 2.4, 10.5], target: [2.5, 0, 7.5], fov: 45 },
  { eye: [2, 1.6, 10], target: [2, 0.9, 1.5], fov: 50, glide: 5 },
  { eye: [-9, 0.45, 12.8], target: [-9, 0.9, -2.5] },
  // Up out of the racers' reach where their lanes end, before the eye travels along them.
  { eye: [-9, 1.2, 12.8], target: [-9, 0.9, -2.5], stand: 0 },
  // Round the east end of the bars' black wall and into the corridor by its open end.
  { eye: [-5.4, 1.5, -3.6], target: [-11.6, 1.4, -10.5], fov: 45, stand: 0 },
  { eye: [-7.6, 1.7, -4.8], target: [-11.6, 1.4, -10.5], fov: 50 },
  // Out of the corridor by its open end and over the hovering blocks.
  { eye: [-5.4, 3.2, -3.6], target: [9.5, 0.7, -12.5], fov: 48, stand: 0 },
  { eye: [7, 1.7, -6.5], target: [9.5, 0.7, -12.5], fov: 45 },
  { eye: [3, 1.5, -1], target: [3, 1.5, -15], fov: 45 },
  // Over the hidden block's wall mirror on the way back.
  { eye: [3.5, 4.2, 2], target: [-2, 1, -8], fov: 50, stand: 0 },
]

export const reflectionHall = hardChart({
  id: 'reflection-hall',
  title: 'Reflections: a hall of mirrors and metals',
  shows:
    'A closed hall of mirrors, metals from mirror to rough, curved chrome, glass and water, with glowing and moving things. Its camera tilts and pans until what the floor reflects leaves the frame, or hides it behind a pillar.',
  right:
    'Every reflection stays whole and steady when what it shows leaves the frame or is hidden, and the floor shows the green undersides. Strips blur evenly as they grow rough, facing mirrors repeat and dim, and nothing that moves leaves a trail.',
  stations: REFLECTION_HALL_STATIONS,
  load: REFLECTION_HALL_LOAD,
  build(world, engine) {
    const kit = reflectionHallKit(world, engine)
    const casting = reflectionHallShell(kit)
    reflectionHallLeaving(kit)
    reflectionHallHidden(kit)
    reflectionHallStrips(kit)
    reflectionHallCorridor(kit)
    const spot = reflectionHallAlcove(kit)
    const spheres = reflectionHallCurved(kit)
    reflectionHallLayers(kit)
    const beads = reflectionHallThin(kit)
    const blocks = reflectionHallHovering(kit)
    const moving = reflectionHallMoving(kit)
    return {
      lights: [...casting, spot, moving.lamp],
      lay(load) {
        const counts = reflectionHallCounts(load)
        spheres.show(counts.spheres)
        for (const part of blocks) part.show(counts.blocks)
        for (const kind of beads) kind.count = counts.beads
        moving.orbiters.show(counts.movers)
        moving.racers.show(counts.movers)
      },
      animate: moving.animate,
    }
  },
})
