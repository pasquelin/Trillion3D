/**
 * CONTACT SHADOW (#1598): a light's contact shadow is a short ray each lit pixel casts toward it
 * through this image's depth, eight steps, its start dithered by a noise of the pixel and the image
 * (`packages/sdk-browser/src/lighting/contactShadow/contactShadowWgsl.ts`, `docs/shadows/
 * contact-shadows.md`): it keeps no history of its own. Its grain is resolved over the images by the
 * temporal antialiasing, whose history is the only one that can hold a contact shadow where its
 * caster no longer stands — kept, dropped and forgotten as the temporal resolve's chart says
 * (`taaForgettingImages`). This chart holds that on the signature a shadow has: darkness.
 *
 * The chart: a block that gives off a white light of its own slides and stops on a white mat under
 * the room's sun, which casts contact shadows a tenth of the screen long; at the block's foot its
 * contact shadow darkens the mat. A darkness left on the mat where the block no longer is is a
 * trail. A grey pillar in the foreground hides and uncovers the mat under the strafing camera.
 *
 * Its page shows the whole engine: every pass at the quality preset's value, the block and the
 * pillar casting their shadows. Its `isolated` control — on in its proof — keeps out, so that the
 * contact shadow alone, as the resolve smooths it, can leave a dark trail: the block and the pillar
 * cast no shadow of the sun's maps (the shadow cache), and the pillar no contact shadow either, so
 * the block's is the one read, under the strafe too; the room's indirect light, its reflections and
 * its short-range occlusion — which darkens the mat at the block's foot too, with a history of its
 * own — are off. The block is lit by nothing either way, its own light white, so its own image holds
 * no darkness. That hides no interaction this chart judges: the ray reads the depth whatever lit it;
 * the shadow cache, the occlusion and the bounce have their charts, and the chart of them all at
 * once holds their meeting. The block's mark is its contact shadow: hidden, the block casts none.
 */
import type { Chart, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { GHOST_CONTROLS } from './ghost.ts'
import { MAT, matChart } from './mat.ts'
import { room } from './room.ts'

/** Where everything stands once the motion stops: the block on the mat, the eye above, its aim. */
const REST: ChartPose = { mover: [0, 0.27, 0], eye: [0.5, 2, 5], target: [0.5, 0.2, 0] }
const BLOCK_FROM: Vec3 = [2.4, 0.27, 0]
/** The block's half sizes; how far beyond its foot its contact shadow may reach, metres. */
const BLOCK: Vec3 = [0.25, 0.25, 0.25]
const SHADOW_REACH = 0.4
/** The half sizes of the mat its contact shadow may darken round the block's foot. */
const SHADOW: Vec3 = [BLOCK[0] + SHADOW_REACH, MAT[1], BLOCK[2] + SHADOW_REACH]
/** The sun's contact shadow, a share of the screen's height at the pixel's depth. */
const CONTACT = 0.1

export const contactShadow: Chart<GhostDressed> = {
  id: 'contact-shadow',
  title: 'Contact shadow: a block on a white mat',
  shows:
    'A white block slides and stops on a white mat, its contact shadow darkening the mat at its foot, or the camera slides past a pillar. Every pass is on, as on a page; the isolated switch keeps the others out, so only the contact shadow can trail.',
  right:
    'Once all stops, the mat where the block passed is as bright as around it. While it moves, the dark line stays at its foot and none is left behind.',
  proof: 'tests/gpu/ghost/contact-shadow.gpu.ts',
  owed: 'the lot of #1598: the proof arrives with the engine rules it judges',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    room(world, engine, { wallZ: -2.5, sunContact: CONTACT })
    return matChart(world, engine, {
      rest: REST,
      from: BLOCK_FROM,
      half: BLOCK,
      marks: (mover) => [{ centre: [mover[0], MAT[1], mover[2]], half: SHADOW }],
      history: 'temporal',
      carrier: 'contactShadow',
      keeps: {
        passes: ['indirect', 'reflections', 'occlusion'],
        block: { shadow: true },
        pillar: { shadow: true, contact: true },
      },
    })
  },
}
