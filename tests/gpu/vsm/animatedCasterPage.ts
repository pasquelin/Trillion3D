// A desk lamp that moves, lit by a shadow-casting spot, on a real world runtime on Dawn: the scene
// of the `keyframes-by-hand` example (a desk, a wall, a hierarchy `hero` of a base and three joint
// groups `lower`, `upper`, `head` holding the meshes, a spot light `beam` in the head that casts no
// shadow, a room spot light that does, a mixer playing keyed tracks of the position, the heading and
// the three joint angles). The same final pose is reached four ways, in a fresh world each:
//   - mixer:  the mixer plays the clip, then stops where it stands;
//   - script: the frame loop writes the joints and the position, frame by frame, as the mixer did;
//   - jump:   the pose is written once, after the world opened with the lamp at its rest place;
//   - fresh:  the pose is set before the world's first frame, nothing ever moved.
// After the same settle frames, the four images must be the same one: a shadow that holds a pose
// the caster has left is a trail. (`animated-caster-trails.gpu.ts` compares them.) Where a way
// differs, the page reads where, and plays the ways again with one part of the engine cut at a time
// (`CUTS`): the part whose cut leaves no difference holds the pose the lamp left.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { animation } from '../../../packages/sdk-core/src/world/animation/family.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { lamp, hopClip, paint, poseOf, writePose, type Pose } from './animatedCasterLamp.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'
import { drawnPixels } from '../../kit/device/sceneImageProof.ts'
import {
  against,
  whereDiffers,
  type Image,
  type Reading,
  type Way,
  type Where,
} from './animatedCasterReading.ts'

/** Frames the lamp moves. */
const MOVE_FRAMES = 240
/** The clip plays this fast, so that its stop falls inside a hop, away from its rest pose. */
const SPEED = 1.5
/** The ways the lamp reaches its final pose, beside the fresh lamp. */
const WAYS: readonly Way[] = ['mixer', 'script', 'jump']

type World = ReturnType<typeof createWorld>

/** What a world leaves out: settings of its own (`world`), the room spot's shadow (`roomShadow` false). */
type SceneCut = { world?: Record<string, unknown>; roomShadow?: boolean }

/** The parts a residue is looked for in, each cut alone: the shadow maps' cache, the cache's stale of a box hidden in
 *  the last depth pyramid, the room spot's shadow, the indirect light (screen probes, reflections, occlusion). */
const CUTS: Record<string, SceneCut> = {
  shadowCache: { world: { shadowCache: false } },
  staleHiddenBox: { world: { shadowCacheInvalidateUseHzb: false } },
  roomShadow: { roomShadow: false },
  indirect: {
    world: { screenProbes: false, reflectionQuality: 'off', ambientOcclusionIntensity: 0 },
  },
}

/** The example's desk, wall, board and the things on them. */
function furnish(world: World) {
  const put = (
    shape: ReturnType<typeof geometry.box>,
    paintOf: ReturnType<typeof paint>,
    at: [number, number, number],
    turn = 0,
  ) => {
    const mesh = object.mesh(shape, paintOf)
    mesh.position.set(...at)
    mesh.rotation.set(0, turn, 0)
    world.scene.add(mesh)
  }
  put(geometry.box(14, 0.3, 7), paint('#6b4128', 0.45), [0, -0.15, 0])
  put(geometry.box(16, 9, 0.3), paint('#c9bba5', 0.9), [0, 4, -3.6])
  put(geometry.box(4.4, 2.6, 0.08), paint('#a8784c', 0.95), [1.6, 3.4, -3.42])
  ;['#f4e27a', '#f2a7a0', '#a9d8c2', '#f7f3ea', '#9ec3f0'].forEach((color, k) =>
    put(
      geometry.box(0.7, 0.8, 0.02),
      paint(color, 0.9),
      [0.1 + k * 0.72, 3.2 + (k % 2) * 0.55, -3.37],
      (k - 2) * 0.02,
    ),
  )
  ;['#8c2f39', '#2f5d8c', '#d9a441', '#3d6b45'].forEach((color, k) =>
    put(
      geometry.box(1.5 - k * 0.1, 0.24, 1.1),
      paint(color, 0.7),
      [-5, 0.12 + k * 0.24, -1.2],
      k * 0.12 - 0.15,
    ),
  )
  put(geometry.cylinder(0.32, 0.3, 0.7, 32), paint('#e9e4dc', 0.3), [4.5, 0.35, -0.9])
  put(geometry.torus(0.2, 0.05, 10, 24), paint('#e9e4dc', 0.3), [4.84, 0.38, -0.9])
  put(geometry.cylinder(0.26, 0.26, 0.8, 24, 1, true), paint('#2f3540', 0.5, 0.6), [3.8, 0.4, -2.2])
  ;['#e04f3f', '#f2c14e', '#3d7ec9'].forEach((color, k) =>
    put(geometry.cylinder(0.03, 0.03, 1.1, 8), paint(color, 0.5), [
      3.72 + k * 0.08,
      0.75,
      -2.2 + (k - 1) * 0.07,
    ]),
  )
  put(geometry.box(2.2, 0.01, 1.6), paint('#f5f1e8', 0.95), [-0.6, 0.005, 1.8], 0.12)
}

