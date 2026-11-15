/**
 * INDIRECT LIGHT (#1598): the screen probes (`packages/sdk-browser/src/lighting/bounce/screen/`) keep
 * each pixel's indirect light over the images — its light, rough specular and short memory
 * (`temporalWgsl.ts`), up to `screenProbeMaxFramesAccumulated` frames, each new image entering at the
 * accumulation share of the frames held —, reprojected from the last image's. What takes it away: a
 * history texel facing another way than the pixel is another surface's, always (`030a743d5c`), one
 * at another depth too; the light that changed against its short memory past three noises is taken
 * to this image's (`spLightChanged`); near what moves the fresh light is pre-blurred and the history
 * held to its box, its count cut by how far it lay outside (`SP_TEMPORAL_HELD`, `7421cf8377`). A
 * history that followed a change forgets the light before it under one display step within
 * `imagesToForget` of the frames it holds, and the hold draws on until then (`screenProbesSettling`,
 * `frame.ts`).
 *
 * The chart: a matte red box slides and stops on a white mat under the room's sun; its red light
 * bounces onto the mat around it. A red tint left on the mat where the box no longer is is a history
 * the probes kept: a trail. A grey pillar in the foreground hides and uncovers the mat under the
 * strafing camera.
 *
 * Kept out, so that the probes' history alone can leave a red trail: the box and the pillar cast no
 * shadow (the shadow maps' cache); the temporal antialiasing is off — it would keep the box's own
 * red where it passed —, and so are the reflections and the short-range occlusion; and the bloom,
 * which keeps no history but spreads a red round where it is now. Those are passes; the scene is never kept from the pass under test: the box gives the surface cache its
 * cards and stands in the distance fields as any surface does, because a probe's ray the screen
 * cannot answer — the box's sides the eye does not see, what lies past the screen's edge — goes on
 * into the fields and the cards, and the box kept out of them was a red light the probes could not
 * find there. The box's mark is its red: hidden, a grey (`colourMark`).
 */
import type { Chart, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { colourMark, GHOST_CONTROLS, ghostDressed } from './ghost.ts'
import { keepFrom, keepOut, room } from './room.ts'

const FOV = 40
/** Where everything stands once the motion stops: the box on the mat, the eye above, its aim. */
const REST: ChartPose = { mover: [0, 0.32, 0], eye: [0.5, 2.4, 6], target: [0.5, 0.3, 0] }
const BOX_FROM: Vec3 = [2.4, 0.32, 0]
const STRAFE: Vec3 = [-2.2, 0, 0]
const SECONDS = 1.5
/** The box's half sizes; how far beyond it its bounce tints the mat, metres. */
const BOX: Vec3 = [0.3, 0.3, 0.3]
const TINT_REACH = 0.9
/** The box's colour. */
const RED = '#e01010'
/** The mat's size, and the pillar's place and half sizes. */
const MAT: Vec3 = [7, 0.02, 4]
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.4]
const PILLAR: Vec3 = [0.2, 1.5, 0.2]

export const indirectLight: Chart<GhostDressed> = {
  id: 'indirect-light',
  title: 'Indirect light: a red box on a white mat',
  shows:
    'A red box slides and stops on a white mat and tints it with its bounced light, or the camera slides past a pillar. The box casts no shadow and the image keeps no memory of its own, so only the bounce can trail.',
  right:
    'Once all stops, the mat where the box passed is white again. While it moves, the red tint follows the box and none is left behind it.',
  proof: 'tests/gpu/ghost/indirect-light.gpu.ts',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: -2.5 })
    keepOut(world, { temporal: true, reflections: true, occlusion: true, bloom: true })
    const mat = object.mesh(
      geometry.box(...MAT),
      material.meshStandard({ color: '#f2f2f2', roughness: 0.95 }),
    )
    mat.position.y = MAT[1] / 2
    const paint = material.meshStandard({ color: RED, roughness: 0.9 })
    const box = object.mesh(geometry.box(2 * BOX[0], 2 * BOX[1], 2 * BOX[2]), paint)
    keepFrom(box, { shadow: true })
    const pillar = object.mesh(
      geometry.box(2 * PILLAR[0], 2 * PILLAR[1], 2 * PILLAR[2]),
      material.meshStandard({ color: '#b4b4b4', roughness: 0.8 }),
    )
    keepFrom(pillar, { shadow: true })
    pillar.position.set(...PILLAR_AT)
    world.scene.add(mat, box, pillar)
    return ghostDressed(world, box, {
      rest: REST,
      from: BOX_FROM,
      strafe: STRAFE,
      seconds: SECONDS,
      fov: FOV,
      signature: [1, -0.5, -0.5],
      boxes: ({ mover }) => [
        { centre: mover, half: BOX },
        {
          centre: [mover[0], MAT[1], mover[2]],
          half: [BOX[0] + TINT_REACH, MAT[1], BOX[2] + TINT_REACH],
        },
        { centre: PILLAR_AT, half: PILLAR },
      ],
      capture: engine.capture,
      isolates: { history: 'bounce', carrier: 'colour', mark: colourMark(paint, 'color', RED) },
    })
  },
}
