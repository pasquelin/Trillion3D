/**
 * INDIRECT LIGHT (#1598): the screen probes (`packages/sdk-browser/src/lighting/bounce/screen/`) keep
 * the indirect light's memory in the probes, by direction (`probeFilterWgsl.ts`): each texel of a
 * probe's octahedron blends this image's rays with what the last image's probes held in that
 * direction, up to `screenProbeMaxFramesAccumulated` images, each new image entering at the
 * accumulation share of the images held. What takes it away: a direction drops its history the image
 * its fresh ray meets a moving surface and the image its history's ray had met one (a mark in its
 * word), never by its hit, whose distance ranges from image to image on a still wall; a direction
 * whose history is a mover's is traced first (`importanceWgsl.ts`). A pixel keeps no history of its
 * light: it reads the four probes round it as they stand, this image (`spPickProbes`,
 * `integrateWgsl.ts`), and keeps a history of its short-range occlusion alone, taken from the last
 * image's where it faces the same way at the same depth (`030a743d5c`). A view that changed
 * forgets the light before it under one display step within `imagesToForget` of the images a
 * direction holds, and the frame loop draws on until then (`screenProbesSettling`, `frame.ts`).
 *
 * The chart: a matte red box slides and stops on a white mat under the room's sun; its red light
 * bounces onto the mat around it. A red tint left on the mat where the box no longer is is a history
 * the probes kept: a trail. A grey pillar in the foreground hides and uncovers the mat under the
 * strafing camera.
 *
 * Its page shows the whole engine: every pass at the quality preset's value, the box and the pillar
 * casting their shadows. Its `isolated` control — on in its proof — keeps out, so that the probes'
 * history alone can leave a red trail: the box and the pillar cast no shadow (the shadow maps'
 * cache); the temporal antialiasing is off — it would keep the box's own red where it passed —, and
 * so are the reflections and the short-range occlusion; and the bloom, which keeps no history but
 * spreads a red round where it is now. Those are passes; the scene is never kept from the pass
 * under test: the box gives the surface cache its cards and stands in the distance fields as any
 * surface does, because a probe's ray the screen cannot answer — the box's sides the eye does not
 * see, what lies past the screen's edge — goes on into the fields and the cards, and the box kept
 * out of them was a red light the probes could not find there. The box's mark is its red: hidden, a
 * grey (`colourMark`).
 */
import type { Chart, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { colourMark, GHOST_CONTROLS, ghostDressed } from './ghost.ts'
import { MAT, matOf } from './mat.ts'
import { boxOfHalf, isolation, pillar, room } from './room.ts'

/** Where everything stands once the motion stops: the box on the mat, the eye above, its aim. */
const REST: ChartPose = { mover: [0, 0.32, 0], eye: [0.5, 2.4, 6], target: [0.5, 0.3, 0] }
const BOX_FROM: Vec3 = [2.4, 0.32, 0]
/** The box's half sizes; how far beyond it its bounce tints the mat, metres. */
const BOX: Vec3 = [0.3, 0.3, 0.3]
const TINT_REACH = 0.9
/** The box's colour. */
const RED = '#e01010'
/** The pillar's place. */
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.4]

export const indirectLight: Chart<GhostDressed> = {
  id: 'indirect-light',
  title: 'Indirect light: a red box on a white mat',
  shows:
    'A red box slides and stops on a white mat and tints it with its bounced light, or the camera slides past a pillar. Every pass is on, as on a page; the isolated switch keeps the others out, so only the bounce can trail.',
  right:
    'Once all stops, the mat where the box passed is white again. While it moves, the red tint follows the box and none is left behind it.',
  proof: 'tests/gpu/ghost/indirect-light.gpu.ts',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: -2.5 })
    const mat = matOf(engine)
    const paint = material.meshStandard({ color: RED, roughness: 0.9 })
    const box = object.mesh(boxOfHalf(geometry, BOX), paint)
    const standing = pillar(engine, PILLAR_AT)
    world.scene.add(mat, box, standing.node)
    return ghostDressed(world, box, {
      rest: REST,
      from: BOX_FROM,
      signature: [1, -0.5, -0.5],
      boxes: ({ mover }) => [
        { centre: mover, half: BOX },
        {
          centre: [mover[0], MAT[1], mover[2]],
          half: [BOX[0] + TINT_REACH, MAT[1], BOX[2] + TINT_REACH],
        },
        standing.box,
      ],
      isolates: {
        history: 'bounce',
        carrier: 'colour',
        mark: colourMark(paint, 'color', RED),
        isolate: isolation(world, {
          passes: ['temporal', 'reflections', 'occlusion', 'bloom'],
          nodes: [
            [box, { shadow: true }],
            [standing.node, { shadow: true }],
          ],
        }),
      },
    })
  },
}