/** A fresh world with the example's desk, lamp and lights, under `cut`; the lamp at its rest place, or at `pose` from the
 *  first frame on. */
async function openScene(canvas: HTMLCanvasElement, cut: SceneCut, pose?: Pose) {
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
    exposureMethod: 'manual',
    exposureApplyPhysicalCamera: false,
    // The worlds draw different numbers of images before the read: they are compared on one phase of the noise.
    freezeTemporalSequences: true,
    ...cut.world,
  } as Parameters<typeof createWorld>[1])
  await world.ready
  world.exposure = 1
  world.scene.background = math.color('#15171d')
  const hero = lamp()
  hero.position.set(-2.4, 0, 0.3)
  if (pose) writePose(hero, pose)
  world.scene.add(hero)
  // The bulb lights the desk: a spot in the head; it casts no shadow, it sits inside the bulb.
  const beam = light.spot({
    color: '#fff1c8',
    intensity: 40,
    intensityUnits: 'candelas',
    distance: 8,
    outerConeAngle: 0.7,
    innerConeAngle: 0.28,
    position: [0.38, 0, 0],
    target: [2, 0, 0],
    castShadow: false,
  })
  hero.getObjectByName('head')!.add(beam, beam.target)
  furnish(world)
  // A warm spot from high on the left throws the lamp's shadow across the desk and wall.
  world.scene.add(
    light.spot({
      color: '#ffd4a3',
      intensity: 650,
      intensityUnits: 'candelas',
      distance: 30,
      outerConeAngle: 0.62,
      innerConeAngle: 0.279,
      position: [-7, 10, 8],
      castShadow: cut.roomShadow !== false,
    }),
    light.hemisphere({ color: '#8aa4ff', groundColor: '#3b2c22', intensity: 0.7 }),
  )
  world.camera.position.set(1.2, 3.3, 8.6)
  world.camera.lookAt(0, 1.1, 0)
  world.camera.updateMatrixWorld(true)
  // `world.ready` is the device: the first session opens after the quality is decided (the benchmark of an `auto` world) and the models are loaded, and a frame drawn before draws nothing and
  // steps no clip. The motion starts once the session stands, so that its frames are the ones that move the lamp.
  for (let opened = false, i = 0; !opened; i++) {
    if (i >= OPENING_FRAMES)
      throw new Error(`the world drew nothing after ${OPENING_FRAMES} frames`)
    world.render()
    await animationFrame()
    try {
      sessionOf(world)
      opened = true
    } catch {
      /* not drawing yet */
    }
  }
  return { world, hero }
}

/** The most frames a world is given to open its session. */
const OPENING_FRAMES = 1200

const frame = async (world: World) => {
  await animationFrame()
  world.render()
}

/** The view held (`settleBy`, the proofs' own wait), then its pages resident and the image read: a lamp that is still turning static is no settled view. */
async function settle(world: World, canvas: HTMLCanvasElement): Promise<Image> {
  const held = await settleBy(sessionOf(world).gpuDevice, () => {
    world.render()
    return lastFrameOf(world)
  })
  if (!held) throw new Error("the view did not hold within the proofs' settle budget")
  await world.awaitPages()
  return { pixels: Uint8Array.from(await sessionOf(world).capture()), width: canvas.width }
}

