// A capture is the instant it is asked at (#1598): it draws frames of the view alone — the
// reference's hold and samples, a view drawn aside —, never a frame of the world. Between two
// frames of a play it steps no clock, no clip, no physics and runs none of the world's frame hooks,
// so the frames after it are those a play without it draws: the same scripted world played twice
// through the world's own frame — its step ahead of the draw, its hooks after it — reaches the
// same poses at every frame after the capture, and the capture moves none of them.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/kit.fixture.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { referenceCapture, type ReferenceMetrics } from '../../frame/reference/referenceCapture.ts'
import { referenceOptions } from '../../frame/reference/referenceMode.ts'
import { createStepClock } from '../../physics/step/kit.fixture.ts'
import type { MeasuredWorld } from '../../session/explorer.ts'
import { createWorldFrames } from '../../session/world/frames/frames.ts'
import { runtimeOf, sessionStandIn, type Open } from '../../session/world/runtime.fixture.ts'
import { Scene } from '../../session/world/scene.ts'
import { awaitViewPages, registerWorld } from '../../session/world/session.ts'
import { capture } from './index.ts'

/** The display's refresh the frames are drawn on, ms, and the first frame's timestamp. */
const REFRESH_MS = 1000 / 120
const START_MS = 1000
/** The frames of a play, the one its capture is taken after, the size of its image. */
const FRAMES = 24
const CAPTURED_AT = 6
const SIZE = { width: 2, height: 2 }
/** The frames the view takes to hold its image in a capture, as the ragdoll's references did. */
const HOLD = 36
/** How fast the page shoves the body, m/s, what a step keeps of its speed, how far the page's hook
 *  lifts its marker each frame drawn, m. */
const SHOVE = 2
const SLOWING = 0.99
const NOTCH = 0.01

/** The display's timeline the world's frames read their timestamps on (`frameStartInto`), as a page
 *  has one: written ahead of each frame, standing between two. The page shown, at the address a
 *  world built in code reads its sources against where it has one (`source.ts`). */
function installTimeline(t: TestContext) {
  const timeline = { currentTime: START_MS },
    previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { timeline, visibilityState: 'visible', baseURI: 'http://localhost/' },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
  return timeline
}

/** Every node's world matrix under `scene`, composed, in the scene's order: the world's poses. */
function posesOf(scene: Object3D) {
  scene.updateMatrixWorld(true)
  const poses: number[] = []
  scene.traverse((node) => {
    for (const value of node.matrixWorld.elements) poses.push(value)
  })
  return poses
}

/**
 * The physics of a world as its session steps it (`physics/session/sessionFrame.ts`), its worker a
 * stand-in that answers at once: each frame's seconds owed in fixed steps by the session's own
 * clock (`createStepClock`), the body drawn at the clock's drawn time — where the frame before left
 * it, between the two states about it —, then the steps owed asked of the worker, which slides the
 * body by its speed, slowed a step at a time. `shove` gives it a speed from its next step on.
 */
function slidingPhysics(body: Object3D) {
  const clock = createStepClock(PHYSICS_STEP)
  const states = [0]
  let asked = 0,
    speed = 0
  return {
    shove: (metresPerSecond: number) => void (speed = metresPerSecond),
    time(seconds: number) {
      asked += clock.frame(seconds)
    },
    frame() {
      const { step, owed } = clock.drawn
      const from = states[Math.max(0, step)]!,
        to = states[Math.max(0, step + 1)] ?? from
      body.position.x = from + ((to - from) * owed) / PHYSICS_STEP
      for (; asked > 0; asked--) {
        speed *= SLOWING
        states.push(states.at(-1)! + speed * PHYSICS_STEP)
      }
      return true
    },
  }
}

/** The physics a world's frame steps (`frames/frames.ts`). */
type Physics = ReturnType<typeof slidingPhysics>

/**
 * A world of `scene` wired as `createWorld` wires one (`worldParts.ts`, `worldRuntime.ts`) on a
 * session stand-in in reference mode: its frames (`createWorldFrames`) step the scene and `physics`
 * ahead of each frame and run the world's hooks after it; `render` is its page's frame
 * (`world.render`), `frame` its own loop's (`interactive.ts`, `drawFrame`). Its capture is the
 * reference capture's own (`referenceCapture.ts`): the view held `HOLD` frames, then its samples,
 * each a frame of the session alone, as the engine's session draws them (`explorer.ts`,
 * `sessionReference`). `held` is what its last capture drew.
 */
