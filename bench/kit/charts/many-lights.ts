/**
 * MANY LIGHTS (#1604): the local lights in difficulty — their grid, their terms, their shadows,
 * their shapes —, in a dark hall 40 m by 40 m and 8 m high, closed, with no sun and no sky: what
 * lights it is its lamps, and the matter that glows. Every pass stays at the quality preset's value.
 * It sets no quality setting: the stage alone, a black background, the sky off and a fixed exposure
 * of 1 (`stage`), so that what the load adds is seen as it is and no automatic exposure hides it.
 *
 * Its bays, each laid where one view reads it:
 * - THE CROWD, west half forward (`manyLightsCrowd.ts`): a grid of point lights of scattered hues,
 *   each in a glowing bead, over a floor of boxes, spheres and rods of matte and glossy matter, most
 *   casting no shadow, a share casting one. Hard: every cell of the light grid lists many lamps, the
 *   glossy things catch every lamp's highlight, the shadows of the share cross.
 * - RANGES, TINY AND HUGE, FOUR PLATES, RECTANGLES, east half front to back (`manyLightsBays.ts`):
 *   lamps of a 9 m reach piled on one patch beside lamps of a 45 cm reach; bulbs of a centimetre
 *   beside a 6 m by 3 m panel; four plates from near mirror to matte under four balls from a pin to
 *   60 cm, the classic test of a source's highlight, whose shape must hold, never clip nor sparkle;
 *   rectangle lights of five sizes and tilts over a ramp of roughness, a rectangle on the smooth
 *   ones, stretched where the panel grazes.
 * - MATTER THAT GIVES LIGHT and WHAT MOVES, west half behind (`manyLightsWest.ts`): a walled room
 *   lit by emissive strips, a screen and a crack alone, through the indirect light; lamps orbiting
 *   a pillar, a lamp swinging on its rod, lamps running along a rail.
 * - SHAPED LIGHTS and COLOURS THAT MIX, on the white back wall (`manyLightsWall.ts`): a spot
 *   through a window blind, a spot wearing a batwing profile, a red, a green and a blue spot
 *   overlapping, white where all three meet.
 *
 * The stations: the whole hall from its front corner, high; at the crowd's front at floor level,
 * the near beads leaving the screen; the four plates from where they mirror the balls; the
 * rectangles along their ramp at a grazing angle; inside the glowing room; the back wall of shaped
 * and mixing lights; the ranges and the tiny bulbs before the huge panel; and a cut to straight down
 * from the ceiling on the crowd, every lamp at once, its field as wide as the highest lamp nearest
 * the eye asks (`MANY_LIGHTS_DOWN_FOV`); from there the tour glides back to the first. The eye
 * passes four points it does not stand at, so that no glide carries it through a solid — along
 * the crowd's front, round the plates' east end, over the glowing room's wall going in and coming
 * out —: each is a station of the list, stood at for no time.
 *
 * The load multiplies the crowd: eight lamps at 1, doubled at each step, 4096 at 10; the page opens
 * at 5, 128 lamps. The share that casts a shadow grows with it, from a thirty-second at 1 to a
 * quarter at 10: 10 of 128 at the start, 1024 of 4096 at the most. Each lamp's strength follows the
 * floor it has, so the image keeps its light while the work grows. The other bays hold some 120
 * lamps at every load.
 */
import { hardChart, type Station } from './hard.ts'
import { stage } from './room.ts'
import { manyLightsBays, MANY_LIGHTS_PLATES_EYE } from './manyLightsBays.ts'
import {
  MANY_LIGHTS_DOWN_EYE,
  MANY_LIGHTS_DOWN_FOV,
  manyLightsCrowd,
  manyLightsHall,
} from './manyLightsCrowd.ts'
import { manyLightsKit, manyLightsShadowSwitch } from './manyLightsKit.ts'
import { manyLightsWall } from './manyLightsWall.ts'
import { manyLightsGlowRoom, manyLightsMotion } from './manyLightsWest.ts'

export const MANY_LIGHTS_STATIONS: readonly Station[] = [
  { eye: [18, 7.4, 18.5], target: [-4, 0.5, -6], fov: 75 },
  { eye: [-18.5, 0.45, 19.5], target: [-6, 1.6, 6], fov: 65 },
  // Along the crowd's front, between its lamps and the wall, not through its clutter.
  { eye: [0, 1.2, 19.5], target: [10, 1.4, 2], fov: 55, stand: 0 },
  { eye: MANY_LIGHTS_PLATES_EYE, target: [10, 1.4, 2], fov: 50 },
  // Round the plates' east end, not through them and the rectangles' widest panel.
  { eye: [18.5, 2, 9], target: [2, 0.5, -6.5], fov: 52, stand: 0 },
  { eye: [19, 1, -4], target: [2, 0.5, -6.5], fov: 55 },
  // Over the glowing room's wall, which stands 4 m high under the hall's 8, and back over it.
  { eye: [1, 5, -1.5], target: [-6, 0.6, -7], fov: 62, stand: 0 },
  { eye: [-17.5, 2.6, -1.5], target: [-6, 0.6, -7], fov: 70 },
  { eye: [1, 5, -1.5], target: [10, 2.2, -20], fov: 72, stand: 0 },
  { eye: [10, 2.2, -10.5], target: [10, 2.2, -20], fov: 75 },
  { eye: [3, 3.2, 19.5], target: [12, 0.6, 13], fov: 70, glide: 0 },
  { eye: MANY_LIGHTS_DOWN_EYE, target: [-10, 0, 9.74], fov: MANY_LIGHTS_DOWN_FOV },
]

export const manyLights = hardChart({
  id: 'many-lights',
  title: 'Lights: a hall of many lamps',
  shows:
    'A dark hall lit by a crowd of lamps over a cluttered floor, with tiny and huge sources, tilted plates, panels, glowing matter, shaped and coloured spots, and lamps that move. The load doubles the crowd at each step.',
  right:
    'Each lamp lights its pool and no part of the screen drops one. Each highlight keeps its source’s shape without sparkle, the glowing room is lit with no lamp in it, and the three colours meet in white.',
  stations: MANY_LIGHTS_STATIONS,
  load: [1, 10, 5],
  build(world, engine) {
    const kit = manyLightsKit(world, engine)
    stage(world, engine.math, '#000000')
    manyLightsHall(kit)
    const crowd = manyLightsCrowd(kit)
    manyLightsBays(kit)
    manyLightsGlowRoom(kit)
    manyLightsWall(kit)
    const animate = manyLightsMotion(kit)
    return { lights: [manyLightsShadowSwitch(kit, crowd.shadows)], lay: crowd.lay, animate }
  },
})
