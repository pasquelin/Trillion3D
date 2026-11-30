/**
 * FOG SHAFTS (#1604), the hard chart of the fog: a fogged hall sixty metres long, open on its far
 * side to the outdoors, a low sun beyond its west wall, every bay a case known to break the fog's volume —
 * the grid of cells over the screen and the depth that each light scatters in, kept from one image
 * to the next.
 *
 * The bays:
 * - Shafts: the sun through slatted blinds, a fence and a lattice of bare branches in the west wall.
 *   Thin slats leave thin shafts, sharp at the wall, that the cells must neither blur together nor
 *   make shimmer (`fogShaftsHall.ts`).
 * - Cut shafts: a fan turning in the blinds' shaft, a screen sliding through the fence's. The shaft
 *   behind them must follow at once: a history kept too long leaves a trail.
 * - A crowd of lamps: point and spot lights of scattered hues hanging in the fog, one in three
 *   swaying, each a clean halo however many overlap (`fogShaftsLamps.ts`).
 * - Shaped lights: a spot through a pattern of panes, a spot between barn doors a hand's breadth
 *   from it, a spot whose shadow cuts its beam's fog past a post (`shadowsFog`).
 * - Bordered fog: a box, a ball and a low sheet of fog over the floor, rows of smaller ones behind,
 *   whose edges must stay where they stand (`fogShaftsVolumes.ts`).
 * - Bright things behind fog: a glowing sign behind the bordered fog, the sky past the open side:
 *   dimmed and tinted, never glowing through.
 * - A running light: a lamp orbiting a post more than once a second; the lit fog follows with no lag
 *   and no ghost.
 * - The thin wall: a bright lamp in a room three centimetres of wall from a dark one, its shadow cutting the
 *   fog (`shadowsFog`): no light in the dark room's fog.
 * - The back wall, sixty metres of flat plaster seen at a grazing angle: no bands, no steps in
 *   depth where the cells' slices meet it.
 * - The far end: towers running some four kilometres past the open side into a fog that thickens
 *   toward the ground, where the volume hands over to the analytic fog at its reach: an even fade
 *   to the sky, no line.
 * - Glass and a mirror standing in the lattice's shaft.
 *
 * The stations: the whole hall from its open corner; inside the shafts, looking toward the
 * sun; across the shafts where the fan and the screen cut them, cut to; among the crowd of lamps;
 * close on the bordered fog; inside the shut dark room, facing the thin wall, cut to and from;
 * along the back wall at a grazing angle; out of the open side to the far towers.
 *
 * The load lays twelve lamps of the crowd and two small volumes a step: from twelve and two at its
 * least, which still hold every case, through forty-eight and eight where a page opens, to a
 * hundred and ninety-two lamps and thirty-two volumes at its most, past what a frame holds.
 *
 * What it sets: the scene's height fog held as a volume (`heightFog.volumetric`), the one thing the
 * family needs to be shown at all, in a background of sky blue at a fixed exposure (`stage`); and
 * where the quality preset draws no volume (`volumetricFogQuality` off at the low presets), the
 * engine's default level, `high` — at any other preset the preset's level is left as it is.
 */
import type { ChartEngine, ChartWorld } from './chart.ts'
import {
  fogShaftsMovers,
  fogShaftsShaped,
  fogShaftsStill,
  FOG_SHAFTS_SUN,
} from './fogShaftsBays.ts'
import {
  fogShaftsRooms,
  fogShaftsScreens,
  fogShaftsShell,
  fogShaftsTowers,
} from './fogShaftsHall.ts'
import { fogShaftsLamps } from './fogShaftsLamps.ts'
import { fogShaftsVolumes } from './fogShaftsVolumes.ts'
import { hardChart, type Station } from './hard.ts'
import { stage } from './room.ts'

/** The sky's blue, sRGB, and the analytic fog's colour, its linear value: the far fog meets the
 *  sky in one colour. */
const SKY = '#a9bccf'
const FOG_COLOUR = [0.4, 0.5, 0.62] as const

/** The air: the sky's background, the height fog — thickest at the ground, halving every 16 m up,
 *  so the hall's ten metres of it are nearly even and the far towers fade from their feet — held as
 *  a volume, scattering a little forward; the volume's level where the preset draws none. */
export function fogShaftsAir(world: ChartWorld, { math }: Pick<ChartEngine, 'math'>) {
  stage(world, math, SKY)
  world.scene.sky = {
    atmosphere: false,
    sun: false,
    skyLight: false,
    clouds: false,
    heightFog: {
      color: [...FOG_COLOUR],
      baseDensity: 0.05,
      falloff: 0.06,
      baseHeight: 0,
      volumetric: { anisotropy: 0.3 },
    },
  }
  if (world.volumetricFog.volumetricFogQuality === 'off')
    world.volumetricFog = { volumetricFogQuality: 'high' }
}

const STATIONS: readonly Station[] = [
  { eye: [27, 8.5, -15], target: [-8, 2.5, 3], fov: 62 },
  { eye: [-12, 1.7, -3], target: [-30, 4.6, 0], fov: 55, glide: 0 },
  { eye: [-18, 2.6, -15.5], target: [-24, 3, -6], fov: 50 },
  { eye: [9, 3.2, -13], target: [18, 4, -6], fov: 60 },
  { eye: [-1, 1.4, -3], target: [0, 1, 4], fov: 55, glide: 0 },
  { eye: [29.3, 1.7, 15.5], target: [24, 1.6, 8.5], fov: 70, glide: 0 },
  { eye: [-29, 1.7, 15.2], target: [30, 3, 15.95], fov: 50 },
  { eye: [0, 2.2, -13], target: [0, 25, -400], fov: 50 },
]

export const fogShafts = hardChart({
  id: 'fog-shafts',
  title: 'Fog: shafts, lamps and walls in a fogged hall',
  shows:
    'A fogged hall open to the sky: sun shafts cut by a fan, a crowd of coloured lamps, shaped beams, bordered fog, a lamp beside a thin wall and towers fading far away. The load adds lamps and pieces of fog.',
  right:
    'Shafts and halos are clean and follow what moves with no trail, the edges of the fog stay put and the dark room stays dark. Bright things and the far towers fade evenly into the fog, with no band or line.',
  stations: STATIONS,
  load: [1, 16, 4],
  build(world, engine) {
    fogShaftsAir(world, engine)
    fogShaftsShell(world, engine)
    fogShaftsScreens(world, engine)
    fogShaftsTowers(world, engine)
    const bright = fogShaftsRooms(world, engine)
    const sun = engine.light.directional({
      color: '#ffd9a8',
      intensity: 5,
      castShadow: true,
      position: [...FOG_SHAFTS_SUN],
    })
    const sky = engine.light.hemisphere({
      color: '#9fb0c8',
      groundColor: '#4a4038',
      intensity: 0.25,
    })
    world.scene.add(sun, sky)
    const lamps = fogShaftsLamps(world, engine)
    const volumes = fogShaftsVolumes(world, engine)
    const movers = fogShaftsMovers(world, engine)
    const shaped = fogShaftsShaped(world, engine)
    fogShaftsStill(world, engine)
    return {
      lights: [sun, bright, ...shaped],
      lay(load) {
        lamps.lay(load)
        volumes.lay(load)
      },
      animate(time) {
        lamps.animate(time)
        movers.animate(time)
      },
    }
  },
})
