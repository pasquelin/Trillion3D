// Performance bench: the CPU a world's sound costs a drawn frame with 64 sounds playing, in Node on a
// fake Web Audio context (`fakeAudio.fixture.ts`). Each case runs one frame of a world holding the
// sounds against its twin holding none moved the same way (the witness): the gap is the audio
// pass — the listener read, the voices whose node or listener moved heard again, the occlusion
// traces due within their budget, the voices ranked.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import { audioWorld } from '../../../packages/sdk-browser/src/modules/audio/audioWorld.fixture.ts'
import { seconds } from '../../../packages/sdk-browser/src/modules/audio/fakeAudio.fixture.ts'
import { measure } from '../../core/measure.ts'
import { rapport } from '../../core/report.ts'

const SOUNDS = 64

/** A ray query that meets nothing, at once: the occlusion's traces cost their asking alone. */
const engine = { castRay: async () => null } as unknown as Engine

/** A world of `count` sounds on as many carts (none for the witness), its listener the camera. */
async function scene(count: number, occlusion: boolean) {
  const world = audioWorld({ engine })
  const carts: Object3D[] = []
  for (let k = 0; k < SOUNDS; k++) {
    const cart = object.group()
    cart.position.set((k % 8) * 3 - 12, 0, -3 - Math.floor(k / 8) * 3)
    if (k < count) cart.add(object.sound(seconds(10), { loop: true, attenuation: { occlusion } }))
    carts.push(cart)
  }
  for (const cart of carts) world.add(cart)
  await world.settled()
  world.frame()
  return { world, carts, step: 0 }
}
type Scene = Awaited<ReturnType<typeof scene>>

/** One frame of `scene` after `move` wrote what moves in it. */
const frameAfter = (move: (scene: Scene) => void) => (input: Scene) => {
  move(input)
  input.world.frame()
}
const still = () => {}
const carts = (input: Scene) => {
  input.step++
  for (const cart of input.carts) cart.position.y = Math.sin(input.step * 0.01)
}
const listener = (input: Scene) => {
  input.step++
  input.world.camera.position.x = Math.sin(input.step * 0.01)
}

const options = { warmup: 20, tours: 200, budgetMs: 2000 }
const cases = async (move: (input: Scene) => void, occlusion = false) => {
  const sounding = await scene(SOUNDS, occlusion)
  const silent = await scene(0, occlusion)
  return {
    cas: [{ name: `${SOUNDS} sounds`, input: sounding, size: SOUNDS }],
    calculation: frameAfter(move),
    temoin: () => frameAfter(move)(silent),
  }
}

const files = [
  'packages/sdk-browser/src/modules/audio/worldHearing.ts',
  'packages/sdk-browser/src/modules/audio/hearing.ts',
  'packages/sdk-browser/src/modules/audio/attenuation.ts',
]
const measured = [
  await measure({ name: 'a still frame', fichier: files, options, ...(await cases(still)) }),
  await measure({ name: 'every sound moved', fichier: files, options, ...(await cases(carts)) }),
  await measure({
    name: 'the listener moved',
    fichier: files,
    options,
    ...(await cases(listener)),
  }),
  await measure({
    name: 'the listener moved, every sound occluded (8 traces a frame)',
    fichier: [...files, 'packages/sdk-browser/src/modules/audio/occlusion.ts'],
    options,
    ...(await cases(listener, true)),
  }),
]
rapport('audio-frame', measured)
