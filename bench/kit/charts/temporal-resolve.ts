/**
 * TEMPORAL RESOLVE (#1598): the temporal antialiasing and upscale (`packages/sdk-browser/src/post/taa/`)
 * keeps the image's history — a colour and its validity at the display's size times the level's
 * share (`historyShape.ts`), a shading history on the analysis grid (`guideWgsl.ts`), and with
 * resurrection a ring of older frames (`historyFrames.ts`) —, blended each image with the new one.
 * What takes a pixel's history away: a camera cut drops it all (`dropTaaHistory`, `landing.ts`); a
 * pixel off the last image's screen or disoccluded, not resurrected, restarts (`resolveWgsl.ts`,
 * `restarts`), its history held to the image's neighbourhood box (`clamped`) and cut to the
 * rejected samples (`rejectedDrop`, `historyWgsl.ts`); the shading rejection drops what changed
 * (`rejectionWgsl.ts`); a moving pixel keeps at most four samples (`movingDrop`). A history that
 * followed a change forgets the view before it, under one display step, within
 * `taaForgettingImages` images (`landing.ts`), and the hold draws on until then (`everyImage.ts`).
 *
 * The chart: a saturated emissive bar before a neutral grey wall, a grey pillar in the foreground.
 * Moving and stopping, the bar uncovers the wall; the strafing camera slides the pillar across the
 * bar, which it hides and uncovers. A green left on the wall where the bar no longer is, or the
 * bar seen through where the pillar was, is a history the pass kept: a trail. The bar casts no
 * shadow, so the shadow maps' own history does not enter it.
 *
 * What the bar crosses an image on a 1080-row view (6 m away under 40°: 247 pixels a metre; at
 * `normal` 1.4 m a second), against its own width of 59 pixels:
 *
 *   speed      ×      120/s   60/s   30/s   12/s
 *   slow       0.25   0.7     1.4    2.9    7.2
 *   normal     1      2.9     5.8    11.5   28.8
 *   fast       4      11.5    23     46     115
 *   veryFast   16     46      92     185    461
 *
 * The strafe moves the wall 7.5 m away 290 pixels a second at `normal`, the pillar 4 m away 545.
 */
import type { Chart, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { GHOST_CONTROLS, ghostMotions, ghostPlayer } from './ghost.ts'
import { room } from './room.ts'

/** The camera's vertical field, degrees. */
const FOV = 40
/** Where everything stands once the motion stops: the bar, the eye, its aim. */
const REST: ChartPose = { mover: [0, 1.3, 0], eye: [0.5, 1.5, 6], target: [0.5, 1.2, 0] }
/** Where the bar starts; how far off its rest the strafing camera starts (its aim alike). */
const BAR_FROM: Vec3 = [2.1, 1.3, 0]
const STRAFE: Vec3 = [-2.2, 0, 0]
/** How long each motion lasts, seconds: the bar crosses 2.1 m at 1.4 m a second, 12 cm an image
 *  at 12 images a second, 1.2 cm at 120. */
const SECONDS = 1.5
/** The bar's half sizes, and the pillar's place and half sizes. */
const BAR: Vec3 = [0.12, 0.6, 0.04]
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2]
const PILLAR: Vec3 = [0.25, 1.5, 0.25]
/** The bar's light: a saturated green, the hue the room holds nowhere. */
const GREEN = '#20ff50'

export const temporalResolve: Chart<GhostDressed> = {
  id: 'temporal-resolve',
  title: 'Temporal resolve: a bar that moves and stops',
  shows:
    'A green bar slides and stops before a grey wall, or the camera slides past a pillar. Images per second at most only lowers the rate, which makes a trail easier to see.',
  right:
    'Once all stops, the wall where the bar passed is plain grey. While it moves, no green streak trails behind the bar.',
  proof: 'tests/gpu/ghost/temporal-resolve.gpu.ts',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: -1.5 })
    const bar = object.mesh(
      geometry.box(2 * BAR[0], 2 * BAR[1], 2 * BAR[2]),
      material.meshStandard({ color: '#000000', emissive: GREEN, emissiveIntensity: 1.5 }),
    )
    bar.castShadow = false
    const pillar = object.mesh(
      geometry.box(2 * PILLAR[0], 2 * PILLAR[1], 2 * PILLAR[2]),
      material.meshStandard({ color: '#b4b4b4', roughness: 0.8 }),
    )
    pillar.position.set(...PILLAR_AT)
    world.scene.add(bar, pillar)
    const place = (pose: ChartPose) => {
      bar.position.set(...pose.mover)
      world.camera.fov = FOV
      world.camera.position.set(...pose.eye)
      world.camera.lookAt(...pose.target)
      world.camera.updateMatrixWorld(true)
    }
    const motions = ghostMotions(REST, BAR_FROM, STRAFE, SECONDS)
    place(REST)
    return {
      motions,
      fov: FOV,
      signature: [-0.5, 1, -0.5],
      place,
      boxes: (pose) => [
        { centre: pose.mover, half: BAR },
        { centre: PILLAR_AT, half: PILLAR },
      ],
      onChange: ghostPlayer(world, motions, place),
    }
  },
}