async function referenceWorld(scene: Scene, physics: Physics) {
  const frames = createWorldFrames()
  const { session } = sessionStandIn()
  const reference = referenceOptions({
    manifestUrl: 'm.json',
    reference: { factor: 8, holdFrames: 64 },
  }).reference!
  let drawn = 0,
    sampling = false
  const shown = (): ReferenceMetrics =>
    sampling
      ? { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'forced' }
      : drawn >= HOLD
        ? { frameVerdict: 'still', frameHeld: true, drawnBecause: null }
        : { frameVerdict: 'drawn', frameHeld: false, drawnBecause: 'shadowsPending' }
  Object.assign(session, {
    render: () => ({ displayRefreshMs: REFRESH_MS }),
    awaitPages: async () => {},
    reference: reference.mode,
    capture: referenceCapture(reference, {
      render: () => void (session.render(), drawn++),
      metrics: () => ({ renderWidth: SIZE.width, renderHeight: SIZE.height, ...shown() }),
      read: async () => new Uint8Array(SIZE.width * SIZE.height * 4),
      settle: async () => {},
      stand: () => (
        (drawn = 0),
        {
          settleExposure() {},
          beginSamples: async () => void (sampling = true),
          sample() {},
          sampleDrawn() {},
          release: () => void (sampling = false),
        }
      ),
      now: () => 0,
    }),
  })
  const open = (async () => session) as unknown as Open
  const failed = (error: unknown) => assert.fail(String(error))
  const runtime = runtimeOf(scene, Promise.resolve(), failed, open, undefined, undefined, {
    frame: (metrics) => frames.dispatch(metrics),
    drawn: () => frames.last !== null,
  })
  const step = () => void frames.step(null, scene, physics)
  const view = () => runtime.explorer as MeasuredWorld | null
  const world = { render: () => void runtime.render(step) }
  const awaitPages = () => awaitViewPages(runtime, view)
  registerWorld(world, { session: view, last: () => frames.last, awaitPages }, { particles: [] })
  await runtime.drawable({})
  return {
    world,
    frames,
    frame() {
      runtime.beforeFrame(step)
      runtime.afterDraw(view()!.render())
    },
    held: () => reference.mode.last?.holdFrames,
    dispose: runtime.dispose,
  }
}

/**
 * A play of a scripted world, its capture taken after frame `captured` where given, between two
 * frames as the bench takes a reference: the page shoves a body at the first frame, which its
 * physics slides (`slidingPhysics`), and a hook of the page lifts a marker one notch each frame
 * drawn, as a page's staging walks a step a frame (`ragdollStage.ts`). Each frame is drawn at its
 * timestamp on the display's timeline, which stands while the capture is drawn. Resolves to the
 * poses after each frame, those before and after the capture, and the frames its hold took.
 */
async function play(timeline: { currentTime: number }, captured?: number) {
  const scene = new Scene()
  const body = new Object3D(),
    marker = new Object3D()
  scene.add(body)
  scene.add(marker)
  const physics = slidingPhysics(body)
  const world = await referenceWorld(scene, physics)
  world.frames.add(() => void (marker.position.y += NOTCH))
  const poses: number[][] = []
  let around: number[][] = []
  for (let frame = 0; frame < FRAMES; frame++) {
    if (frame === 0) physics.shove(SHOVE)
    timeline.currentTime = START_MS + frame * REFRESH_MS
    world.frame()
    poses.push(posesOf(scene))
    if (frame !== captured) continue
    const before = posesOf(scene)
    await capture.buffer(world.world, SIZE)
    around = [before, posesOf(scene)]
  }
  const held = world.held()
  world.dispose()
  return { poses, around, held }
}

test('a capture between two frames moves nothing of the world, and the frames after it are those of a play without it', async (t) => {
  const timeline = installTimeline(t)
  const live = await play(timeline)
  const shot = await play(timeline, CAPTURED_AT)
  assert.equal(shot.held, HOLD, 'the capture held the view, then drew its samples')
  assert.notDeepEqual(
    live.poses[FRAMES - 1],
    live.poses[CAPTURED_AT],
    'the world moves meanwhile: the body slides, the marker rises',
  )
  const [before, after] = shot.around
  assert.deepEqual(after, before, 'no step of its clock nor of its physics, no hook of its frame')
  for (let frame = 0; frame < FRAMES; frame++)
    assert.deepEqual(shot.poses[frame], live.poses[frame], `the poses of frame ${frame}`)
})
