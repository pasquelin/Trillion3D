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
// what it drew before its lamp first moved (`Opening`) and what its hold drew for after the motion
// (`Tail`). Where a way differs, the page reads where, and plays the ways again — drawn on past
// their hold, and with one part of the engine cut at a time — (`animatedCasterResidue.ts`): each
// reading names a candidate cause. Each world is read as its view held (`animatedCasterWorld.ts`): the
// lamp's pose and world matrices, the pixels it covers, and its local lights' shadow mask.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { animation } from '../../../packages/sdk-core/src/world/animation/family.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { furnish, lamp, hopClip, poseOf, writePose, type Pose } from './animatedCasterLamp.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'
import { drawnPixels } from '../../kit/device/sceneImageProof.ts'
import {
  WAYS,
  followOpening,
  tailOf,
  type Case,
  type Image,
  type Played,
  type Reading,
  type Way,
} from './animatedCasterReading.ts'
import { residueOf, type SceneCut } from './animatedCasterResidue.ts'
import { apartOnLamp, atReadOf, maskOf, masksApart, readWorld } from './animatedCasterWorld.ts'

/** Frames the lamp moves. */
const MOVE_FRAMES = 240
/** The clip plays this fast, so that its stop falls inside a hop, away from its rest pose. */
const SPEED = 1.5
/** The images a world of the late play is drawn on past its hold (`late`): twice the surface cache's settle at the
 *  defaults (256 updates), so that every history its image reads has run as long again as the longest hold. */
const LATE_IMAGES = 512

type World = ReturnType<typeof createWorld>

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
  const opening = followOpening(world)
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
  furnish(world.scene)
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
  return { world, hero, opening }
}

/** The most frames a world is given to open its session. */
const OPENING_FRAMES = 1200

const frame = async (world: World) => {
  await animationFrame()
  world.render()
}

/** The view held (`settleBy`, the proofs' own wait), then its pages resident and the image read with the calls the hold
 *  took: a lamp that is still turning static is no settled view (its dynamic pages are drawn again each image, the maps
 *  unsettled). */
async function settle(world: World, canvas: HTMLCanvasElement) {
  let calls = 0
  const held = await settleBy(sessionOf(world).gpuDevice, () => {
    world.render()
    calls++
    return lastFrameOf(world)
  })
  if (!held) throw new Error(`the view never held, drawn for ${lastFrameOf(world)?.drawnBecause}`)
  await world.awaitPages()
  const pixels = Uint8Array.from(await sessionOf(world).capture())
  const image: Image = { pixels, width: canvas.width }
  return { image, calls }
}

/** The motion over, the image read once the view holds, what the hold drew for (`tailOf`) and the world as it held —
 *  `hero`'s pose and matrices, the local lights' shadow mask the frame left (`readWorld`), none of no size under a cut
 *  of the room spot's shadow (`cut.roomShadow`, no lamp then draws a local shadow); with `late`, the world drawn on
 *  for `LATE_IMAGES` images past its hold (a reader that draws a still view, `drawStill`: every history the image reads
 *  runs on as in a view that moves), and its image and local lights' shadow mask read once it holds again. */
async function settleCase(
  world: World,
  canvas: HTMLCanvasElement,
  hero: Object3D,
  { late, cut }: { late: boolean; cut: SceneCut },
): Promise<Case> {
  const why = await world.diagnostic.why.open()
  try {
    const { image, calls } = await settle(world, canvas)
    const tail = tailOf(why.read())
    const masks = await maskOf(sessionOf(world).gpuDevice!, cut.roomShadow !== false)
    const read = readWorld(image.pixels, image.width, hero, world.camera, calls, masks)
    if (!late) return { image, tail, read }
    const drawing = await world.diagnostic.time.open({ drawStill: true })
    try {
      for (let i = 0; i < LATE_IMAGES; i++) await frame(world)
    } finally {
      drawing.close()
    }
    const again = (await settle(world, canvas)).image
    const lateMasks = await maskOf(sessionOf(world).gpuDevice!, cut.roomShadow !== false)
    return { image, tail, read, late: again, lateMasks }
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
  const { world, hero, opening } = await openScene(canvas, cut, steps.pose)
  try {
    // No image is drawn between here and the lamp's first move: `before`'s, or the first frame's `drive`.
    opening.move()
    steps.before?.(hero)
    for (let i = 0; i < MOVE_FRAMES; i++) {
      steps.drive?.(hero, i)
      await frame(world)
      steps.observe?.(hero, i)
    }
    steps.after?.(hero)
    const settled = await settleCase(world, canvas, hero, { late: steps.late === true, cut })
    return { ...settled, opening: opening.read() }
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
  // Each world as its view held, against the fresh lamp's.
  const read = (way: Way | 'fresh') => cases[way]!.read
  const fresh = read('fresh')
  const movedApart = (way: Way) => masksApart(read('mixer').masks, read(way).masks)
  const reading: Reading = {
    errors: [],
    finalPose: trajectory[trajectory.length - 1],
    firstPose: trajectory[0],
    midPose: trajectory[trajectory.length >> 1],
    against: {
      mixer: apartOnLamp(read('mixer'), fresh),
      script: apartOnLamp(read('script'), fresh),
      jump: apartOnLamp(read('jump'), fresh),
    },
    masks: {
      mixer: masksApart(read('mixer').masks, fresh.masks),
      script: masksApart(read('script').masks, fresh.masks),
      jump: masksApart(read('jump').masks, fresh.masks),
    },
    movedMasks: { script: movedApart('script'), jump: movedApart('jump') },
    atRead: {
      mixer: atReadOf(read('mixer'), fresh),
      script: atReadOf(read('script'), fresh),
      jump: atReadOf(read('jump'), fresh),
      fresh: atReadOf(fresh, fresh),
      freshMatrices: fresh.matrices,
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
    openings: {
      mixer: cases.mixer!.opening,
      script: cases.script!.opening,
      jump: cases.jump!.opening,
      fresh: cases.fresh!.opening,
    },
  }
  if (WAYS.some((way) => reading.against[way].differing > 0))
    reading.residue = await residueOf(first, reading.against, playWays)
  return reading
}
