// A world's sound in Node: a scene whose link files its sounds with a world listener (as a world's
// does, `worldParts.ts`), its camera, its frames run by hand, the page's one context a fake one
// (`fakeAudio.fixture.ts`). What the audio family's runtime tests drive.
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import { playSoundsThrough } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { NOT_DRAWN, type FrameInfo } from '../../session/world/frames/frames.ts'
import { families } from '../../session/host/families.ts'
import type { PhysicsSession } from '../../physics/session/engine.ts'
import type { Engine } from '../../session/engine/types.ts'
import { WorldClock } from '../../session/world/frames/worldClock.ts'
import { WorldListener } from './listener.ts'
import { FakeContext, seconds } from './fakeAudio.fixture.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'

/** Every context the page made, in the order made: the page's one is the last, while open. */
export const contexts: FakeContext[] = []
// The page's one context is made by `new AudioContext`: a fake one stands in for it, recorded.
;(globalThis as { AudioContext?: unknown }).AudioContext = class extends FakeContext {
  constructor() {
    super()
    contexts.push(this)
  }
}

/** The page's one context, once the page's audio made it. */
export const pageContext = async () =>
  (await families.pageAudio.load()).pageAudioContext() as unknown as FakeContext

/** What a test may give the world: its physics or its engine, for the line-of-sight queries. */
export type WorldGiven = { physics?: PhysicsSession; engine?: Engine }

/** A scene of its own link, as a world's runtime links its scene. */
function linkedScene() {
  const scene = new Group()
  scene._link = { pose() {}, posed() {}, structure() {}, content() {} } as SceneLink
  return scene
}

/** A world's sound: its scene, camera, listener and clock, the frames it runs by hand. */
export function audioWorld(given: WorldGiven = {}) {
  const camera = new Camera('perspective')
  const hooks: ((frame: FrameInfo) => void)[] = []
  let lived = 0
  const clock = new WorldClock(() => lived)
  const scene = linkedScene()
  const listener = new WorldListener({
    scene,
    clock,
    camera: () => camera,
    frames: {
      add(hook) {
        hooks.push(hook)
        return () => hooks.splice(hooks.indexOf(hook), 1)
      },
    },
    physics: () => given.physics ?? null,
    engine: () => given.engine,
  })
  playSoundsThrough(scene._link!, listener._player)
  const info: FrameInfo = { delta: 0, realDelta: 0, time: 0, frame: 0, metrics: NOT_DRAWN }
  /** A frame's seconds, the world's written over the real ones (`WorldClock._worldSeconds`). */
  const step = new Float64Array(1)
  return {
    camera,
    scene,
    listener,
    /** The world's clock (`world.clock`). */
    clock,
    /** One drawn frame, `delta` seconds after the last: the scene's poses read, every hook run (the
     *  camera's pose is read by the audio itself, as the world's frame leaves it); then the page's
     *  audio clock moved `delta` on, as the hardware's runs till the next frame. */
    frame(delta = 1 / 60) {
      scene.updateMatrixWorld()
      lived += delta
      step[0] = delta
      clock._worldSeconds(step, 0)
      info.delta = step[0]
      info.time = clock.time
      for (const hook of [...hooks]) hook(info)
      // The hardware's clock runs only where a context is open: none is made here.
      const context = contexts.at(-1)
      if (context && context.state !== 'closed') context.currentTime += delta
    },
    /** Every ask made so far answered: the audio's family and the page's audio arrived — the
     *  world's sound is made once both did — and their promises settled. */
    async settled() {
      await Promise.all([families.audio.load(), families.pageAudio.load()])
      for (let turn = 0; turn < 4; turn++) await Promise.resolve()
    },
    /** How many frame hooks the world runs: the audio's own once it was made. */
    hooks: () => hooks.length,
    add(...nodes: Object3D[]) {
      for (const node of nodes) scene.add(node)
    },
  }
}

/** A world playing `sounds`, its context and the audio time they started at. */
export async function playing(...sounds: Sound[]) {
  const world = audioWorld()
  for (const sound of sounds) world.add(sound)
  await world.settled()
  const context = await pageContext()
  return { world, context, start: context.currentTime }
}

/** A looping sound of `length` seconds (four by default) at `at`, of `options`. */
export function loopingAt(
  at: readonly [number, number, number],
  options: Parameters<typeof object.sound>[1] = {},
  length = 4,
) {
  const sound = object.sound(seconds(length), { loop: true, ...options })
  sound.position.set(...at)
  return sound
}
