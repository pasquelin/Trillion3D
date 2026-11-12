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
// the caster has left is a trail. (`animated-caster-trails.gpu.ts` compares them.) Each world tells
// what its hold drew for after the motion (`Tail`). Where a way differs, the page reads where, and
// plays the ways again — drawn on past their hold, and with one part of the engine cut at a time —
// (`animatedCasterResidue.ts`): each reading names a candidate cause.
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
  WAYS,
  against,
  tailOf,
  type Case,
  type Image,
  type Played,
  type Reading,
  type Way,
} from './animatedCasterReading.ts'
import { residueOf, type SceneCut } from './animatedCasterResidue.ts'

/** Frames the lamp moves. */
const MOVE_FRAMES = 240
/** The clip plays this fast, so that its stop falls inside a hop, away from its rest pose. */
const SPEED = 1.5
/** The images a world of the late play is drawn on past its hold (`late`): twice the surface cache's settle at the
 *  defaults (256 updates), so that every history its image reads has run as long again as the longest hold. */
const LATE_IMAGES = 512

type World = ReturnType<typeof createWorld>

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
  if (!held) throw new Error(`the view never held, drawn for ${lastFrameOf(world)?.drawnBecause}`)
  await world.awaitPages()
  return { pixels: Uint8Array.from(await sessionOf(world).capture()), width: canvas.width }
}

/** The motion over, the image read once the view holds and what the hold drew for (`tailOf`); with `late`, the world
 *  drawn on for `LATE_IMAGES` images past its hold (a reader that draws a still view, `drawStill`: every history the
 *  image reads runs on as in a view that moves), and its image read once it holds again. */
async function settleCase(world: World, canvas: HTMLCanvasElement, late: boolean): Promise<Case> {
  const why = await world.diagnostic.why.open()
  try {
    const image = await settle(world, canvas)
    const tail = tailOf(why.read())
    if (!late) return { image, tail }
    const drawing = await world.diagnostic.time.open({ drawStill: true })
    try {
      for (let i = 0; i < LATE_IMAGES; i++) await frame(world)
    } finally {
      drawing.close()
    }
    return { image, tail, late: await settle(world, canvas) }
  } finally {
    why.close()
  }
}

/** One case in a fresh world under `cut`: `pose` sets the lamp before the first frame, `before` once the world opened,
 *  `drive` acts before each move frame, `observe` reads after it, `after` acts once the motion is over; the image is read
 *  once the view holds, and again past the hold with `late` (`settleCase`). */
async function runCase(
  cut: SceneCut,
  steps: {
    pose?: Pose
    before?: (hero: Object3D) => void
    drive?: (hero: Object3D, frame: number) => void
    observe?: (hero: Object3D, frame: number) => void
    after?: (hero: Object3D) => void
    late?: boolean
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
    return await settleCase(world, canvas, steps.late === true)
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The ways of `ways` under `cut`, each in a fresh world, and the fresh lamp at the pose the clip stopped on: the
 *  mixer always first, its poses the ones the others take. With `late`, every world but a second fresh lamp is drawn
 *  on past its hold (`settleCase`), and that second fresh lamp is played: the floor two worlds of one history differ by. */
async function playWays(cut: SceneCut, ways: readonly Way[], late = false): Promise<Played> {
  // MIXER: the clip plays, each frame's pose is kept; then it stops where it stands.
  const trajectory: Pose[] = []
  let mixer: ReturnType<typeof animation.createMixer> | undefined
  const cases: Played['cases'] = {}
  cases.mixer = await runCase(cut, {
    before: (hero) => {
      mixer = animation.createMixer(hero)
      const action = mixer.clipAction(hopClip())
      action.loop = 'once'
      action.timeScale = SPEED
      action.play()
    },
    observe: (hero) => trajectory.push(poseOf(hero)),
    after: () => mixer!.stopAll(),
    late,
  })
  const finalPose = trajectory[trajectory.length - 1]
  // SCRIPT: the same poses, frame by frame, written by the loop; nothing else moves.
  if (ways.includes('script'))
    cases.script = await runCase(cut, { drive: (hero, i) => writePose(hero, trajectory[i]), late })
  // JUMP: the final pose written once, the world opened with the lamp at rest.
  if (ways.includes('jump'))
    cases.jump = await runCase(cut, { before: (hero) => writePose(hero, finalPose), late })
  // FRESH: the final pose from the first frame on.
  cases.fresh = await runCase(cut, { pose: finalPose, late })
  if (late) cases.fresh2 = await runCase(cut, { pose: finalPose })
  return { trajectory, cases }
}

export async function run(): Promise<Reading> {
  const first = await playWays({}, WAYS)
  const { trajectory, cases } = first
  const image = (way: Way | 'fresh') => cases[way]!.image.pixels
  const reading: Reading = {
    errors: [],
    finalPose: trajectory[trajectory.length - 1],
    firstPose: trajectory[0],
    midPose: trajectory[trajectory.length >> 1],
    against: {
      mixer: against(image('mixer'), image('fresh')),
      script: against(image('script'), image('fresh')),
      jump: against(image('jump'), image('fresh')),
    },
    drawn: {
      mixer: drawnPixels(image('mixer')),
      script: drawnPixels(image('script')),
      jump: drawnPixels(image('jump')),
      fresh: drawnPixels(image('fresh')),
    },
    tails: {
      mixer: cases.mixer!.tail,
      script: cases.script!.tail,
      jump: cases.jump!.tail,
      fresh: cases.fresh!.tail,
    },
  }
  if (WAYS.some((way) => reading.against[way].differing > 0))
    reading.residue = await residueOf(first, reading.against, playWays)
  return reading
}
