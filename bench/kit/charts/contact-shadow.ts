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
 * Kept out, so that the contact shadow alone, as the resolve smooths it, can leave a dark trail: the
 * block and the pillar cast no shadow of the sun's maps (the shadow cache), and the pillar no contact
 * shadow either, so the block's is the one read, under the strafe too; the block is lit by
 * nothing, its own light white, so its own image holds no darkness; the room's indirect light, its
 * reflections and its short-range occlusion — which darkens the mat at the block's foot too, with a
 * history of its own — are off. That hides no interaction this chart judges: the ray reads the
 * depth whatever lit it; the shadow cache, the occlusion and the bounce have their charts, and the
 * chart of them all at once holds their meeting.
 */
import type { Chart, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { GHOST_CONTROLS, ghostDressed } from './ghost.ts'
import { keepFrom, keepOut, room } from './room.ts'

const FOV = 40
/** Where everything stands once the motion stops: the block on the mat, the eye above, its aim. */
const REST: ChartPose = { mover: [0, 0.27, 0], eye: [0.5, 2, 5], target: [0.5, 0.2, 0] }
const BLOCK_FROM: Vec3 = [2.4, 0.27, 0]
const STRAFE: Vec3 = [-2.2, 0, 0]
const SECONDS = 1.5
/** The block's half sizes; how far beyond its foot its contact shadow may reach, metres. */
const BLOCK: Vec3 = [0.25, 0.25, 0.25]
const SHADOW_REACH = 0.4
/** The sun's contact shadow, a share of the screen's height at the pixel's depth. */
const CONTACT = 0.1
const MAT: Vec3 = [7, 0.02, 4]
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.2]
const PILLAR: Vec3 = [0.2, 1.5, 0.2]

export const contactShadow: Chart<GhostDressed> = {
  id: 'contact-shadow',
  title: 'Contact shadow: a block on a white mat',
  shows:
    'A white block slides and stops on a white mat, its contact shadow darkening the mat at its foot, or the camera slides past a pillar. The block casts no shadow of the sun and is lit by nothing, so only its contact shadow can trail.',
  right:
    'Once all stops, the mat where the block passed is as bright as around it. While it moves, the dark line stays at its foot and none is left behind.',
  proof: 'tests/gpu/ghost/contact-shadow.gpu.ts',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: -2.5, sunContact: CONTACT })
    keepOut(world, { indirect: true, reflections: true, occlusion: true })
    const mat = object.mesh(
      geometry.box(...MAT),
      material.meshStandard({ color: '#f2f2f2', roughness: 0.95 }),
    )
    mat.position.y = MAT[1] / 2
    const block = object.mesh(
      geometry.box(2 * BLOCK[0], 2 * BLOCK[1], 2 * BLOCK[2]),
      material.meshStandard({ color: '#000000', emissive: '#e8e8e8', emissiveIntensity: 1 }),
    )
    keepFrom(block, { shadow: true })
    const pillar = object.mesh(
      geometry.box(2 * PILLAR[0], 2 * PILLAR[1], 2 * PILLAR[2]),
      material.meshStandard({ color: '#b4b4b4', roughness: 0.8 }),
    )
    keepFrom(pillar, { shadow: true, contact: true })
    pillar.position.set(...PILLAR_AT)
    world.scene.add(mat, block, pillar)
    const reach = (half: number) => half + SHADOW_REACH
    return ghostDressed(world, block, {
      rest: REST,
      from: BLOCK_FROM,
      strafe: STRAFE,
      seconds: SECONDS,
      fov: FOV,
      signature: [-1 / 3, -1 / 3, -1 / 3],
      boxes: ({ mover }) => [
        { centre: mover, half: BLOCK },
        { centre: [mover[0], MAT[1], mover[2]], half: [reach(BLOCK[0]), MAT[1], reach(BLOCK[2])] },
        { centre: PILLAR_AT, half: PILLAR },
      ],
    })
  },
}
