/**
 * SHADOW CACHE (#1598): the virtual shadow maps keep their pages from image to image — the sun's
 * clipmap and each local light's maps, two caches, each page drawn once and kept while nothing it
 * holds changes (`docs/shadows/pages-and-the-pool.md`). What takes a page away: a placement that
 * moved has the pages of its old box and of its new one staled the image it moves
 * (`lighting/shadows/casters/castDiffWgsl.ts`, `castDiff.ts`; `docs/shadows/metrics.md`, "Moving
 * objects"), a placement that settles has the places it passed staled whole, and the staled pages
 * are drawn again in that image: none waits (`tests/gpu/vsm/camera-stop.gpu.ts`). The lamp proof
 * (`tests/gpu/vsm/animated-caster-trails.gpu.ts`) holds a lamp reached four ways; this chart gives
 * the cache a world a person can look at.
 *
 * The chart: a block that gives off a white light of its own glides and stops 0.7 m above a white
 * mat, under the room's sun and a lamp overhead, both casting shadows; its two shadows lie on the
 * mat. A darkness left on the mat where a shadow no longer falls is a page the cache kept: a trail.
 * A grey pillar in the foreground hides and uncovers the mat under the strafing camera.
 *
 * Kept out, so that the shadow cache alone can leave a dark trail: the temporal antialiasing is off —
 * its history would hold the shadow's darkness where it passed —, and so are the indirect light,
 * the reflections and the short-range occlusion, three histories more; the block is lit by nothing,
 * its own light white, so its own image holds no darkness; the pillar casts no shadow, the block's
 * are the ones read; no light casts a contact shadow. That hides no interaction this chart judges:
 * the maps are drawn whatever the image keeps; the resolve, the bounce and the occlusion have their
 * charts, and the chart of them all at once holds their meeting.
 */
import type { Chart, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { GHOST_CONTROLS, ghostDressed } from './ghost.ts'
import { keepFrom, keepOut, room, SUN_AT } from './room.ts'

const FOV = 40
/** Where everything stands once the motion stops: the block above the mat, the eye, its aim. */
const REST: ChartPose = { mover: [0, 0.9, 0], eye: [0.5, 2.6, 5.5], target: [0.5, 0.3, 0] }
const BLOCK_FROM: Vec3 = [2.2, 0.9, 0]
const STRAFE: Vec3 = [-2.2, 0, 0]
const SECONDS = 1.5
const BLOCK: Vec3 = [0.2, 0.2, 0.2]
/** Where the lamp overhead stands. */
const LAMP: Vec3 = [0.5, 4, 0.5]
/** How far round a shadow's middle its penumbra and its slant reach on the mat, metres. */
const SHADOW_HALF = 0.6
const MAT: Vec3 = [7, 0.02, 4]
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.2]
const PILLAR: Vec3 = [0.2, 1.5, 0.2]

/** Where the shadow of the point `at` falls on the mat from a light at `from` — a point light's,
 *  or, for the sun, whose light comes from its place toward the origin, `parallel`. */
function shadowOn(at: Vec3, from: Vec3, parallel: boolean): Vec3 {
  const d = parallel
    ? [-from[0], -from[1], -from[2]]
    : [at[0] - from[0], at[1] - from[1], at[2] - from[2]]
  const t = (MAT[1] - at[1]) / d[1]!
  return [at[0] + d[0]! * t, MAT[1], at[2] + d[2]! * t]
}

export const shadowCache: Chart<GhostDressed> = {
  id: 'shadow-cache',
  title: 'Shadow cache: a block above a white mat',
  shows:
    'A white block glides and stops above a white mat, its shadows from the sun and from a lamp on the mat, or the camera slides past a pillar. The image keeps no memory and nothing bounces, so only the cached shadow maps can trail.',
  right:
    'Once all stops, the mat where the shadows passed is as bright as around them. While it moves, each shadow follows the block and none is left behind.',
  proof: 'tests/gpu/ghost/shadow-cache.gpu.ts',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    const { geometry, light, material, object } = engine
    room(world, engine, { wallZ: -2.5 })
    keepOut(world, { temporal: true, indirect: true, reflections: true, occlusion: true })
    const mat = object.mesh(
      geometry.box(...MAT),
      material.meshStandard({ color: '#f2f2f2', roughness: 0.95 }),
    )
    mat.position.y = MAT[1] / 2
    const block = object.mesh(
      geometry.box(2 * BLOCK[0], 2 * BLOCK[1], 2 * BLOCK[2]),
      material.meshStandard({ color: '#000000', emissive: '#e8e8e8', emissiveIntensity: 1 }),
    )
    const pillar = object.mesh(
      geometry.box(2 * PILLAR[0], 2 * PILLAR[1], 2 * PILLAR[2]),
      material.meshStandard({ color: '#b4b4b4', roughness: 0.8 }),
    )
    keepFrom(pillar, { shadow: true })
    pillar.position.set(...PILLAR_AT)
    const lamp = light.spot({
      color: '#ffffff',
      intensity: 40,
      intensityUnits: 'candelas',
      distance: 12,
      outerConeAngle: 0.8,
      innerConeAngle: 0.5,
      position: [...LAMP],
      castShadow: true,
    })
    world.scene.add(mat, block, pillar, lamp)
    const footprint = (centre: Vec3) => ({
      centre,
      half: [SHADOW_HALF, MAT[1], SHADOW_HALF] as Vec3,
    })
    return ghostDressed(world, block, {
      rest: REST,
      from: BLOCK_FROM,
      strafe: STRAFE,
      seconds: SECONDS,
      fov: FOV,
      signature: [-1 / 3, -1 / 3, -1 / 3],
      boxes: ({ mover }) => [
        { centre: mover, half: BLOCK },
        footprint(shadowOn(mover, SUN_AT, true)),
        footprint(shadowOn(mover, LAMP, false)),
        { centre: PILLAR_AT, half: PILLAR },
      ],
    })
  },
}
