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
 * bar seen through where the pillar was, is a history the pass kept: a trail.
 *
 * Its page shows the whole engine: every pass at the quality preset's value, the bar and the pillar
 * in each — their shadows cast, the bar's green bounced and reflected. Its `isolated` control — on
 * in its proof — keeps out, so that the temporal history alone can leave a green trail: the bar
 * casts no shadow and the pillar none (the shadow maps' cache), and no reflection sees it; the
 * room's indirect light is off — its screen traces would see the bar on the screen and bounce its
 * green, with their own history —, and so are its reflections and its short-range occlusion, two
 * more histories; and the bloom, which keeps no history but spreads the bar's green round where it
 * is now. The bar keeps its cards and its distance field: with the indirect light and the
 * reflections off and the room no sky light to occlude, nothing the image shows reads them, and a
 * bar that casts no shadow casts none through its field either. That hides no interaction this
 * chart judges: the temporal pass resolves the image whatever lit it; the shadows, the bounce and
 * the reflections have their charts, and the chart of them all at once holds their meeting. The
 * bar's mark is its green: hidden, a grey (`colourMark`).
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
import { colourMark, GHOST_CONTROLS, ghostDressed } from './ghost.ts'
import { boxOfHalf, isolation, pillar, room } from './room.ts'

/** Where everything stands once the motion stops: the bar, the eye, its aim. */
const REST: ChartPose = { mover: [0, 1.3, 0], eye: [0.5, 1.5, 6], target: [0.5, 1.2, 0] }
/** Where the bar starts: in the walk's 1.5 s (`ghostDressed`, the camera's field 40°, strafed
 *  2.2 m), it crosses 2.1 m at 1.4 m a second, 12 cm an image at 12 images a second, 1.2 cm at
 *  120. */
const BAR_FROM: Vec3 = [2.1, 1.3, 0]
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
    'A green bar slides and stops before a grey wall, or the camera slides past a pillar; images per second at most only lowers the rate, to make a trail easier to see. Every pass is on, as on a page; the isolated switch keeps the others out, so only the smoothing can trail.',
  right:
    'Once all stops, the wall where the bar passed is plain grey. While it moves, no green streak trails behind the bar.',
  proof: 'tests/gpu/ghost/temporal-resolve.gpu.ts',
  owed: 'the lot of #1598: the proof arrives with the engine rules it judges',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: -1.5 })
    const glow = material.meshStandard({
      color: '#000000',
      emissive: GREEN,
      emissiveIntensity: 1.5,
    })
    const bar = object.mesh(boxOfHalf(geometry, BAR), glow)
    const standing = pillar(engine, PILLAR_AT, PILLAR)
    world.scene.add(bar, standing.node)
    return ghostDressed(world, bar, {
      rest: REST,
      from: BAR_FROM,
      signature: [-0.5, 1, -0.5],
      boxes: (pose) => [{ centre: pose.mover, half: BAR }, standing.box],
      isolates: {
        history: 'temporal',
        carrier: 'colour',
        mark: colourMark(glow, 'emissive', GREEN),
        isolate: isolation(world, {
          passes: ['indirect', 'reflections', 'occlusion', 'bloom'],
          nodes: [
            [bar, { shadow: true, reflections: true }],
            [standing.node, { shadow: true }],
          ],
        }),
      },
    })
  },
}
