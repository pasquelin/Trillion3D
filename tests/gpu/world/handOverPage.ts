// Page of the hand-over proof (`hand-over.gpu.ts`): code-made balls a running world joins — eight
// added in one frame to a world holding its floor, or one drawn and given another geometry, static
// or dynamic, the camera still or nudged by a hair at each frame —, each cut on its one level, then
// on its refined levels, joined hidden and handed over
// (`packages/sdk-browser/src/session/world/seats.ts`). Each frame drawn as it comes until every
// hand-over the case waits on fell inside the play; then the settled image's red pixels, and the
// pages the streaming was asked for whole sources (`prefetched`). A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { changed, frame, imageOf, open, type World } from './appendProof.ts'
import { floor, PAINT, play, PLAY_AFTER, redOf } from './brushRewritePage.ts'

/** The engine runtime of the world opened last: its residency's counters. */
const runtime = keepWorldRuntime()

/** The packed pages the world opened last asked for whole sources since it opened. */
const prefetched = () => runtime()?.services.residency.counters.prefetched ?? -1

/** A ball half a metre across, of about a thousand triangles: more than one cluster, refined. */
const ball = (segments = 32) => geometry.sphere(0.5, segments, segments / 2)

/** The red pixels of `world`'s image once the change made since `before` settled. */
async function settledRed(world: World, before: string) {
  await changed(world, before)
  return redOf(await imageOf(world))
}

/** Eight red balls added in one frame to a world holding its floor, two rows of four. */
export async function runBurst() {
  const { world, close } = open()
  try {
    await world.ready
    floor(world)
    const digest = await frame(world)
    const balls = Array.from({ length: 8 }, (_, k) => {
      const mesh = object.mesh(ball(), PAINT)
      mesh.position.set((k % 4) * 1.4 - 2.1, 0.5, k < 4 ? -0.8 : 0.8)
      return mesh
    })
    const played = await play(world, balls, {
      least: PLAY_AFTER,
      step: (at) => void (at === 0 && world.scene.add(...balls)),
      done: (handOvers) => handOvers.every((frames) => frames.length > 0),
    })
    return { ...played, settled: await settledRed(world, digest) }
  } finally {
    close()
  }
}

/** A red ball drawn, then given another — finer — ball, static then `dynamic`, the camera still;
 *  then static, finer still, with the camera nudged by a hair at each frame (`turning`): a static one cut on its
 *  one level and on its refined levels, two hand-overs; a dynamic one, one. Under a still camera a
 *  row waits on the pages the camera asks of it, none prefetched; under one that left the view its
 *  last readback was cut for, on every page of its source, the missing ones prefetched
 *  (`webgpuSourceAsked` 'moved', `pagesOf`). */
export async function runRegeometry() {
  const cases = []
  for (const [dynamic, turning] of [
    [false, false],
    [true, false],
    [false, true],
  ] as const) {
    const { world, close } = open()
    try {
      await world.ready
      floor(world)
      const mesh = object.mesh(ball(), PAINT)
      mesh.position.set(0, 0.5, 0)
      world.scene.add(mesh)
      const digest = await frame(world)
      // Moving, a ball of some 25 000 triangles: its levels spread past its root page (64 clusters),
      // the finest on pages a view this far never asks, missing as it is handed over.
      const next = ball(turning ? 160 : 40)
      if (dynamic) next.usage = 'dynamic'
      const asked = prefetched()
      const played = await play(world, [mesh], {
        least: PLAY_AFTER,
        step: (at) => {
          if (at === 0) mesh.geometry = next
          if (!turning) return
          // A micrometre a frame, a quarter of a millimetre over the longest play, a pixel some 4 cm
          // across the ball: the image keeps its pixels, every readback's view is one the camera left.
          world.camera.position.x += 1e-6
          world.camera.updateMatrixWorld(true)
        },
        done: ([frames]) => frames.length >= (dynamic ? 1 : 2),
      })
      const pages = prefetched() - asked
      const settled = await settledRed(world, digest)
      cases.push({ dynamic, turning, ...played, prefetched: pages, settled })
    } finally {
      close()
    }
  }
  return { cases }
}