/** One case in a fresh world under `cut`: `pose` sets the lamp before the first frame, `before` once the world opened,
 *  `drive` acts before each move frame, `observe` reads after it, `after` acts once the motion is over; the image is read
 *  once the view holds. */
async function runCase(
  cut: SceneCut,
  steps: {
    pose?: Pose
    before?: (hero: Object3D) => void
    drive?: (hero: Object3D, frame: number) => void
    observe?: (hero: Object3D, frame: number) => void
    after?: (hero: Object3D) => void
  },
) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'width:320px;height:180px;display:block'
  document.body.append(canvas)
  const { world, hero } = await openScene(canvas, cut, steps.pose)
  try {
    steps.before?.(hero)
    for (let i = 0; i < MOVE_FRAMES; i++) {
      steps.drive?.(hero, i)
      await frame(world)
      steps.observe?.(hero, i)
    }
    steps.after?.(hero)
    return await settle(world, canvas)
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The ways of `ways` under `cut`, each in a fresh world, and the fresh lamp at the pose the clip stopped on: the
 *  mixer always first, its poses the ones the others take. */
async function playWays(cut: SceneCut, ways: readonly Way[]) {
  // MIXER: the clip plays, each frame's pose is kept; then it stops where it stands.
  const trajectory: Pose[] = []
  let mixer: ReturnType<typeof animation.createMixer> | undefined
  const images: Partial<Record<Way, Image>> = {}
  images.mixer = await runCase(cut, {
    before: (hero) => {
      mixer = animation.createMixer(hero)
      const action = mixer.clipAction(hopClip())
      action.loop = 'once'
      action.timeScale = SPEED
      action.play()
    },
    observe: (hero) => trajectory.push(poseOf(hero)),
    after: () => mixer!.stopAll(),
  })
  const finalPose = trajectory[trajectory.length - 1]
  // SCRIPT: the same poses, frame by frame, written by the loop; nothing else moves.
  if (ways.includes('script'))
    images.script = await runCase(cut, { drive: (hero, i) => writePose(hero, trajectory[i]) })
  // JUMP: the final pose written once, the world opened with the lamp at rest.
  if (ways.includes('jump'))
    images.jump = await runCase(cut, { before: (hero) => writePose(hero, finalPose) })
  // FRESH: the final pose from the first frame on.
  const fresh = await runCase(cut, { pose: finalPose })
  return { trajectory, images, fresh }
}

/** Where each way of `images` differs from `fresh`, the mixer against the script, and the mixer and the jump played again
 *  under each cut (`CUTS`), against their own fresh lamp: the count of differing pixels, or the error that refused the cut. */
async function residueOf(
  images: Partial<Record<Way, Image>>,
  fresh: Image,
): Promise<NonNullable<Reading['residue']>> {
  const where: Partial<Record<Way, Where>> = {}
  for (const way of WAYS) where[way] = whereDiffers(images[way]!, fresh.pixels)
  const cuts: NonNullable<Reading['residue']>['cuts'] = {}
  for (const [name, cut] of Object.entries(CUTS))
    cuts[name] = await playWays(cut, ['jump'])
      .then((played) => ({
        mixer: against(played.images.mixer!.pixels, played.fresh.pixels).differing,
        jump: against(played.images.jump!.pixels, played.fresh.pixels).differing,
      }))
      .catch((error: unknown) => String(error))
  return {
    mixerAgainstScript: against(images.mixer!.pixels, images.script!.pixels),
    where,
    cuts,
  }
}

export async function run(): Promise<Reading> {
  const { trajectory, images, fresh } = await playWays({}, WAYS)
  const image = (way: Way) => images[way]!.pixels
  const reading: Reading = {
    errors: [],
    finalPose: trajectory[trajectory.length - 1],
    firstPose: trajectory[0],
    midPose: trajectory[trajectory.length >> 1],
    against: {
      mixer: against(image('mixer'), fresh.pixels),
      script: against(image('script'), fresh.pixels),
      jump: against(image('jump'), fresh.pixels),
    },
    drawn: {
      mixer: drawnPixels(image('mixer')),
      script: drawnPixels(image('script')),
      jump: drawnPixels(image('jump')),
      fresh: drawnPixels(fresh.pixels),
    },
  }
  if (WAYS.some((way) => reading.against[way].differing > 0))
    reading.residue = await residueOf(images, fresh)
  return reading
}
